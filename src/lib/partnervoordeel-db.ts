/* -------------------------------------------------------------------------
   Partnervoordeel in de database: de korting per ClickUp-taak vastleggen op
   de dag van aanmaken, en de totalen voor het overzicht. De rekenregels
   staan in partnervoordeel.ts.
   ------------------------------------------------------------------------- */

import { and, asc, desc, eq, gte, inArray, lte, sql } from 'drizzle-orm'
import { db } from '@/db'
import { incassoWijzigingen, klantNiveaus, organizations, prijsafspraken, taakKortingen } from '@/db/schema'
import { kortingVoor, niveauInfo, programmaGestart, type Afspraak, type Niveau, type NiveauInstelling } from './klantniveau'
import { leesNiveaus } from './klantniveau-db'
import { partnerLabel, verreken, type TaakKorting } from './partnervoordeel'
import { datumInNederland } from './moneybird/planning'
import type { TaakVoordeel, TelbareTaak } from './retainer-wallet/bereken'

type Vastgelegd = TaakKorting & { niveau: Niveau | null; niveauNaam: string | null }

/** Of de automatische incasso op een moment aan stond, volgens de geschiedenis. */
async function incassoOp(organizationId: string, op: Date, nu: boolean): Promise<boolean> {
  const [ervoor] = await db.select({ aan: incassoWijzigingen.aan }).from(incassoWijzigingen)
    .where(and(eq(incassoWijzigingen.organizationId, organizationId), lte(incassoWijzigingen.op, op)))
    .orderBy(desc(incassoWijzigingen.op)).limit(1)
  if (ervoor) return ervoor.aan
  // Voor de eerste wijziging stond hij andersom; zonder geschiedenis geldt wat er nu staat.
  const [erna] = await db.select({ aan: incassoWijzigingen.aan }).from(incassoWijzigingen)
    .where(eq(incassoWijzigingen.organizationId, organizationId))
    .orderBy(asc(incassoWijzigingen.op)).limit(1)
  return erna ? !erna.aan : nu
}

/** De korting die een klant had op een moment: niveau van dat jaar, incasso van die dag, een afspraak die toen gold. */
async function kortingOp(
  organizationId: string,
  op: Date,
  bedrijf: { incasso: boolean; afspraak: Afspraak | null },
  niveaus: NiveauInstelling[],
): Promise<Vastgelegd> {
  if (!programmaGestart(op)) {
    return { niveau: null, niveauNaam: null, partnerHonderdsten: 0, incassoHonderdsten: 0, uurtariefCents: null }
  }
  const dag = datumInNederland(op)
  const jaar = Number(dag.slice(0, 4))
  const [rij] = await db.select({ niveau: klantNiveaus.niveau, jaar: klantNiveaus.jaar }).from(klantNiveaus)
    .where(and(eq(klantNiveaus.organizationId, organizationId), lte(klantNiveaus.jaar, jaar), gte(klantNiveaus.jaar, jaar - 1)))
    .orderBy(desc(klantNiveaus.jaar)).limit(1)
  const niveau: Niveau = rij?.niveau ?? 'black_label'
  const incasso = await incassoOp(organizationId, op, bedrijf.incasso)
  const k = kortingVoor({ niveau, incasso, afspraak: bedrijf.afspraak, dag, niveaus })
  return {
    niveau,
    niveauNaam: k.bron === 'afspraak' ? null : niveauInfo(niveau, niveaus).naam,
    partnerHonderdsten: k.partnerHonderdsten,
    incassoHonderdsten: k.incassoHonderdsten,
    uurtariefCents: k.uurtariefCents,
  }
}

function naarAfspraak(r: typeof prijsafspraken.$inferSelect | undefined): Afspraak | null {
  if (!r) return null
  return r.soort === 'vaste_korting'
    ? { soort: 'vaste_korting', kortingHonderdsten: r.kortingHonderdsten!, reden: r.reden, geldigTot: r.geldigTot }
    : { soort: 'vast_uurtarief', uurtariefCents: r.uurtariefCents!, reden: r.reden, geldigTot: r.geldigTot }
}

/**
 * Legt voor elke taak de korting vast (de eerste keer) en werkt de bedragen
 * bij als het bruto bedrag of de uren in ClickUp veranderden. Geeft per taak
 * het voordeel terug dat van het budget afgaat.
 */
