import { and, count, desc, eq, gte, sql } from 'drizzle-orm'
import { db } from '@/db'
import { deals, organizations, portaalUitnodigingen, websiteAanvragen } from '@/db/schema'
import type { WebsiteAanvraag } from '@/db/schema'
import { verstuurMelding } from '@/lib/mail'
import { dealVanAanvraag } from './aanvraag-deal'
import { koppelIntelligence, appUrl } from './intelligence'
import { teamRegels } from './intelligence-regels'
import {
  AanvraagFout,
  HERGEBRUIK_MS,
  MAX_PER_UUR,
  TeDrukFout,
  hashSleutel,
  magHergebruiken,
  mailAfgerond,
  mailGestart,
  AANVRAAG_SOORTEN,
  maakSleutel,
  sleutelKlopt,
  voegSamen,
  type AanvraagAanvulling,
  type AanvraagSoort,
  type AanvraagStart,
  type AanvraagStatus,
} from './aanvragen-regels'
import { magMarketing } from './registers'

/* -------------------------------------------------------------------------
   Aanvragen vanaf jamesrobinson.nl: alles wat de database raakt. De regels
   zelf (validatie, samenvoegen, sleutel, hergebruik, mails) staan in
   aanvragen-regels.ts en zijn daar zonder database getest.
   ------------------------------------------------------------------------- */

type Gebruiker = { id: string; role: string }

/** Een verkeerde sleutel of een onbekend id. Naar buiten toe hetzelfde antwoord. */
export class SleutelFout extends Error {}

/** Waar de meldingen heen gaan. */
function meldAdres(soort: AanvraagSoort): string {
  if (soort === 'past_het') return 'support@jamesrobinson.nl'
  return process.env.AANVRAAG_MAIL_AAN?.trim() || 'sales@jamesrobinson.nl'
}

function beheerUrl(): string | null {
  const basis = appUrl()
  return basis ? `${basis}/beheer/marketing/website/aanvragen` : null
}

/**
 * Verstuurt een melding. Mislukt dat, dan loggen we het en gaat de rest
 * gewoon door: een aanvraag kwijtraken omdat de mail haperde is erger dan
 * een gemiste mail (de aanvraag staat in het portaal).
 */
async function meld(soort: AanvraagSoort, m: { onderwerp: string; tekst: string }, antwoordAan: string): Promise<void> {
  try {
    await verstuurMelding({ aan: meldAdres(soort), antwoordAan, onderwerp: m.onderwerp, tekst: m.tekst })
  } catch (fout) {
    console.warn('[aanvraag] melding niet verstuurd:', fout instanceof Error ? fout.message : 'onbekend')
  }
}

/* ------------------------------ Starten ------------------------------ */

/** Hoeveel nieuwe aanvragen er het afgelopen uur binnenkwamen. */
export async function telLaatsteUur(nu = new Date()): Promise<number> {
  const [rij] = await db
    .select({ aantal: count() })
    .from(websiteAanvragen)
    .where(gte(websiteAanvragen.createdAt, new Date(nu.getTime() - 60 * 60 * 1000)))
  return rij?.aantal ?? 0
}

export type StartUitslag = { id: string; sleutel: string; hergebruikt: boolean }

/**
 * Begint een aanvraag met alleen het mailadres, of gaat verder op een open
 * aanvraag van hetzelfde mailadres en dezelfde soort van de laatste 24 uur.
 * Elke keer een nieuwe sleutel: de oude werkt daarna niet meer.
 *
 * De eerste mail ("Nieuwe aanvraag gestart") gaat alleen bij een nieuwe aanvraag.
 */
export async function startAanvraag(start: AanvraagStart, nu = new Date()): Promise<StartUitslag> {
  const sleutel = maakSleutel()
  const hash = hashSleutel(sleutel)

  const [open] = await db
    .select()
    .from(websiteAanvragen)
    .where(
      and(
        eq(websiteAanvragen.email, start.email),
        eq(websiteAanvragen.soort, start.soort),
        eq(websiteAanvragen.afgerond, false),
        eq(websiteAanvragen.status, 'nieuw'),
        gte(websiteAanvragen.createdAt, new Date(nu.getTime() - HERGEBRUIK_MS)),
      ),
    )
    .orderBy(desc(websiteAanvragen.createdAt))
    .limit(1)

  if (open && magHergebruiken(open, start, nu)) {
    await db
      .update(websiteAanvragen)
      .set({ sleutelHash: hash, updatedAt: nu, ...(open.bron ? {} : { bron: start.bron }), ...(open.utm ? {} : { utm: start.utm }) })
      .where(eq(websiteAanvragen.id, open.id))
    return { id: open.id, sleutel, hergebruikt: true }
  }

  if ((await telLaatsteUur(nu)) >= MAX_PER_UUR) {
    throw new TeDrukFout(`Er kwamen dit uur al ${MAX_PER_UUR} aanvragen binnen. Er is iets mis; kijk in de logs.`)
  }

  const [rij] = await db
    .insert(websiteAanvragen)
    .values({ soort: start.soort, email: start.email, sleutelHash: hash, bron: start.bron, utm: start.utm, createdAt: nu, updatedAt: nu })
    .returning()
  if (!rij) throw new Error('De aanvraag kon niet worden opgeslagen.')

  // De podcast-wachtlijst is alleen een mailadres: geen mail per aanmelding.
  if (rij.soort !== 'podcast') await meld(rij.soort, mailGestart({ ...rij, antwoorden: {} }, beheerUrl()), rij.email)
  return { id: rij.id, sleutel, hergebruikt: false }
}

