/* -------------------------------------------------------------------------
   Klantniveau en prijsafspraken in de database. De regels zelf staan in
   klantniveau.ts; hier het lezen, berekenen en bewaren.

   Het jaar rond:
   - Elke nacht werkt de nachtrun (netlify/functions/klantniveaus.mts) de
     omzet van het lopende jaar bij. Die voedt de voortgangsbalk.
   - In de nacht van 31 december op 1 januari ziet de nachtrun dat er voor
     het nieuwe jaar nog geen niveaus zijn, en berekent ze. Mist hij die
     nacht, dan haalt hij het de nacht erna in.
   - Tot die berekening er is, ziet een klant zijn niveau van het jaar ervoor.
   ------------------------------------------------------------------------- */

import { and, asc, desc, eq, inArray, isNotNull, isNull, lt, lte, or, sql } from 'drizzle-orm'
import { db } from '@/db'
import { klantNiveauInstellingen, klantNiveaus, klantOmzet, moneybirdKoppelingen, omzetCorrecties, organizations, prijsafspraken, incassoWijzigingen, users } from '@/db/schema'
import {
  kortingVoor,
  NIVEAUS,
  niveauVoor,
  opVolgorde,
  programmaGestart,
  STARTJAAR,
  VOLGORDE,
  type Afspraak,
  type Korting,
  type Niveau,
  type NiveauInstelling,
} from './klantniveau'
import { moneybirdClient, type MoneybirdFactuur } from './moneybird/client'
import { omzetPerContact, uitgeslotenGrootboeken } from './moneybird/omzet'
import { datumInNederland } from './moneybird/planning'

export class KlantniveauFout extends Error {}

/** Het eerste jaar met facturen in Moneybird. */
const EERSTE_JAAR = 2018

type Bron = { facturen: MoneybirdFactuur[]; grootboeken: { id: string; name: string }[] }

/* ------------------------------ Instellingen ----------------------------- */

/** De niveaus zoals ze in Beheer → Klantniveaus staan, op volgorde. */
export async function leesNiveaus(): Promise<NiveauInstelling[]> {
  const rijen = await db.select().from(klantNiveauInstellingen)
  if (rijen.length === 0) return [...NIVEAUS]
  return opVolgorde(rijen.map((r) => ({
    niveau: r.niveau,
    naam: r.naam,
    vanafCents: r.vanafCents,
    kortingHonderdsten: r.kortingHonderdsten,
    voordelen: r.voordelen,
  })))
}

/**
 * Past één niveau aan. De drempels moeten oplopen (Brons onder Zilver onder
 * Goud onder Blue), anders klopt de ladder niet meer.
 */
export async function bewaarNiveauInstelling(
  niveau: Niveau,
  waarden: { naam: string; vanafCents: number; kortingHonderdsten: number; voordelen: string[] },
  door: string | null,
): Promise<void> {
  const naam = waarden.naam.trim()
  if (!naam) throw new KlantniveauFout('Geef het niveau een naam.')
  if (!Number.isInteger(waarden.vanafCents) || waarden.vanafCents < 0) throw new KlantniveauFout('De drempel kan niet negatief zijn.')
  if (niveau === 'black_label' && waarden.vanafCents !== 0) throw new KlantniveauFout('Black Label is de instap: de drempel blijft € 0.')
  if (!(waarden.kortingHonderdsten >= 0 && waarden.kortingHonderdsten <= 10_000)) throw new KlantniveauFout('De korting ligt tussen 0% en 100%.')
  const voordelen = waarden.voordelen.map((v) => v.trim()).filter(Boolean)

  const huidig = await leesNiveaus()
  const nieuw = huidig.map((n) => (n.niveau === niveau ? { ...n, ...waarden, naam } : n))
  for (let i = 1; i < nieuw.length; i++) {
    if (nieuw[i]!.vanafCents <= nieuw[i - 1]!.vanafCents) {
      throw new KlantniveauFout(`De drempel van ${nieuw[i]!.naam} moet hoger zijn dan die van ${nieuw[i - 1]!.naam}.`)
    }
  }
  const rij = { naam, vanafCents: waarden.vanafCents, kortingHonderdsten: waarden.kortingHonderdsten, voordelen, updatedByUserId: door, updatedAt: new Date() }
  await db.insert(klantNiveauInstellingen).values({ niveau, ...rij })
    .onConflictDoUpdate({ target: klantNiveauInstellingen.niveau, set: rij })
}