export async function verrekenTaken(organizationId: string, taken: TelbareTaak[]): Promise<Map<string, TaakVoordeel>> {
  const uit = new Map<string, TaakVoordeel>()
  if (taken.length === 0) return uit

  const bestaand = new Map(
    (await db.select().from(taakKortingen).where(inArray(taakKortingen.clickupTaakId, taken.map((t) => t.id))))
      .map((r) => [r.clickupTaakId, r]),
  )

  // Alleen voor nieuwe taken de stand van de klant ophalen.
  const nieuw = taken.filter((t) => !bestaand.has(t.id))
  let stand: { incasso: boolean; afspraak: Afspraak | null } | null = null
  let niveaus: NiveauInstelling[] = []
  if (nieuw.length > 0) {
    const [[bedrijf], [afspraak], lijst] = await Promise.all([
      db.select({ incasso: organizations.automatischeIncasso }).from(organizations).where(eq(organizations.id, organizationId)),
      db.select().from(prijsafspraken).where(eq(prijsafspraken.organizationId, organizationId)),
      leesNiveaus(),
    ])
    stand = { incasso: !!bedrijf?.incasso, afspraak: naarAfspraak(afspraak) }
    niveaus = lijst
  }

  const perDag = new Map<string, Vastgelegd>()
  const toevoegen: (typeof taakKortingen.$inferInsert)[] = []
  for (const t of taken) {
    const oud = bestaand.get(t.id)
    let k: Vastgelegd
    let aangemaaktOp: Date
    if (oud) {
      k = { niveau: oud.niveau, niveauNaam: oud.niveauNaam, partnerHonderdsten: oud.partnerHonderdsten, incassoHonderdsten: oud.incassoHonderdsten, uurtariefCents: oud.uurtariefCents }
      aangemaaktOp = oud.aangemaaktOp
    } else {
      // Zonder aanmaakdatum in ClickUp: de dag van afronden, en anders vandaag.
      aangemaaktOp = t.aangemaaktOp ?? (t.afgerondOp ? new Date(`${t.afgerondOp}T12:00:00Z`) : new Date())
      const dag = datumInNederland(aangemaaktOp)
      k = perDag.get(dag) ?? (await kortingOp(organizationId, aangemaaktOp, stand!, niveaus))
      perDag.set(dag, k)
    }
    const v = verreken(t.brutoCents, t.minuten, k)
    const label = partnerLabel(k.niveauNaam, k.partnerHonderdsten, k.uurtariefCents !== null)
    uit.set(t.id, { partnerCents: v.partnerCents, incassoCents: v.incassoCents, nettoCents: v.nettoCents, partnerLabel: label })

    const rij = {
      organizationId,
      titel: t.titel,
      afgerondOp: t.afgerondOp,
      minuten: t.minuten,
      brutoCents: v.brutoCents,
      partnerCents: v.partnerCents,
      incassoCents: v.incassoCents,
      nettoCents: v.nettoCents,
    }
    if (!oud) {
      toevoegen.push({ clickupTaakId: t.id, aangemaaktOp, ...k, ...rij })
    } else if (
      oud.organizationId !== rij.organizationId || oud.titel !== rij.titel || oud.afgerondOp !== rij.afgerondOp
      || oud.minuten !== rij.minuten || oud.brutoCents !== rij.brutoCents || oud.nettoCents !== rij.nettoCents
    ) {
      await db.update(taakKortingen).set({ ...rij, bijgewerktOp: new Date() }).where(eq(taakKortingen.clickupTaakId, t.id))
    }
  }
  if (toevoegen.length > 0) {
    // Twee keer tegelijk geladen: de eerste vastlegging wint.
    await db.insert(taakKortingen).values(toevoegen).onConflictDoNothing()
  }
  return uit
}

/* ------------------------------ Overzichten ------------------------------ */

export type Werkzaamheid = typeof taakKortingen.$inferSelect

/** De afgeronde taken van een klant in een periode (YYYY-MM-DD, tot en met), oudste eerst. */
export async function werkzaamheden(organizationId: string, van: string, tot: string): Promise<Werkzaamheid[]> {
  return db.select().from(taakKortingen)
    .where(and(eq(taakKortingen.organizationId, organizationId), gte(taakKortingen.afgerondOp, van), lte(taakKortingen.afgerondOp, tot)))
    .orderBy(asc(taakKortingen.afgerondOp), asc(taakKortingen.titel))
}

export type VoordeelTotaal = { brutoCents: number; partnerCents: number; incassoCents: number; nettoCents: number; taken: number }

