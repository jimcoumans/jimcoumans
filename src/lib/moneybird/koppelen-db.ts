/* -------------------------------------------------------------------------
   Moneybird-contacten koppelen aan bedrijven in het CRM. De regels staan in
   ./koppelen.ts; hier het ophalen, bewaren en de handelingen van het team.

   - De sync haalt alle contacten met een verstuurde factuur in een jaar op,
     bewaart wat er in Moneybird staat, koppelt wat zeker is en zet een
     voorstel bij wat waarschijnlijk is.
   - organizations.moneybird_contact_id is het hoofdcontact (abonnementen en
     retainerwallet). Heeft een bedrijf er nog geen, dan wordt de eerste
     koppeling het hoofdcontact.
   ------------------------------------------------------------------------- */

import { and, desc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm'
import { db } from '@/db'
import { contacts, moneybirdKoppelingen, organizations, wallets } from '@/db/schema'
import { moneybirdClient, verstuurd, type MoneybirdContact, type MoneybirdFactuur } from './client'
import { omzetPerContact, uitgeslotenGrootboeken } from './omzet'
import { contactNaam, kvkNummer, zoekBedrijf, type KoppelBedrijf } from './koppelen'
import { datumInNederland } from './planning'

export class KoppelFout extends Error {}

type Bron = { facturen: MoneybirdFactuur[]; grootboeken: { id: string; name: string }[]; contacten: MoneybirdContact[] }

async function haalOp(jaar: number): Promise<Bron> {
  const client = moneybirdClient(AbortSignal.timeout(60_000))
  const [facturen, grootboeken, contacten] = await Promise.all([
    client.facturenInPeriode(`${jaar}-01-01`, `${jaar}-12-31`),
    client.grootboeken(),
    client.alleContacten(),
  ])
  return { facturen, grootboeken, contacten }
}

/** De bedrijven in het CRM, met wat er nodig is om te koppelen. */
async function koppelBedrijven(): Promise<KoppelBedrijf[]> {
  const orgs = await db
    .select({
      id: organizations.id,
      naam: organizations.name,
      klantnummer: organizations.customerNumber,
      kvk: organizations.kvkNumber,
      website: organizations.website,
      email: organizations.email,
      factuurEmail: organizations.invoiceEmail,
      postcode: organizations.postalCode,
    })
    .from(organizations)
    .where(isNull(organizations.samengevoegdIn))
  const mails = await db
    .select({ org: contacts.organizationId, email: contacts.email })
    .from(contacts)
    .where(and(isNotNull(contacts.organizationId), isNotNull(contacts.email), eq(contacts.active, true)))
  const perOrg = new Map<string, string[]>()
  for (const m of mails) perOrg.set(m.org!, [...(perOrg.get(m.org!) ?? []), m.email!])
  return orgs.map((o) => ({ ...o, contactEmails: perOrg.get(o.id) ?? [] }))
}

export type SyncUitkomst = { contacten: number; automatisch: number; voorstellen: number; open: number }

/**
 * Haalt de contacten met een factuur in `jaar` uit Moneybird en werkt de
 * koppelingen bij. Raakt nooit een koppeling of negeren van het team aan.
 */
export async function syncMoneybirdKoppelingen(jaar: number, bron?: Bron): Promise<SyncUitkomst> {
  const data = bron ?? (await haalOp(jaar))
  const vanJaar = data.facturen.filter((f) => (f.invoice_date ?? '').startsWith(String(jaar)) && verstuurd(f))
  const uit = uitgeslotenGrootboeken(data.grootboeken)
  const omzet = omzetPerContact(vanJaar, uit)
  const laatste = new Map<string, string>()
  for (const f of vanJaar) {
    const d = f.invoice_date!
    if ((laatste.get(f.contact_id) ?? '') < d) laatste.set(f.contact_id, d)
  }
  const perId = new Map(data.contacten.map((c) => [c.id, c]))
  const bestaand = new Map((await db.select().from(moneybirdKoppelingen)).map((k) => [k.moneybirdContactId, k]))

  // Wie dit jaar een factuur kreeg, plus wie al in de tabel staat (om de Moneybird-gegevens bij te werken).
  const ids = new Set([...laatste.keys(), ...bestaand.keys()])
  const nu = new Date()
  for (const id of ids) {
    const c = perId.get(id)
    const k = bestaand.get(id)
    if (!c && !k) continue
    const gegevens = c
      ? {
          factuurnaam: contactNaam(c),
          klantnummer: c.customer_id?.trim() || null,
          kvk: c.chamber_of_commerce?.trim() || null,
          email: c.email?.trim() || null,
          adres: c.address1?.trim() || null,
          postcode: c.zipcode?.trim() || null,
          plaats: c.city?.trim() || null,
        }
      : {}
    const cijfers = laatste.has(id)
      ? { omzetJaar: jaar, omzetCents: Math.max(0, omzet.get(id) ?? 0), laatsteFactuurOp: laatste.get(id)! }
      : {}
    if (k) {
      // Oudere cijfers niet overschrijven met een eerder jaar.
      const magCijfers = !k.omzetJaar || k.omzetJaar <= jaar
      await db.update(moneybirdKoppelingen)
        .set({ ...gegevens, ...(magCijfers ? cijfers : {}), bijgewerktOp: nu })
        .where(eq(moneybirdKoppelingen.moneybirdContactId, id))
    } else {
      await db.insert(moneybirdKoppelingen).values({
        moneybirdContactId: id,
        factuurnaam: 'Zonder naam',
        ...gegevens,
        ...cijfers,
      }).onConflictDoNothing()
    }
  }

  return { contacten: laatste.size, ...(await deelVoorstellenUit()) }
}

/**
 * Voor elk open contact (niet gekoppeld, niet genegeerd): koppel wat zeker
 * is, en zet een voorstel bij wat waarschijnlijk is.
 */
export async function deelVoorstellenUit(): Promise<Omit<SyncUitkomst, 'contacten'>> {
  const bedrijven = await koppelBedrijven()
  const open = await db.select().from(moneybirdKoppelingen)
    .where(and(isNull(moneybirdKoppelingen.organizationId), isNull(moneybirdKoppelingen.genegeerdReden)))
  let automatisch = 0
  let voorstellen = 0
  for (const k of open) {
    const u = zoekBedrijf(k, bedrijven, new Set(k.afgewezen))
    if (u.soort === 'zeker') {
      await koppel(k.moneybirdContactId, u.organizationId, 'automatisch', u.reden)
      automatisch++
    } else {
      if (u.soort === 'voorstel') voorstellen++
      await db.update(moneybirdKoppelingen)
        .set(u.soort === 'voorstel'
          ? { voorstelOrganizationId: u.organizationId, voorstelReden: u.reden }
          : { voorstelOrganizationId: null, voorstelReden: null })
        .where(eq(moneybirdKoppelingen.moneybirdContactId, k.moneybirdContactId))
    }
  }
  return { automatisch, voorstellen, open: open.length - automatisch }
}

async function koppel(contactId: string, organizationId: string, wijze: 'automatisch' | 'handmatig', reden: string | null = null) {
  await db.transaction(async (tx) => {
    const [org] = await tx.select({ id: organizations.id, hoofd: organizations.moneybirdContactId, samengevoegdIn: organizations.samengevoegdIn })
      .from(organizations).where(eq(organizations.id, organizationId)).for('update')
    if (!org) throw new KoppelFout('Dat bedrijf bestaat niet meer. Herlaad de pagina.')
    if (org.samengevoegdIn) throw new KoppelFout('Dat bedrijf is opgegaan in een ander bedrijf. Kies dat bedrijf.')
    await tx.update(moneybirdKoppelingen)
      .set({ organizationId, wijze, gekoppeldOp: new Date(), genegeerdReden: null, voorstelOrganizationId: null, voorstelReden: wijze === 'automatisch' ? reden : null })
      .where(eq(moneybirdKoppelingen.moneybirdContactId, contactId))
    // Het eerste contact wordt het hoofdcontact, als geen ander bedrijf het al als hoofdcontact heeft.
    if (!org.hoofd) {
      const [elders] = await tx.select({ id: organizations.id }).from(organizations).where(eq(organizations.moneybirdContactId, contactId))
      if (!elders) await tx.update(organizations).set({ moneybirdContactId: contactId }).where(eq(organizations.id, organizationId))
    }
  })
}

async function open(contactId: string) {
  const [k] = await db.select().from(moneybirdKoppelingen).where(eq(moneybirdKoppelingen.moneybirdContactId, contactId))
  if (!k) throw new KoppelFout('Dit Moneybird-contact staat niet in de lijst. Haal eerst op uit Moneybird.')
  return k
}

/* ------------------------------ Handelingen ------------------------------ */

export async function koppelAan(contactId: string, organizationId: string): Promise<void> {
  await open(contactId)
  await koppel(contactId, organizationId, 'handmatig')
}

export async function wijsVoorstelAf(contactId: string): Promise<void> {
  const k = await open(contactId)
  if (!k.voorstelOrganizationId) return
  await db.update(moneybirdKoppelingen)
    .set({ afgewezen: [...new Set([...k.afgewezen, k.voorstelOrganizationId])], voorstelOrganizationId: null, voorstelReden: null })
    .where(eq(moneybirdKoppelingen.moneybirdContactId, contactId))
  // Misschien is er een ander voorstel.
  await deelVoorstellenUit()
}

export async function negeer(contactId: string, reden: string): Promise<void> {
  if (reden.trim().length < 2) throw new KoppelFout('Schrijf erbij waarom dit contact niet in het CRM hoort.')
  const k = await open(contactId)
  if (k.organizationId) throw new KoppelFout('Dit contact is gekoppeld. Ontkoppel het eerst.')
  await db.update(moneybirdKoppelingen)
    .set({ genegeerdReden: reden.trim(), voorstelOrganizationId: null, voorstelReden: null })
    .where(eq(moneybirdKoppelingen.moneybirdContactId, contactId))
}

export async function nietMeerNegeren(contactId: string): Promise<void> {
  await open(contactId)
  await db.update(moneybirdKoppelingen).set({ genegeerdReden: null }).where(eq(moneybirdKoppelingen.moneybirdContactId, contactId))
  await deelVoorstellenUit()
}

/**
 * Ontkoppelen. Was dit het hoofdcontact van het bedrijf, dan wordt een ander
 * gekoppeld contact het hoofdcontact, of geen.
 */
export async function ontkoppel(contactId: string): Promise<void> {
  const k = await open(contactId)
  if (!k.organizationId) return
  const orgId = k.organizationId
  await db.transaction(async (tx) => {
    await tx.update(moneybirdKoppelingen)
      .set({ organizationId: null, wijze: null, gekoppeldOp: null, afgewezen: [...new Set([...k.afgewezen, orgId])] })
      .where(eq(moneybirdKoppelingen.moneybirdContactId, contactId))
    const [org] = await tx.select({ hoofd: organizations.moneybirdContactId }).from(organizations).where(eq(organizations.id, orgId)).for('update')
    if (org?.hoofd === contactId) {
      const [ander] = await tx.select({ id: moneybirdKoppelingen.moneybirdContactId }).from(moneybirdKoppelingen)
        .where(eq(moneybirdKoppelingen.organizationId, orgId)).orderBy(desc(moneybirdKoppelingen.omzetCents)).limit(1)
      await tx.update(organizations).set({ moneybirdContactId: ander?.id ?? null }).where(eq(organizations.id, orgId))
    }
  })
}

/**
 * Een nieuw bedrijf in het CRM uit een Moneybird-contact. De naam kiest het
 * team (de naam waaronder we het kennen); KvK, adres en e-mail komen uit
 * Moneybird. Het klantnummer alleen als geen ander bedrijf het heeft.
 */
export async function maakBedrijf(contactId: string, naam: string, uniekeSlug: (naam: string) => Promise<string>): Promise<string> {
  const k = await open(contactId)
  if (k.organizationId) throw new KoppelFout('Dit contact is al gekoppeld.')
  const schoon = naam.trim()
  if (schoon.length < 2) throw new KoppelFout('Vul de naam van het bedrijf in.')
  const nummerVrij = k.klantnummer
    ? (await db.select({ id: organizations.id }).from(organizations).where(eq(organizations.customerNumber, k.klantnummer))).length === 0
    : false
  const [org] = await db.insert(organizations).values({
    slug: await uniekeSlug(schoon),
    name: schoon,
    status: 'client',
    customerNumber: nummerVrij ? k.klantnummer : null,
    kvkNumber: kvkNummer(k.kvk),
    email: k.email,
    addressLine: k.adres,
    postalCode: k.postcode,
    city: k.plaats,
  }).returning({ id: organizations.id, slug: organizations.slug })
  if (!org) throw new KoppelFout('Het bedrijf kon niet worden aangemaakt.')
  await db.insert(wallets).values({ organizationId: org.id, name: 'Marketing abonnement' })
  await koppel(contactId, org.id, 'handmatig')
  return org.slug
}

/* --------------------------------- Lezen --------------------------------- */

export type KoppelRij = typeof moneybirdKoppelingen.$inferSelect & {
  bedrijf: { id: string; naam: string; slug: string } | null
  voorstel: { id: string; naam: string; slug: string } | null
}

export async function koppelOverzicht(): Promise<{ open: KoppelRij[]; gekoppeld: KoppelRij[]; genegeerd: KoppelRij[] }> {
  const rijen = await db.select().from(moneybirdKoppelingen).orderBy(desc(moneybirdKoppelingen.omzetCents), moneybirdKoppelingen.factuurnaam)
  const ids = [...new Set(rijen.flatMap((r) => [r.organizationId, r.voorstelOrganizationId]).filter((x): x is string => !!x))]
  const orgs = ids.length
    ? await db.select({ id: organizations.id, naam: organizations.name, slug: organizations.slug }).from(organizations).where(inArray(organizations.id, ids))
    : []
  const perId = new Map(orgs.map((o) => [o.id, o]))
  const metNamen = rijen.map((r) => ({
    ...r,
    bedrijf: r.organizationId ? perId.get(r.organizationId) ?? null : null,
    voorstel: r.voorstelOrganizationId ? perId.get(r.voorstelOrganizationId) ?? null : null,
  }))
  return {
    // Eerst de voorstellen (snel af te handelen), dan de rest; binnen elk op omzet.
    open: metNamen.filter((r) => !r.organizationId && !r.genegeerdReden)
      .sort((a, b) => Number(!!b.voorstel) - Number(!!a.voorstel)),
    gekoppeld: metNamen.filter((r) => r.organizationId),
    genegeerd: metNamen.filter((r) => r.genegeerdReden),
  }
}

/** Hoeveel contacten met een factuur nog op het team wachten. */
export async function aantalOpen(): Promise<number> {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(moneybirdKoppelingen)
    .where(and(isNull(moneybirdKoppelingen.organizationId), isNull(moneybirdKoppelingen.genegeerdReden), isNotNull(moneybirdKoppelingen.laatsteFactuurOp)))
  return r?.n ?? 0
}

/** De Moneybird-contacten van één bedrijf, voor de klantpagina. */
export async function contactenVan(organizationId: string) {
  return db.select().from(moneybirdKoppelingen)
    .where(eq(moneybirdKoppelingen.organizationId, organizationId))
    .orderBy(desc(moneybirdKoppelingen.omzetCents))
}

/** Voor de nachtrun: het huidige jaar, en in januari ook het vorige. */
export async function nachtsyncKoppelingen(nu: Date = new Date()): Promise<string> {
  const vandaag = datumInNederland(nu)
  const jaar = Number(vandaag.slice(0, 4))
  const r = await syncMoneybirdKoppelingen(jaar)
  return `${r.contacten} contacten met een factuur in ${jaar}; ${r.automatisch} automatisch gekoppeld, ${r.voorstellen} voorstellen, ${r.open} open`
}