/* ------------------------------- Berekenen ------------------------------- */

async function haalUitMoneybird(van: string, tot: string): Promise<Bron> {
  // Ruime tijd: bij het jaarniveau zijn dit alle facturen sinds 2018, in pagina's van 100.
  const client = moneybirdClient(AbortSignal.timeout(240_000))
  const [grootboeken, facturen] = await Promise.all([client.grootboeken(), client.facturenInPeriode(van, tot)])
  return { facturen, grootboeken }
}

function uitgesloten(bron: Bron): Set<string> {
  const ids = uitgeslotenGrootboeken(bron.grootboeken)
  if (ids.size === 0) {
    // Zonder dit grootboek telt doorbelast advertentiebudget mee als omzet. Liever stoppen dan te hoog uitkomen.
    throw new KlantniveauFout('Het grootboek voor advertentiebudget (Adspend) is niet gevonden in Moneybird.')
  }
  return ids
}

/**
 * Elk bedrijf met een koppeling naar Moneybird, met al zijn contacten: het
 * hoofdcontact en de contacten uit het koppelscherm. De omzet van allemaal
 * telt mee.
 */
async function gekoppeldeBedrijven(): Promise<{ id: string; contactIds: string[] }[]> {
  const hoofd = await db
    .select({ id: organizations.id, contactId: organizations.moneybirdContactId })
    .from(organizations)
    .where(and(isNotNull(organizations.moneybirdContactId), isNull(organizations.samengevoegdIn)))
  const extra = await db
    .select({ id: moneybirdKoppelingen.organizationId, contactId: moneybirdKoppelingen.moneybirdContactId })
    .from(moneybirdKoppelingen)
    .innerJoin(organizations, eq(organizations.id, moneybirdKoppelingen.organizationId))
    .where(isNull(organizations.samengevoegdIn))
  const perOrg = new Map<string, Set<string>>()
  for (const r of [...hoofd, ...extra]) {
    if (!r.id || !r.contactId) continue
    perOrg.set(r.id, (perOrg.get(r.id) ?? new Set()).add(r.contactId))
  }
  return [...perOrg].map(([id, ids]) => ({ id, contactIds: [...ids] }))
}

/**
 * Groepen voor het klantniveau: van elk bedrijf in een groep het hoofd.
 * Een bedrijf zonder groep is zijn eigen hoofd en staat er niet in.
 */
async function groepshoofden(): Promise<Map<string, string>> {
  const rijen = await db
    .select({ id: organizations.id, hoofd: organizations.niveauGroep })
    .from(organizations)
    .where(and(isNotNull(organizations.niveauGroep), isNull(organizations.samengevoegdIn)))
  const hoofd = new Map<string, string>()
  for (const r of rijen) {
    hoofd.set(r.id, r.hoofd!)
    hoofd.set(r.hoofd!, r.hoofd!)
  }
  return hoofd
}

/** Werkt de omzet van één jaar bij, uit Moneybird. Voor de balk, en als basis voor het niveau van het jaar erna. */
export async function werkOmzetBij(jaar: number, bron: Bron | null = null): Promise<number> {
  if (!Number.isInteger(jaar) || jaar < EERSTE_JAAR || jaar > 2100) throw new KlantniveauFout('Kies een geldig jaar.')
  const data = bron ?? (await haalUitMoneybird(`${jaar}-01-01`, `${jaar}-12-31`))
  const omzet = omzetPerContact(data.facturen.filter((f) => (f.invoice_date ?? '').startsWith(String(jaar))), uitgesloten(data))
  const bedrijven = await gekoppeldeBedrijven()
  for (const b of bedrijven) {
    const omzetCents = Math.max(0, b.contactIds.reduce((som, c) => som + (omzet.get(c) ?? 0), 0))
    await db.insert(klantOmzet).values({ organizationId: b.id, jaar, omzetCents })
      .onConflictDoUpdate({ target: [klantOmzet.organizationId, klantOmzet.jaar], set: { omzetCents, bijgewerktOp: new Date() } })
  }
  return bedrijven.length
}