/* ------------------------------ Aanvullen ------------------------------ */

/**
 * Voegt antwoorden toe aan een aanvraag, alleen met de juiste sleutel. In een
 * transactie met een rijslot, zodat twee aanvullingen vlak na elkaar elkaars
 * antwoorden niet wegschrijven. Wordt de aanvraag nu afgerond, dan gaat de
 * mail met alle antwoorden (na de opslag, en nooit ten koste daarvan).
 */
export async function vulAanvraagAan(a: AanvraagAanvulling, nu = new Date()): Promise<{ afgerond: boolean }> {
  const uitslag = await db.transaction(async (tx) => {
    const [huidig] = await tx.select().from(websiteAanvragen).where(eq(websiteAanvragen.id, a.id)).for('update').limit(1)
    if (!huidig || !sleutelKlopt(a.sleutel, huidig.sleutelHash)) throw new SleutelFout('Verkeerde sleutel of onbekende aanvraag.')
    const samen = voegSamen(huidig, a)
    const [na] = await tx
      .update(websiteAanvragen)
      .set({
        antwoorden: samen.antwoorden,
        stap: samen.stap,
        afgerond: samen.afgerond,
        afgerondAt: samen.netAfgerond ? nu : huidig.afgerondAt,
        updatedAt: nu,
      })
      .where(eq(websiteAanvragen.id, huidig.id))
      .returning()
    return { na: na!, netAfgerond: samen.netAfgerond }
  })

  if (uitslag.netAfgerond) {
    // Intelligence: meteen het bedrijf, de concurrenten, de meetset en de
    // toegang tot het portaal. Mislukt dat, dan staat de aanvraag er toch en
    // hoort het team het in de mail; de knop bij de aanvraag probeert opnieuw.
    let extra: string[] = []
    if (uitslag.na.soort === 'intelligence') {
      try {
        const k = await koppelIntelligence(uitslag.na.id, { door: null, uitnodigen: 'auto' }, nu)
        extra = teamRegels(k.koppeling, k.uitnodiging, appUrl())
      } catch (fout) {
        const reden = fout instanceof Error ? fout.message : 'onbekend'
        console.error('[aanvraag] Intelligence koppelen mislukt:', reden)
        extra = teamRegels(null, null, appUrl(), reden)
      }
    }
    // "Past het bij ons?" (ook vanaf een toolpagina): wie hem helemaal invult,
    // is een lead en komt meteen in de pijplijn. Half ingevuld blijft in de
    // inbox, om na te bellen. Mislukt het, dan staat de knop Maak een deal er nog.
    if (uitslag.na.soort === 'past_het') {
      try {
        const d = await automatischeDeal(uitslag.na.id, nu)
        if (d) extra = [`In de pijplijn gezet als deal bij ${d.bedrijf}${d.nieuwBedrijf ? ' (nieuw bedrijf)' : ''}.`]
      } catch (fout) {
        const reden = fout instanceof Error ? fout.message : 'onbekend'
        console.error('[aanvraag] automatische deal mislukt:', reden)
        extra = [`Automatisch een deal maken lukte niet (${reden}). Gebruik de knop Maak een deal bij de aanvraag.`]
      }
    }
    if (uitslag.na.soort !== 'podcast') await meld(uitslag.na.soort, mailAfgerond(uitslag.na, beheerUrl(), extra), uitslag.na.email)
  }
  return { afgerond: uitslag.na.afgerond }
}

/* ------------------------------ Het scherm ------------------------------ */

export type AanvraagRij = WebsiteAanvraag & {
  dealTitel: string | null
  klantSlug: string | null
  klantNaam: string | null
  klantId: string | null
  intelligenceStatus: 'aangevraagd' | 'actief' | 'gestopt' | null
  laatsteUitnodiging: Date | null
}

