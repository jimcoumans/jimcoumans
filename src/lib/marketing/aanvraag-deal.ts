import { and, eq, isNull, sql } from 'drizzle-orm'
import { db } from '@/db'
import { contacts, organizations, websiteAanvragen } from '@/db/schema'
import type { WebsiteAanvraag } from '@/db/schema'
import { createContact } from '@/lib/crm'
import { PijplijnError, maakDeal } from '@/lib/pijplijn'
import { uniekeSlug } from '@/lib/admin'
import { splitsNaam, volledigeNaam } from '@/lib/namen'
import { AanvraagFout, SOORT_NAAM, crmGegevens, dealNotitie, domeinVan } from './aanvragen-regels'
import { naamUitDomein, websiteUrl } from './intelligence-regels'

/* -------------------------------------------------------------------------
   Van een aanvraag een bedrijf, contactpersoon en deal maken, binnen een
   transactie die de aanroeper opent. Los van aanvragen.ts zodat zowel de
   knop Maak een deal als de Intelligence-koppeling dit kan gebruiken.
   ------------------------------------------------------------------------- */

/** Een lopende transactie. */
export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

export type DealVanAanvraag = {
  /** Leeg als er geen deal kon komen (geen fases in de pijplijn) en die niet verplicht was. */
  dealId: string | null
  organisatie: { id: string; name: string; slug: string }
  contactId: string
  nieuwBedrijf: boolean
  nieuwContact: boolean
}

/**
 * Maakt van een aanvraag een deal in de eerste fase van de pijplijn, met als
 * bron inbound (via de website). De aanroeper heeft de aanvraag in deze
 * transactie al op slot gezet en gecontroleerd dat er nog geen deal is.
 *
 * Wat er al is, wordt gebruikt in plaats van opnieuw aangemaakt:
 * 1. Staat het mailadres al bij een contactpersoon van een bedrijf, dan is
 *    dat het bedrijf en de contactpersoon.
 * 2. Anders een bedrijf met dezelfde naam, hetzelfde websitedomein of
 *    hetzelfde algemene mailadres.
 * 3. Anders een nieuw bedrijf: de bedrijfsnaam uit de antwoorden, anders een
 *    naam uit het domein, anders het mailadres. Bij Intelligence als
 *    prospect (ze hebben zich aangemeld), anders als lead.
 */
export async function dealVanAanvraag(
  tx: Tx,
  a: WebsiteAanvraag,
  ownerUserId: string | null,
  nu: Date,
  opties: { dealVerplicht?: boolean } = {},
): Promise<DealVanAanvraag> {
  if (a.dealId) throw new AanvraagFout('Van deze aanvraag is al een deal gemaakt.')
  const g = crmGegevens(a.antwoorden, a.email)
  const kolommen = { id: organizations.id, name: organizations.name, slug: organizations.slug }
  // Een bedrijf dat in een ander is opgegaan, is geen kandidaat meer.
  const actief = isNull(organizations.samengevoegdIn)

  /* --- Bestaat het mailadres al? --- */
  const [bekend] = await tx
    .select({ id: contacts.id, organizationId: contacts.organizationId })
    .from(contacts)
    .where(and(sql`lower(${contacts.email}) = ${a.email}`, sql`${contacts.organizationId} IS NOT NULL`, isNull(contacts.samengevoegdIn)))
    .limit(1)

  /* --- Het bedrijf --- */
  let org: { id: string; name: string; slug: string } | undefined
  if (bekend?.organizationId) {
    ;[org] = await tx.select(kolommen).from(organizations).where(eq(organizations.id, bekend.organizationId)).limit(1)
  }
  if (!org && g.bedrijf) {
    ;[org] = await tx.select(kolommen).from(organizations).where(and(sql`lower(${organizations.name}) = lower(${g.bedrijf})`, actief)).limit(1)
  }
  const domein = domeinVan(g.website)
  if (!org && domein) {
    ;[org] = await tx
      .select(kolommen)
      .from(organizations)
      .where(and(sql`regexp_replace(regexp_replace(lower(${organizations.website}), '^https?://', ''), '^www\\.', '') ~ ${`^${domein.replace(/[.]/g, '\\.')}(/|$)`}`, actief))
      .limit(1)
  }
  if (!org) {
    ;[org] = await tx.select(kolommen).from(organizations).where(and(sql`lower(${organizations.email}) = ${a.email}`, actief)).limit(1)
  }
  let nieuwBedrijf = false
  if (!org) {
    const naam = g.bedrijf ?? naamUitDomein(domein) ?? a.email
    ;[org] = await tx
      .insert(organizations)
      .values({
        slug: await uniekeSlug(naam, tx),
        name: naam,
        status: a.soort === 'intelligence' ? 'prospect' : 'lead',
        website: websiteUrl(g.website) ?? g.website,
        leadSource: 'inbound',
      })
      .returning(kolommen)
    if (!org) throw new AanvraagFout('Het bedrijf kon niet worden opgeslagen.')
    nieuwBedrijf = true
  }

  /* --- De contactpersoon --- */
  let contactId: string | null = bekend && bekend.organizationId === org.id ? bekend.id : null
  if (!contactId) {
    const [inBedrijf] = await tx
      .select({ id: contacts.id })
      .from(contacts)
      .where(and(eq(contacts.organizationId, org.id), sql`lower(${contacts.email}) = ${a.email}`, isNull(contacts.samengevoegdIn)))
      .limit(1)
    contactId = inBedrijf?.id ?? null
  }
  let nieuwContact = false
  if (!contactId) {
    const [heeftVast] = await tx
      .select({ id: contacts.id })
      .from(contacts)
      .where(and(eq(contacts.organizationId, org.id), eq(contacts.isPrimary, true)))
      .limit(1)
    const delen = splitsNaam(g.naam ?? '')
    const c = await createContact(
      { organizationId: org.id, name: volledigeNaam(delen) || g.naam || a.email, ...delen, email: a.email, phone: g.telefoon, isPrimary: !heeftVast },
      tx,
    )
    contactId = c.id
    nieuwContact = true
  }

  /* --- De deal ---
     Zonder fases in de pijplijn kan er geen deal komen. Bij de knop is dat
     een fout; bij Intelligence gaat de rest gewoon door. */
  let dealId: string | null = null
  try {
    const deal = await maakDeal(
      {
        organizationId: org.id,
        contactId,
        title: `${SOORT_NAAM[a.soort]}: ${org.name}`,
        source: 'inbound',
        ownerUserId,
        nextAction: 'Contact opnemen over de aanvraag van de website',
        nextActionOn: nu,
        notes: dealNotitie(a),
      },
      tx,
    )
    dealId = deal.id
  } catch (fout) {
    if (opties.dealVerplicht !== false || !(fout instanceof PijplijnError)) throw fout
    console.warn('[aanvraag] geen deal gemaakt:', fout.message)
  }

  await tx
    .update(websiteAanvragen)
    .set({ dealId, organizationId: org.id, status: a.status === 'nieuw' ? 'in_behandeling' : a.status, updatedAt: nu })
    .where(eq(websiteAanvragen.id, a.id))

  return { dealId, organisatie: org, contactId, nieuwBedrijf, nieuwContact }
}