/**
 * De omzet van dit jaar voor één bedrijf, meteen na koppelen of ontkoppelen.
 * Anders blijft een net gekoppeld bedrijf tot de nachtrun op nul staan, en
 * dus op Black Label. Vraagt alleen de facturen van zijn eigen contacten op.
 */
export async function werkOmzetBijVoorBedrijf(organizationId: string, nu = new Date()): Promise<void> {
  const jaar = Number(datumInNederland(nu).slice(0, 4))
  const contactIds = (await gekoppeldeBedrijven()).find((b) => b.id === organizationId)?.contactIds ?? []
  let omzetCents = 0
  if (contactIds.length > 0) {
    const client = moneybirdClient(AbortSignal.timeout(20_000))
    const [grootboeken, ...perContact] = await Promise.all([client.grootboeken(), ...contactIds.map((c) => client.facturen(c))])
    const facturen = perContact.flat().filter((f) => (f.invoice_date ?? '').startsWith(String(jaar)))
    const omzet = omzetPerContact(facturen, uitgesloten({ facturen, grootboeken }))
    omzetCents = Math.max(0, contactIds.reduce((som, c) => som + (omzet.get(c) ?? 0), 0))
  }
  await db.insert(klantOmzet).values({ organizationId, jaar, omzetCents })
    .onConflictDoUpdate({ target: [klantOmzet.organizationId, klantOmzet.jaar], set: { omzetCents, bijgewerktOp: new Date() } })
}

/** Voor welke jaren de omzet al is opgehaald, en wanneer. */
export async function opgehaaldeJaren(): Promise<Map<number, Date>> {
  const rijen = await db
    .select({ jaar: klantOmzet.jaar, op: sql<Date>`max(${klantOmzet.bijgewerktOp})` })
    .from(klantOmzet)
    .groupBy(klantOmzet.jaar)
  return new Map(rijen.map((r) => [r.jaar, new Date(r.op)]))
}

/* ------------------------------ Correcties ------------------------------ */

/**
 * De omzet uit Moneybird min de correctie voor voorgefinancierd
 * advertentiebudget dat niet op het grootboek Adspend staat. Nooit onder nul.
 */
async function gecorrigeerd<T extends { organizationId: string; jaar: number; omzetCents: number }>(rijen: T[]): Promise<T[]> {
  if (rijen.length === 0) return rijen
  const ids = [...new Set(rijen.map((r) => r.organizationId))]
  const corr = await db.select().from(omzetCorrecties).where(inArray(omzetCorrecties.organizationId, ids))
  const per = new Map(corr.map((c) => [`${c.organizationId}|${c.jaar}`, c.bedragCents]))
  return rijen.map((r) => ({ ...r, omzetCents: Math.max(0, r.omzetCents - (per.get(`${r.organizationId}|${r.jaar}`) ?? 0)) }))
}

export type OmzetCorrectie = { jaar: number; bedragCents: number; reden: string; door: string | null; bijgewerktOp: Date }

/** De correcties van één bedrijf, nieuwste jaar eerst. */
export async function correctiesVan(organizationId: string): Promise<OmzetCorrectie[]> {
  return db
    .select({ jaar: omzetCorrecties.jaar, bedragCents: omzetCorrecties.bedragCents, reden: omzetCorrecties.reden, door: users.name, bijgewerktOp: omzetCorrecties.bijgewerktOp })
    .from(omzetCorrecties)
    .leftJoin(users, eq(users.id, omzetCorrecties.door))
    .where(eq(omzetCorrecties.organizationId, organizationId))
    .orderBy(desc(omzetCorrecties.jaar))
}

/**
 * Een correctie vastleggen of vervangen. Een bedrag van nul haalt hem weg.
 * Het niveau van een jaar dat al vastligt, verandert pas bij de volgende
 * berekening; de voorspelling meteen.
 */
export async function zetOmzetCorrectie(organizationId: string, jaar: number, bedragCents: number, reden: string, door: string | null): Promise<void> {
  if (!Number.isInteger(jaar) || jaar < EERSTE_JAAR || jaar > 2100) throw new KlantniveauFout('Kies een geldig jaar.')
  if (!Number.isInteger(bedragCents) || bedragCents < 0) throw new KlantniveauFout('Vul een bedrag van nul of meer in.')
  if (bedragCents === 0) {
    await db.delete(omzetCorrecties).where(and(eq(omzetCorrecties.organizationId, organizationId), eq(omzetCorrecties.jaar, jaar)))
    return
  }
  if (reden.trim().length < 3) throw new KlantniveauFout('Schrijf erbij waarom de omzet wordt gecorrigeerd.')
  const waarden = { bedragCents, reden: reden.trim(), door, bijgewerktOp: new Date() }
  await db.insert(omzetCorrecties).values({ organizationId, jaar, ...waarden })
    .onConflictDoUpdate({ target: [omzetCorrecties.organizationId, omzetCorrecties.jaar], set: waarden })
}

