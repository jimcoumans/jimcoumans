/* -------------------------------------------------------------------------
   Klantniveau en prijsafspraken in de database. De regels zelf staan in
   klantniveau.ts; hier het lezen, berekenen en bewaren.
   ------------------------------------------------------------------------- */

import { and, desc, eq, isNotNull, isNull, lt } from 'drizzle-orm'
import { db } from '@/db'
import { klantNiveaus, organizations, prijsafspraken } from '@/db/schema'
import { kortingVoor, niveauVoor, type Afspraak, type Korting, type Niveau } from './klantniveau'
import { moneybirdClient, type MoneybirdFactuur } from './moneybird/client'
import { omzetPerContact, uitgeslotenGrootboeken } from './moneybird/omzet'
import { datumInNederland } from './moneybird/planning'

export class KlantniveauFout extends Error {}

/** Het eerste jaar met facturen in Moneybird. */
const EERSTE_JAAR = 2018

/**
 * Rekent voor elk klantbedrijf met een Moneybird-koppeling het niveau voor
 * `jaar` uit, op de omzet van het jaar ervoor, en legt het vast. Opnieuw
 * draaien overschrijft de berekening van dat jaar: handig als er in januari
 * nog een factuur over het oude jaar bij komt.
 */
export async function berekenNiveaus(
  jaar: number,
  bron: { facturen: MoneybirdFactuur[]; grootboeken: { id: string; name: string }[] } | null = null,
): Promise<{ bedrijven: number; perNiveau: Record<Niveau, number> }> {
  if (!Number.isInteger(jaar) || jaar <= EERSTE_JAAR || jaar > 2100) throw new KlantniveauFout('Kies een geldig jaar.')

  let data = bron
  if (!data) {
    // Ruime tijd: dit zijn alle facturen sinds 2018, in pagina's van 100.
    const client = moneybirdClient(AbortSignal.timeout(120_000))
    const [grootboeken, facturen] = await Promise.all([
      client.grootboeken(),
      client.facturenInPeriode(`${EERSTE_JAAR}-01-01`, `${jaar - 1}-12-31`),
    ])
    data = { facturen, grootboeken }
  }

  const uitgesloten = uitgeslotenGrootboeken(data.grootboeken)
  if (uitgesloten.size === 0) {
    // Zonder dit grootboek telt doorbelast advertentiebudget mee als omzet. Liever stoppen dan te hoog uitkomen.
    throw new KlantniveauFout('Het grootboek voor advertentiebudget (Adspend) is niet gevonden in Moneybird.')
  }
  const vorigJaar = String(jaar - 1)
  const basis = omzetPerContact(data.facturen.filter((f) => (f.invoice_date ?? '').startsWith(vorigJaar)), uitgesloten)
  const totaal = omzetPerContact(data.facturen.filter((f) => (f.invoice_date ?? '') < `${jaar}-01-01`), uitgesloten)

  const bedrijven = await db
    .select({ id: organizations.id, contactId: organizations.moneybirdContactId })
    .from(organizations)
    .where(and(isNotNull(organizations.moneybirdContactId), isNull(organizations.samengevoegdIn)))

  // Blue blijft: wie het ooit was, houdt het.
  const blue = new Set(
    (await db.select({ id: klantNiveaus.organizationId }).from(klantNiveaus)
      .where(and(eq(klantNiveaus.niveau, 'blue'), lt(klantNiveaus.jaar, jaar)))).map((r) => r.id),
  )

  const perNiveau: Record<Niveau, number> = { black_label: 0, brons: 0, zilver: 0, goud: 0, blue: 0 }
  for (const b of bedrijven) {
    const basisCents = Math.max(0, basis.get(b.contactId!) ?? 0)
    const totaalCents = Math.max(basisCents, totaal.get(b.contactId!) ?? 0)
    const niveau = blue.has(b.id) ? 'blue' : niveauVoor(basisCents, totaalCents)
    perNiveau[niveau]++
    await db
      .insert(klantNiveaus)
      .values({ organizationId: b.id, jaar, niveau, basisOmzetCents: basisCents, totaalOmzetCents: totaalCents })
      .onConflictDoUpdate({
        target: [klantNiveaus.organizationId, klantNiveaus.jaar],
        set: { niveau, basisOmzetCents: basisCents, totaalOmzetCents: totaalCents, berekendOp: new Date() },
      })
  }
  return { bedrijven: bedrijven.length, perNiveau }
}

function naarAfspraak(r: typeof prijsafspraken.$inferSelect | undefined): Afspraak | null {
  if (!r) return null
  if (r.soort === 'vaste_korting') {
    return { soort: 'vaste_korting', kortingHonderdsten: r.kortingHonderdsten!, reden: r.reden, geldigTot: r.geldigTot }
  }
  return { soort: 'vast_uurtarief', uurtariefCents: r.uurtariefCents!, reden: r.reden, geldigTot: r.geldigTot }
}