export async function lijstAanvragen(filter: { soort?: string; status?: string } = {}): Promise<AanvraagRij[]> {
  const voorwaarden = []
  const soort = AANVRAAG_SOORTEN.find((s) => s === filter.soort)
  if (soort) voorwaarden.push(eq(websiteAanvragen.soort, soort))
  if (filter.status === 'nieuw' || filter.status === 'in_behandeling' || filter.status === 'afgehandeld' || filter.status === 'geen_match') {
    voorwaarden.push(eq(websiteAanvragen.status, filter.status))
  }
  const rijen = await db
    .select({
      a: websiteAanvragen,
      dealTitel: deals.title,
      klantSlug: organizations.slug,
      klantNaam: organizations.name,
      klantId: organizations.id,
      intelligenceStatus: organizations.intelligenceStatus,
      laatsteUitnodiging: sql<string | null>`(SELECT max(${portaalUitnodigingen.createdAt}) FROM ${portaalUitnodigingen} WHERE ${portaalUitnodigingen.email} = ${websiteAanvragen.email})`,
    })
    .from(websiteAanvragen)
    .leftJoin(deals, eq(deals.id, websiteAanvragen.dealId))
    .leftJoin(organizations, sql`${organizations.id} = coalesce(${websiteAanvragen.organizationId}, ${deals.organizationId})`)
    .where(voorwaarden.length ? and(...voorwaarden) : undefined)
    .orderBy(desc(websiteAanvragen.createdAt))
    .limit(1000)
  return rijen.map((r) => ({
    ...r.a,
    dealTitel: r.dealTitel,
    klantSlug: r.klantSlug,
    klantNaam: r.klantNaam,
    klantId: r.klantId,
    intelligenceStatus: r.intelligenceStatus,
    laatsteUitnodiging: r.laatsteUitnodiging ? new Date(r.laatsteUitnodiging) : null,
  }))
}

/** Status en notitie van één aanvraag. */
export async function wijzigAanvraag(id: string, wijziging: { status: AanvraagStatus; notitie: string | null }, door: Gebruiker, nu = new Date()): Promise<void> {
  if (!magMarketing(door.role, 'bewerken')) throw new AanvraagFout('Alleen het team kan aanvragen bijwerken.')
  const [rij] = await db
    .update(websiteAanvragen)
    .set({ status: wijziging.status, notitie: wijziging.notitie?.trim().slice(0, 5000) || null, updatedAt: nu })
    .where(eq(websiteAanvragen.id, id))
    .returning({ id: websiteAanvragen.id })
  if (!rij) throw new AanvraagFout('Deze aanvraag bestaat niet meer. Herlaad de lijst.')
}

/**
 * Verwijdert een aanvraag, bijvoorbeeld een test. Alleen het team, en in het
 * scherm pas na een tweede klik. Een deal die er al van gemaakt is, blijft in
 * de pijplijn staan: die haal je daar weg als dat ook moet.
 */
export async function verwijderAanvraag(id: string, door: Gebruiker): Promise<void> {
  if (!magMarketing(door.role, 'bewerken')) throw new AanvraagFout('Alleen het team kan aanvragen verwijderen.')
  const [rij] = await db.delete(websiteAanvragen).where(eq(websiteAanvragen.id, id)).returning({ id: websiteAanvragen.id })
  if (!rij) throw new AanvraagFout('Deze aanvraag bestaat niet meer. Herlaad de lijst.')
  console.log(`[aanvraag] verwijderd door ${door.id}.`)
}

/* ------------------------------ Maak een deal ------------------------------ */

/** Een deal zonder eigenaar, voor een afgeronde aanvraag. Niets als er al een deal is. */
async function automatischeDeal(id: string, nu: Date): Promise<DealUitslag | null> {
  return db.transaction(async (tx) => {
    const [a] = await tx.select().from(websiteAanvragen).where(eq(websiteAanvragen.id, id)).for('update').limit(1)
    if (!a || a.dealId) return null
    const d = await dealVanAanvraag(tx, a, null, nu)
    return d.dealId ? { dealId: d.dealId, bedrijf: d.organisatie.name, nieuwBedrijf: d.nieuwBedrijf, nieuwContact: d.nieuwContact } : null
  })
}

export type DealUitslag = { dealId: string; bedrijf: string; nieuwBedrijf: boolean; nieuwContact: boolean }

/**
 * De knop Maak een deal: bedrijf, contactpersoon en deal in de eerste fase,
 * gekoppeld aan wat er al is (zie dealVanAanvraag). In een transactie met de
 * aanvraag op slot, zodat twee keer tegelijk klikken geen twee deals geeft.
 */
export async function maakDealVanAanvraag(id: string, door: Gebruiker, nu = new Date()): Promise<DealUitslag> {
  if (!magMarketing(door.role, 'bewerken')) throw new AanvraagFout('Alleen het team kan een deal maken.')
  return db.transaction(async (tx) => {
    const [a] = await tx.select().from(websiteAanvragen).where(eq(websiteAanvragen.id, id)).for('update').limit(1)
    if (!a) throw new AanvraagFout('Deze aanvraag bestaat niet meer. Herlaad de lijst.')
    if (a.dealId) throw new AanvraagFout('Van deze aanvraag is al een deal gemaakt.')
    const d = await dealVanAanvraag(tx, a, door.id, nu)
    return { dealId: d.dealId!, bedrijf: d.organisatie.name, nieuwBedrijf: d.nieuwBedrijf, nieuwContact: d.nieuwContact }
  })
}