type Indeling = {
  organizationId: string
  niveau: Niveau
  basisOmzetCents: number
  totaalOmzetCents: number
  /** Met de hand gezet: de berekening laat het staan. */
  handmatig: boolean
}

/**
 * Rekent voor elk klantbedrijf met een Moneybird-koppeling (en elk bedrijf
 * in een groep) het niveau voor `jaar` uit, zonder iets vast te leggen:
 * Bronze tot en met Gold op de omzet van het jaar ervoor, Blue op alle jaren
 * samen. Gebruikt de opgehaalde jaaromzet, niet Moneybird zelf: zo past het
 * in de nachtrun. Een niveau dat het team met de hand heeft gezet, blijft.
 * Met alleenOmhoog gaat geen klant omlaag: voor januari, als er nog een late
 * factuur over het oude jaar komt terwijl klanten hun niveau al zien.
 */
async function deelIn(jaar: number, opties: { alleenOmhoog?: boolean } = {}): Promise<Indeling[]> {
  // Omzet telt per groep: bedrijven van dezelfde eigenaar krijgen samen één niveau.
  const hoofd = await groepshoofden()
  const groep = (id: string) => hoofd.get(id) ?? id
  const omzetRijen = await gecorrigeerd(await db.select().from(klantOmzet).where(lt(klantOmzet.jaar, jaar)))
  const basis = new Map<string, number>()
  const totaal = new Map<string, number>()
  for (const r of omzetRijen) {
    const g = groep(r.organizationId)
    if (r.jaar === jaar - 1) basis.set(g, (basis.get(g) ?? 0) + r.omzetCents)
    totaal.set(g, (totaal.get(g) ?? 0) + r.omzetCents)
  }
  const niveaus = await leesNiveaus()
  // Elk bedrijf met Moneybird, plus de bedrijven in een groep: die tellen mee, ook zonder eigen facturen.
  const gekoppeld = (await gekoppeldeBedrijven()).map((b) => b.id)
  const bedrijven = [...new Set([...gekoppeld, ...hoofd.keys()])]

  // Blue blijft: wie het ooit was, houdt het. Voor een groep: als één bedrijf het was.
  const blue = new Set(
    (await db.select({ id: klantNiveaus.organizationId }).from(klantNiveaus)
      .where(and(eq(klantNiveaus.niveau, 'blue'), lt(klantNiveaus.jaar, jaar)))).map((r) => groep(r.id)),
  )
  const bestaand = new Map(
    (await db.select().from(klantNiveaus).where(eq(klantNiveaus.jaar, jaar))).map((r) => [r.organizationId, r]),
  )

  return bedrijven.map((id) => {
    const g = groep(id)
    const basisCents = basis.get(g) ?? 0
    const totaalCents = Math.max(basisCents, totaal.get(g) ?? 0)
    const oud = bestaand.get(id)
    let niveau: Niveau = blue.has(g) ? 'blue' : niveauVoor(basisCents, totaalCents, niveaus)
    if (oud?.handmatig) niveau = oud.niveau
    else if (oud && opties.alleenOmhoog && VOLGORDE.indexOf(oud.niveau) > VOLGORDE.indexOf(niveau)) niveau = oud.niveau
    return { organizationId: id, niveau, basisOmzetCents: basisCents, totaalOmzetCents: totaalCents, handmatig: !!oud?.handmatig }
  })
}

/**
 * Rekent de niveaus voor `jaar` uit en legt ze vast. Opnieuw draaien
 * overschrijft de berekening van dat jaar, behalve een niveau dat het team
 * met de hand heeft gezet.
 */