export type KlantPrijzen = {
  jaar: number
  niveau: Niveau
  /** De berekening van dit jaar, of null als die er nog niet is (dan Black Label). */
  berekening: { basisOmzetCents: number; totaalOmzetCents: number; berekendOp: Date } | null
  incasso: boolean
  afspraak: Afspraak | null
  korting: Korting
}

/** Niveau, afspraak en de korting die daaruit volgt, voor een klant op een dag. */
export async function klantPrijzen(organizationId: string, nu = new Date()): Promise<KlantPrijzen> {
  const dag = datumInNederland(nu)
  const jaar = Number(dag.slice(0, 4))
  const [[bedrijf], [rij], [afspraakRij]] = await Promise.all([
    db.select({ incasso: organizations.automatischeIncasso }).from(organizations).where(eq(organizations.id, organizationId)),
    db.select().from(klantNiveaus)
      .where(and(eq(klantNiveaus.organizationId, organizationId), eq(klantNiveaus.jaar, jaar)))
      .orderBy(desc(klantNiveaus.berekendOp)).limit(1),
    db.select().from(prijsafspraken).where(eq(prijsafspraken.organizationId, organizationId)),
  ])
  if (!bedrijf) throw new KlantniveauFout('Onbekend bedrijf.')
  const niveau: Niveau = rij?.niveau ?? 'black_label'
  const afspraak = naarAfspraak(afspraakRij)
  return {
    jaar,
    niveau,
    berekening: rij ? { basisOmzetCents: rij.basisOmzetCents, totaalOmzetCents: rij.totaalOmzetCents, berekendOp: rij.berekendOp } : null,
    incasso: bedrijf.incasso,
    afspraak,
    korting: kortingVoor({ niveau, incasso: bedrijf.incasso, afspraak, dag }),
  }
}

/** Legt een prijsafspraak vast, of vervangt de bestaande. */
export async function bewaarAfspraak(organizationId: string, afspraak: Afspraak, door: string | null): Promise<void> {
  if (!afspraak.reden.trim()) throw new KlantniveauFout('Schrijf erbij waarom deze afspraak er is.')
  if (afspraak.geldigTot !== null && !/^\d{4}-\d{2}-\d{2}$/.test(afspraak.geldigTot)) throw new KlantniveauFout('De einddatum is niet geldig.')
  const waarden = {
    soort: afspraak.soort,
    kortingHonderdsten: afspraak.soort === 'vaste_korting' ? afspraak.kortingHonderdsten : null,
    uurtariefCents: afspraak.soort === 'vast_uurtarief' ? afspraak.uurtariefCents : null,
    reden: afspraak.reden.trim(),
    geldigTot: afspraak.geldigTot,
    updatedByUserId: door,
    updatedAt: new Date(),
  }
  if (waarden.kortingHonderdsten !== null && !(waarden.kortingHonderdsten >= 1 && waarden.kortingHonderdsten <= 10_000)) {
    throw new KlantniveauFout('Een korting ligt tussen 0,01% en 100%.')
  }
  if (waarden.uurtariefCents !== null && !(waarden.uurtariefCents > 0)) throw new KlantniveauFout('Een uurtarief moet boven nul zijn.')
  await db.insert(prijsafspraken).values({ organizationId, ...waarden })
    .onConflictDoUpdate({ target: prijsafspraken.organizationId, set: waarden })
}

export async function verwijderAfspraak(organizationId: string): Promise<void> {
  await db.delete(prijsafspraken).where(eq(prijsafspraken.organizationId, organizationId))
}

export async function zetIncasso(organizationId: string, aan: boolean): Promise<void> {
  await db.update(organizations).set({ automatischeIncasso: aan, updatedAt: new Date() }).where(eq(organizations.id, organizationId))
}

/** Hoeveel klanten er per niveau in een jaar zitten, en wanneer dat berekend is. */
export async function niveauTelling(jaar: number): Promise<{ perNiveau: Record<Niveau, number>; berekendOp: Date | null }> {
  const rijen = await db
    .select({ niveau: klantNiveaus.niveau, berekendOp: klantNiveaus.berekendOp })
    .from(klantNiveaus)
    .where(eq(klantNiveaus.jaar, jaar))
  const perNiveau: Record<Niveau, number> = { black_label: 0, brons: 0, zilver: 0, goud: 0, blue: 0 }
  let berekendOp: Date | null = null
  for (const r of rijen) {
    perNiveau[r.niveau]++
    if (!berekendOp || r.berekendOp > berekendOp) berekendOp = r.berekendOp
  }
  return { perNiveau, berekendOp }
}