const som = {
  brutoCents: sql<string>`coalesce(sum(${taakKortingen.brutoCents}), 0)`,
  partnerCents: sql<string>`coalesce(sum(${taakKortingen.partnerCents}), 0)`,
  incassoCents: sql<string>`coalesce(sum(${taakKortingen.incassoCents}), 0)`,
  nettoCents: sql<string>`coalesce(sum(${taakKortingen.nettoCents}), 0)`,
  taken: sql<string>`count(*)`,
}
const getallen = (r: Record<keyof typeof som, string>): VoordeelTotaal => ({
  brutoCents: Number(r.brutoCents),
  partnerCents: Number(r.partnerCents),
  incassoCents: Number(r.incassoCents),
  nettoCents: Number(r.nettoCents),
  taken: Number(r.taken),
})

/** Voor het team: per maand en per klant hoeveel voordeel er in een jaar is gegeven. */
export async function voordeelInJaar(jaar: number): Promise<{
  perMaand: (VoordeelTotaal & { maand: string })[]
  perKlant: (VoordeelTotaal & { organizationId: string; naam: string; slug: string })[]
  totaal: VoordeelTotaal
}> {
  const van = `${jaar}-01-01`
  const tot = `${jaar}-12-31`
  const inJaar = and(gte(taakKortingen.afgerondOp, van), lte(taakKortingen.afgerondOp, tot))
  const maand = sql<string>`to_char(${taakKortingen.afgerondOp}, 'YYYY-MM')`
  const [perMaand, perKlant, [totaal]] = await Promise.all([
    db.select({ maand, ...som }).from(taakKortingen).where(inJaar).groupBy(maand).orderBy(maand),
    db.select({ organizationId: taakKortingen.organizationId, naam: organizations.name, slug: organizations.slug, ...som })
      .from(taakKortingen).innerJoin(organizations, eq(organizations.id, taakKortingen.organizationId))
      .where(inJaar).groupBy(taakKortingen.organizationId, organizations.name, organizations.slug)
      .orderBy(desc(sql`sum(${taakKortingen.partnerCents}) + sum(${taakKortingen.incassoCents})`)),
    db.select(som).from(taakKortingen).where(inJaar),
  ])
  return {
    perMaand: perMaand.map((r) => ({ maand: r.maand, ...getallen(r) })),
    perKlant: perKlant.map((r) => ({ organizationId: r.organizationId, naam: r.naam, slug: r.slug, ...getallen(r) })),
    totaal: getallen(totaal!),
  }
}

/** Voor de klant: het voordeel dit jaar tot nu. */
export async function voordeelVanKlant(organizationId: string, jaar: number): Promise<VoordeelTotaal> {
  const [r] = await db.select(som).from(taakKortingen).where(and(
    eq(taakKortingen.organizationId, organizationId),
    gte(taakKortingen.afgerondOp, `${jaar}-01-01`),
    lte(taakKortingen.afgerondOp, `${jaar}-12-31`),
  ))
  return getallen(r!)
}

/**
 * De nachtrun: voor elke klant met een retainerwallet de afgeronde taken uit
 * ClickUp halen en de korting vastleggen. Zo kloppen de totalen ook voor
 * klanten van wie niemand de pagina opent. Stopt netjes voor de tijdslimiet
 * van Netlify; wat overblijft, komt de volgende nacht of bij het openen.
 */
export async function nachtsyncPartnervoordeel(stopOp: number = Date.now() + 22_000): Promise<string> {
  // Via de hele berekening (Moneybird en ClickUp): die legt de korting per taak
  // vast en bewaart meteen het budget voor de bedrijvenlijst. Lukt niet alles
  // binnen de tijd, dan komt eerst wie het langst niet is bijgewerkt.
  const { leesRetainerWallet } = await import('./retainer-wallet/laden')
  const klanten = await db
    .select({
      id: organizations.id,
      walletFacturenVanaf: organizations.walletFacturenVanaf,
      walletClickupListId: organizations.walletClickupListId,
    })
    .from(organizations)
    .where(and(sql`${organizations.walletClickupListId} IS NOT NULL`, sql`${organizations.walletFacturenVanaf} IS NOT NULL`, sql`${organizations.samengevoegdIn} IS NULL`))
    .orderBy(sql`${organizations.retainerSaldoOp} ASC NULLS FIRST`)
  let klaar = 0
  const mislukt: string[] = []
  for (const k of klanten) {
    if (Date.now() > stopOp) break
    try {
      const wallet = await leesRetainerWallet(k)
      if (wallet?.ok) klaar++
      else mislukt.push(k.id)
    } catch (error) {
      mislukt.push(k.id)
      console.error('[partnervoordeel] klant overgeslagen', k.id, error instanceof Error ? error.name : '')
    }
  }
  return `${klaar} van ${klanten.length} klanten bijgewerkt${mislukt.length ? `, ${mislukt.length} mislukt` : ''}`
}