export async function berekenNiveaus(
  jaar: number,
  opties: { alleenOmhoog?: boolean } = {},
): Promise<{ bedrijven: number; perNiveau: Record<Niveau, number> }> {
  if (!Number.isInteger(jaar) || jaar <= EERSTE_JAAR || jaar > 2100) throw new KlantniveauFout('Kies een geldig jaar.')
  const jaren = await opgehaaldeJaren()
  if (!jaren.has(jaar - 1)) throw new KlantniveauFout(`De omzet van ${jaar - 1} is nog niet opgehaald.`)

  const perNiveau: Record<Niveau, number> = { black_label: 0, brons: 0, zilver: 0, goud: 0, blue: 0 }
  const indeling = await deelIn(jaar, opties)
  for (const r of indeling) {
    perNiveau[r.niveau]++
    if (r.handmatig) continue
    const waarden = { niveau: r.niveau, basisOmzetCents: r.basisOmzetCents, totaalOmzetCents: r.totaalOmzetCents }
    await db
      .insert(klantNiveaus)
      .values({ organizationId: r.organizationId, jaar, ...waarden })
      .onConflictDoUpdate({ target: [klantNiveaus.organizationId, klantNiveaus.jaar], set: { ...waarden, berekendOp: new Date() } })
  }
  return { bedrijven: indeling.length, perNiveau }
}

export type VoorlopigeRij = Indeling & { naam: string; slug: string; groep: string | null }

/**
 * De indeling voor `jaar` zoals die er nu voor staat, op de omzet van het
 * jaar ervoor tot vandaag. Legt niets vast. Null als die omzet nog niet is
 * opgehaald.
 */
export async function voorlopigeIndeling(jaar: number): Promise<VoorlopigeRij[] | null> {
  const jaren = await opgehaaldeJaren()
  if (!jaren.has(jaar - 1)) return null
  const indeling = await deelIn(jaar)
  if (indeling.length === 0) return []
  const namen = await db
    .select({ id: organizations.id, naam: organizations.name, slug: organizations.slug, groep: organizations.niveauGroep })
    .from(organizations)
    .where(inArray(organizations.id, indeling.map((r) => r.organizationId)))
  const perId = new Map(namen.map((n) => [n.id, n]))
  const naamVan = (id: string | null) => (id ? perId.get(id)?.naam ?? null : null)
  return indeling
    .map((r) => {
      const n = perId.get(r.organizationId)
      return { ...r, naam: n?.naam ?? '', slug: n?.slug ?? '', groep: naamVan(n?.groep ?? null) }
    })
    .sort((a, b) => b.basisOmzetCents - a.basisOmzetCents || a.naam.localeCompare(b.naam, 'nl'))
}

/**
 * Per bedrijf het niveau zoals de pas het toont, voor de bedrijvenlijst.
 * Voor de start van het programma: de voorlopige indeling van volgend jaar,
 * op de omzet van dit jaar tot nu. Daarna: het vastgelegde niveau van dit
 * jaar (of, vlak na de jaarwisseling, dat van vorig jaar).
 */
export async function niveausVoorLijst(nu = new Date()): Promise<Map<string, { niveau: Niveau; jaar: number; voorlopig: boolean }>> {
  const jaar = Number(datumInNederland(nu).slice(0, 4))
  if (!programmaGestart(nu)) {
    const rijen = (await voorlopigeIndeling(jaar + 1)) ?? []
    return new Map(rijen.map((r) => [r.organizationId, { niveau: r.niveau, jaar: jaar + 1, voorlopig: !r.handmatig }]))
  }
  const rijen = await db
    .select({ id: klantNiveaus.organizationId, niveau: klantNiveaus.niveau, jaar: klantNiveaus.jaar })
    .from(klantNiveaus)
    .where(and(lte(klantNiveaus.jaar, jaar), sql`${klantNiveaus.jaar} >= ${jaar - 1}`))
    .orderBy(desc(klantNiveaus.jaar))
  const uit = new Map<string, { niveau: Niveau; jaar: number; voorlopig: boolean }>()
  for (const r of rijen) if (!uit.has(r.id)) uit.set(r.id, { niveau: r.niveau, jaar: r.jaar, voorlopig: false })
  return uit
}

/**
 * De nachtrun, elke nacht kort na middernacht (Nederlandse tijd):
 * - de omzet van het lopende jaar bijwerken, voor de balk;
 * - in de eerste nacht van het jaar de nieuwe niveaus berekenen; mist hij
 *   die, dan de nacht erna;
 * - de eerste twee weken van januari ook het oude jaar bijwerken (late
 *   facturen) en de niveaus opnieuw berekenen, maar alleen omhoog.
 */
