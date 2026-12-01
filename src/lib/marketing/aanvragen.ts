import { and, count, desc, eq, gte, isNull, sql } from 'drizzle-orm'
import { db } from '@/db'
import { contacts, deals, organizations, websiteAanvragen } from '@/db/schema'
import type { WebsiteAanvraag } from '@/db/schema'
import { verstuurMelding } from '@/lib/mail'
import { createContact } from '@/lib/crm'
import { maakDeal } from '@/lib/pijplijn'
import { uniekeSlug } from '@/lib/admin'
import { splitsNaam, volledigeNaam } from '@/lib/namen'
import {
  AanvraagFout,
  HERGEBRUIK_MS,
  MAX_PER_UUR,
  SOORT_NAAM,
  TeDrukFout,
  crmGegevens,
  dealNotitie,
  domeinVan,
  hashSleutel,
  magHergebruiken,
  mailAfgerond,
  mailGestart,
  maakSleutel,
  sleutelKlopt,
  voegSamen,
  type AanvraagAanvulling,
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
export function meldAdres(): string {
  return process.env.AANVRAAG_MAIL_AAN?.trim() || 'sales@jamesrobinson.nl'
}

function beheerUrl(): string | null {
  const basis = process.env.APP_URL?.trim().replace(/\/+$/, '')
  return basis ? `${basis}/beheer/marketing/website/aanvragen` : null
}

/**
 * Verstuurt een melding. Mislukt dat, dan loggen we het en gaat de rest
 * gewoon door: een aanvraag kwijtraken omdat de mail haperde is erger dan
 * een gemiste mail (de aanvraag staat in het portaal).
 */
async function meld(m: { onderwerp: string; tekst: string }, antwoordAan: string): Promise<void> {
  try {
    await verstuurMelding({ aan: meldAdres(), antwoordAan, onderwerp: m.onderwerp, tekst: m.tekst })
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

  await meld(mailGestart({ ...rij, antwoorden: {} }, beheerUrl()), rij.email)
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

  if (uitslag.netAfgerond) await meld(mailAfgerond(uitslag.na, beheerUrl()), uitslag.na.email)
  return { afgerond: uitslag.na.afgerond }
}

/* ------------------------------ Het scherm ------------------------------ */

export type AanvraagRij = WebsiteAanvraag & { dealTitel: string | null; klantSlug: string | null }

export async function lijstAanvragen(filter: { soort?: string; status?: string } = {}): Promise<AanvraagRij[]> {
  const voorwaarden = []
  if (filter.soort === 'past_het' || filter.soort === 'intelligence') voorwaarden.push(eq(websiteAanvragen.soort, filter.soort))
  if (filter.status === 'nieuw' || filter.status === 'in_behandeling' || filter.status === 'afgehandeld' || filter.status === 'geen_match') {
    voorwaarden.push(eq(websiteAanvragen.status, filter.status))
  }
  const rijen = await db
    .select({ a: websiteAanvragen, dealTitel: deals.title, klantSlug: organizations.slug })
    .from(websiteAanvragen)
    .leftJoin(deals, eq(deals.id, websiteAanvragen.dealId))
    .leftJoin(organizations, eq(organizations.id, deals.organizationId))
    .where(voorwaarden.length ? and(...voorwaarden) : undefined)
    .orderBy(desc(websiteAanvragen.createdAt))
    .limit(1000)
  return rijen.map((r) => ({ ...r.a, dealTitel: r.dealTitel, klantSlug: r.klantSlug }))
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

/* ------------------------------ Maak een deal ------------------------------ */

export type DealUitslag = { dealId: string; bedrijf: string; nieuwBedrijf: boolean; nieuwContact: boolean }

/**
 * Maakt van een aanvraag een deal in de eerste fase van de pijplijn, met als
 * bron inbound (via de website).
 *
 * Wat er al is, wordt gebruikt in plaats van opnieuw aangemaakt:
 * 1. Staat het mailadres al bij een contactpersoon van een bedrijf, dan is
 *    dat het bedrijf en de contactpersoon.
 * 2. Anders een bedrijf met dezelfde naam, hetzelfde websitedomein of
 *    hetzelfde algemene mailadres.
 * 3. Anders een nieuw bedrijf als lead: de bedrijfsnaam uit de antwoorden, of
 *    het mailadres als er geen naam is.
 */
export async function maakDealVanAanvraag(id: string, door: Gebruiker, nu = new Date()): Promise<DealUitslag> {
  if (!magMarketing(door.role, 'bewerken')) throw new AanvraagFout('Alleen het team kan een deal maken.')
  const [a] = await db.select().from(websiteAanvragen).where(eq(websiteAanvragen.id, id)).limit(1)
  if (!a) throw new AanvraagFout('Deze aanvraag bestaat niet meer. Herlaad de lijst.')
  if (a.dealId) throw new AanvraagFout('Van deze aanvraag is al een deal gemaakt.')

  const g = crmGegevens(a.antwoorden, a.email)

  /* --- Bestaat het mailadres al? --- */
  const [bekend] = await db
    .select({ id: contacts.id, organizationId: contacts.organizationId, phone: contacts.phone, mobile: contacts.mobile })
    .from(contacts)
    .where(and(sql`lower(${contacts.email}) = ${a.email}`, sql`${contacts.organizationId} IS NOT NULL`))
    .limit(1)

  /* --- Het bedrijf --- */
  let org: { id: string; name: string } | undefined
  if (bekend?.organizationId) {
    ;[org] = await db.select({ id: organizations.id, name: organizations.name }).from(organizations).where(eq(organizations.id, bekend.organizationId)).limit(1)
  }
  if (!org && g.bedrijf) {
    ;[org] = await db
      .select({ id: organizations.id, name: organizations.name })
      .from(organizations)
      .where(sql`lower(${organizations.name}) = lower(${g.bedrijf})`)
      .limit(1)
  }
  const domein = domeinVan(g.website)
  if (!org && domein) {
    ;[org] = await db
      .select({ id: organizations.id, name: organizations.name })
      .from(organizations)
      .where(sql`regexp_replace(regexp_replace(lower(${organizations.website}), '^https?://', ''), '^www\\.', '') ~ ${`^${domein.replace(/[.]/g, '\\.')}(/|$)`}`)
      .limit(1)
  }
  if (!org) {
    ;[org] = await db
      .select({ id: organizations.id, name: organizations.name })
      .from(organizations)
      .where(sql`lower(${organizations.email}) = ${a.email}`)
      .limit(1)
  }
  let nieuwBedrijf = false
  if (!org) {
    const naam = g.bedrijf ?? a.email
    ;[org] = await db
      .insert(organizations)
      .values({ slug: await uniekeSlug(naam), name: naam, status: 'lead', website: g.website, leadSource: 'inbound' })
      .returning({ id: organizations.id, name: organizations.name })
    if (!org) throw new AanvraagFout('Het bedrijf kon niet worden opgeslagen.')
    nieuwBedrijf = true
  }

  /* --- De contactpersoon --- */
  let contactId: string | null = bekend && bekend.organizationId === org.id ? bekend.id : null
  if (!contactId) {
    const [inBedrijf] = await db
      .select({ id: contacts.id })
      .from(contacts)
      .where(and(eq(contacts.organizationId, org.id), sql`lower(${contacts.email}) = ${a.email}`))
      .limit(1)
    contactId = inBedrijf?.id ?? null
  }
  let nieuwContact = false
  if (!contactId) {
    const [heeftVast] = await db
      .select({ id: contacts.id })
      .from(contacts)
      .where(and(eq(contacts.organizationId, org.id), eq(contacts.isPrimary, true)))
      .limit(1)
    const delen = splitsNaam(g.naam ?? '')
    const c = await createContact({
      organizationId: org.id,
      name: volledigeNaam(delen) || g.naam || a.email,
      ...delen,
      email: a.email,
      phone: g.telefoon,
      isPrimary: !heeftVast,
    })
    contactId = c.id
    nieuwContact = true
  }

  /* --- De deal --- */
  const deal = await maakDeal({
    organizationId: org.id,
    contactId,
    title: `${SOORT_NAAM[a.soort]}: ${org.name}`,
    source: 'inbound',
    ownerUserId: door.id,
    nextAction: 'Contact opnemen over de aanvraag van de website',
    nextActionOn: nu,
    notes: dealNotitie(a),
  })

  // Alleen invullen als er nog geen deal stond: twee keer tegelijk klikken mag geen twee koppelingen geven.
  const [gekoppeld] = await db
    .update(websiteAanvragen)
    .set({ dealId: deal.id, status: a.status === 'nieuw' ? 'in_behandeling' : a.status, updatedAt: nu })
    .where(and(eq(websiteAanvragen.id, a.id), isNull(websiteAanvragen.dealId)))
    .returning({ id: websiteAanvragen.id })
  if (!gekoppeld) {
    await db.delete(deals).where(eq(deals.id, deal.id))
    throw new AanvraagFout('Van deze aanvraag is net al een deal gemaakt. Herlaad de lijst.')
  }

  return { dealId: deal.id, bedrijf: org.name, nieuwBedrijf, nieuwContact }
}