export async function nachtrun(nu = new Date()): Promise<string> {
  const dag = datumInNederland(nu)
  const jaar = Number(dag.slice(0, 4))
  const januari = dag.slice(5, 7) === '01' && Number(dag.slice(8, 10)) <= 15
  const delen: string[] = []

  // Eerst de omzet van dit jaar: de balk en de voorlopige indeling hangen ervan af, ook als de rest misgaat.
  delen.push(`omzet ${jaar} bijgewerkt voor ${await werkOmzetBij(jaar)} bedrijven`)
  // Het programma begint in 2027. Daarvoor is er niets te berekenen.
  if (jaar < STARTJAAR) return delen.join('; ')

  if (januari) {
    await werkOmzetBij(jaar - 1)
    delen.push(`omzet ${jaar - 1} bijgewerkt`)
  }
  const [al] = await db.select({ id: klantNiveaus.id }).from(klantNiveaus)
    .where(and(eq(klantNiveaus.jaar, jaar), eq(klantNiveaus.handmatig, false))).limit(1)
  if (!al || januari) {
    const r = await berekenNiveaus(jaar, { alleenOmhoog: !!al })
    delen.push(`niveaus ${jaar}: ${VOLGORDE.map((n) => `${n} ${r.perNiveau[n]}`).join(', ')}`)
  }
  return delen.join('; ')
}

/* --------------------------- Handmatig niveau ---------------------------- */

/** Zet het niveau van één klant voor een jaar met de hand. De berekening laat het daarna staan. */
export async function zetNiveauHandmatig(organizationId: string, jaar: number, niveau: Niveau, reden: string): Promise<void> {
  if (!reden.trim()) throw new KlantniveauFout('Schrijf erbij waarom je het niveau met de hand zet.')
  if (!VOLGORDE.includes(niveau)) throw new KlantniveauFout('Onbekend niveau.')
  const set = { niveau, handmatig: true, reden: reden.trim(), berekendOp: new Date() }
  await db.insert(klantNiveaus).values({ organizationId, jaar, basisOmzetCents: 0, totaalOmzetCents: 0, ...set })
    .onConflictDoUpdate({ target: [klantNiveaus.organizationId, klantNiveaus.jaar], set })
}

/** Terug naar wat de berekening zegt, op de omzet die er al bij staat. */
export async function herstelBerekendNiveau(organizationId: string, jaar: number): Promise<void> {
  const [rij] = await db.select().from(klantNiveaus)
    .where(and(eq(klantNiveaus.organizationId, organizationId), eq(klantNiveaus.jaar, jaar)))
  if (!rij) return
  const niveaus = await leesNiveaus()
  const eerderBlue = await db.select({ id: klantNiveaus.id }).from(klantNiveaus)
    .where(and(eq(klantNiveaus.organizationId, organizationId), eq(klantNiveaus.niveau, 'blue'), eq(klantNiveaus.handmatig, false), lt(klantNiveaus.jaar, jaar))).limit(1)
  const niveau = eerderBlue.length ? 'blue' : niveauVoor(rij.basisOmzetCents, rij.totaalOmzetCents, niveaus)
  await db.update(klantNiveaus).set({ niveau, handmatig: false, reden: null })
    .where(eq(klantNiveaus.id, rij.id))
}

/* --------------------------------- Lezen --------------------------------- */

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
  niveaus: NiveauInstelling[]
  /** De vastgelegde rij voor dit niveau, of null (dan Black Label). Kan van het jaar ervoor zijn, vlak na de jaarwisseling. */
  berekening: {
    jaar: number
    basisOmzetCents: number
    totaalOmzetCents: number
    berekendOp: Date
    handmatig: boolean
    reden: string | null
  } | null
  /** De omzet tot nu toe in dit jaar, voor de balk (van de hele groep); null als die nog niet is opgehaald. */
  omzetDitJaar: { omzetCents: number; bijgewerktOp: Date } | null
  /** Of het programma al loopt (vanaf 1 januari 2027). Daarvoor zien klanten niets. */
  gestart: boolean
  /** Het niveau voor volgend jaar zoals het er nu voor staat: op de omzet van dit jaar tot vandaag, of met de hand gezet. */
  verwacht: { jaar: number; niveau: Niveau; handmatig: boolean; reden: string | null }
  /** De groep waarmee dit bedrijf samen telt, of null. */
  groep: { hoofdId: string; leden: { id: string; naam: string; slug: string }[] } | null
  incasso: boolean
  /** Correcties voor voorgefinancierd advertentiebudget, van dit bedrijf. */
  correcties: OmzetCorrectie[]
  afspraak: Afspraak | null
  korting: Korting
}

/** Niveau, afspraak, lopende omzet en de korting die daaruit volgt, voor een klant op een dag. */
export async function klantPrijzen(organizationId: string, nu = new Date()): Promise<KlantPrijzen> {
  const dag = datumInNederland(nu)
  const jaar = Number(dag.slice(0, 4))
  const [[bedrijf], [rij], [afspraakRij], niveaus] = await Promise.all([
    db.select({ incasso: organizations.automatischeIncasso, groep: organizations.niveauGroep }).from(organizations).where(eq(organizations.id, organizationId)),
    // Het niveau van dit jaar; is dat er (nog) niet, dan dat van het jaar ervoor.
    db.select().from(klantNiveaus)
      .where(and(eq(klantNiveaus.organizationId, organizationId), lte(klantNiveaus.jaar, jaar)))
      .orderBy(desc(klantNiveaus.jaar)).limit(1),
    db.select().from(prijsafspraken).where(eq(prijsafspraken.organizationId, organizationId)),
    leesNiveaus(),
  ])
  if (!bedrijf) throw new KlantniveauFout('Onbekend bedrijf.')
  // De groep: het hoofd en iedereen die eronder valt. De balk telt hun omzet samen.
  const hoofdId = bedrijf.groep ?? organizationId
  const leden = await db
    .select({ id: organizations.id, naam: organizations.name, slug: organizations.slug })
    .from(organizations)
    .where(and(isNull(organizations.samengevoegdIn), or(eq(organizations.id, hoofdId), eq(organizations.niveauGroep, hoofdId))))
    .orderBy(asc(organizations.name))
  // Alle jaren van de groep, met de correcties eraf.
  const alleRijen = await gecorrigeerd(await db
    .select({ organizationId: klantOmzet.organizationId, jaar: klantOmzet.jaar, omzetCents: klantOmzet.omzetCents, bijgewerktOp: klantOmzet.bijgewerktOp })
    .from(klantOmzet)
    .where(and(inArray(klantOmzet.organizationId, leden.map((l) => l.id)), lte(klantOmzet.jaar, jaar))))
  const omzetRijen = alleRijen.filter((r) => r.jaar === jaar)
  // Wat volgend jaar wordt: Blue als het ooit Blue was, anders op de omzet tot nu; met de hand gezet gaat voor.
  const ledenIds = leden.map((l) => l.id)
  const alleJaren = [{ som: alleRijen.reduce((t, r) => t + r.omzetCents, 0) }]
  const [ooitBlue, [volgendHand], correcties] = await Promise.all([
    db.select({ id: klantNiveaus.id }).from(klantNiveaus)
      .where(and(inArray(klantNiveaus.organizationId, ledenIds), eq(klantNiveaus.niveau, 'blue'), lte(klantNiveaus.jaar, jaar))).limit(1),
    db.select().from(klantNiveaus)
      .where(and(eq(klantNiveaus.organizationId, organizationId), eq(klantNiveaus.jaar, jaar + 1), eq(klantNiveaus.handmatig, true))),
    correctiesVan(organizationId),
  ])
  const ditJaar = omzetRijen.reduce((s, r) => s + r.omzetCents, 0)
  const verwacht = volgendHand
    ? { jaar: jaar + 1, niveau: volgendHand.niveau, handmatig: true, reden: volgendHand.reden }
    : {
        jaar: jaar + 1,
        niveau: ooitBlue.length ? ('blue' as const) : niveauVoor(ditJaar, Math.max(ditJaar, Number(alleJaren[0]?.som ?? 0)), niveaus),
        handmatig: false,
        reden: null,
      }
  const omzet = omzetRijen.length
    ? {
        omzetCents: omzetRijen.reduce((s, r) => s + r.omzetCents, 0),
        bijgewerktOp: new Date(Math.max(...omzetRijen.map((r) => new Date(r.bijgewerktOp).getTime()))),
      }
    : null
  // Een rij van twee jaar terug is geen niveau meer: dan is er gewoon niets berekend.
  const geldig = rij && rij.jaar >= jaar - 1 ? rij : undefined
  const niveau: Niveau = geldig?.niveau ?? 'black_label'
  const afspraak = naarAfspraak(afspraakRij)
  return {
    jaar,
    niveau,
    niveaus,
    berekening: geldig
      ? {
          jaar: geldig.jaar,
          basisOmzetCents: geldig.basisOmzetCents,
          totaalOmzetCents: geldig.totaalOmzetCents,
          berekendOp: geldig.berekendOp,
          handmatig: geldig.handmatig,
          reden: geldig.reden,
        }
      : null,
    omzetDitJaar: omzet,
    gestart: programmaGestart(nu),
    verwacht,
    groep: leden.length > 1 ? { hoofdId, leden } : null,
    incasso: bedrijf.incasso,
    correcties,
    afspraak,
    korting: kortingVoor({ niveau, incasso: bedrijf.incasso, afspraak, dag, niveaus }),
  }
}

/* ------------------------- Afspraken en incasso -------------------------- */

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

/**
 * Zet een bedrijf in de groep van een ander bedrijf, of haalt het eruit
 * (hoofdId null). Groepen zijn één laag diep: het hoofd hoort zelf nergens
 * bij, en een hoofd met leden kan niet onder een ander hangen.
 */
export async function zetNiveauGroep(organizationId: string, hoofdId: string | null): Promise<void> {
  if (hoofdId) {
    if (hoofdId === organizationId) throw new KlantniveauFout('Kies een ander bedrijf.')
    const [hoofd] = await db.select({ groep: organizations.niveauGroep, naam: organizations.name })
      .from(organizations).where(eq(organizations.id, hoofdId))
    if (!hoofd) throw new KlantniveauFout('Onbekend bedrijf.')
    if (hoofd.groep) throw new KlantniveauFout(`${hoofd.naam} hoort zelf al bij een groep. Kies het hoofd van die groep.`)
    const [lid] = await db.select({ id: organizations.id }).from(organizations)
      .where(eq(organizations.niveauGroep, organizationId)).limit(1)
    if (lid) throw new KlantniveauFout('Dit bedrijf is zelf het hoofd van een groep. Haal de andere bedrijven er eerst uit.')
  }
  await db.update(organizations).set({ niveauGroep: hoofdId, updatedAt: new Date() }).where(eq(organizations.id, organizationId))
}

export async function zetIncasso(organizationId: string, aan: boolean): Promise<void> {
  // De geschiedenis telt: een taak krijgt de incassokorting van de dag waarop hij is aangemaakt.
  await db.transaction(async (tx) => {
    const [oud] = await tx.select({ aan: organizations.automatischeIncasso }).from(organizations)
      .where(eq(organizations.id, organizationId)).for('update')
    if (!oud || oud.aan === aan) return
    await tx.update(organizations).set({ automatischeIncasso: aan, updatedAt: new Date() }).where(eq(organizations.id, organizationId))
    await tx.insert(incassoWijzigingen).values({ organizationId, aan })
  })
}

/** Hoeveel klanten er per niveau in een jaar zitten, en wanneer dat berekend is. */
export async function niveauTelling(jaar: number): Promise<{ perNiveau: Record<Niveau, number>; berekendOp: Date | null; handmatig: number }> {
  const rijen = await db
    .select({ niveau: klantNiveaus.niveau, berekendOp: klantNiveaus.berekendOp, handmatig: klantNiveaus.handmatig })
    .from(klantNiveaus)
    .where(eq(klantNiveaus.jaar, jaar))
  const perNiveau: Record<Niveau, number> = { black_label: 0, brons: 0, zilver: 0, goud: 0, blue: 0 }
  let berekendOp: Date | null = null
  let handmatig = 0
  for (const r of rijen) {
    perNiveau[r.niveau]++
    if (r.handmatig) handmatig++
    else if (!berekendOp || r.berekendOp > berekendOp) berekendOp = r.berekendOp
  }
  return { perNiveau, berekendOp, handmatig }
}
