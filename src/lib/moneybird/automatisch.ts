/* -------------------------------------------------------------------------
   Moneybird en het CRM vanzelf gelijk houden.

   - Moneybird naar het portaal: Moneybird meldt elk nieuw of gewijzigd
     contact aan /api/moneybird/webhook. Zie verwerkMoneybirdContact.
   - Het portaal naar Moneybird: wordt een bedrijf klant en hangt het nog
     aan geen Moneybird-contact, dan zoekt het portaal het in Moneybird. Lijkt
     er een op, dan maakt het niets aan en komt er een voorstel op het
     koppelscherm (dubbele contacten in de boekhouding zijn erger dan een
     klik). Anders maakt het het contact aan, en neemt het klantnummer over
     dat Moneybird kiest.
   ------------------------------------------------------------------------- */

import { createHmac, timingSafeEqual } from 'node:crypto'
import { and, eq, isNull } from 'drizzle-orm'
import { db } from '@/db'
import { moneybirdKoppelingen, organizations } from '@/db/schema'
import { moneybirdClient, type MoneybirdContact, type MoneybirdWebhook } from './client'
import { kvkNummer, zoekBedrijf } from './koppelen'
import { bewaarContact, koppel, koppelBedrijven, naKoppelen } from './koppelen-db'

export const WEBHOOK_EVENTS = ['contact_created', 'contact_changed']

/** Ingesteld, en niet in een preview van Netlify: die mag de echte boekhouding niet aanraken. */
export function moneybirdSchrijftMee(): boolean {
  if (!process.env.MONEYBIRD_API_TOKEN || !process.env.MONEYBIRD_ADMINISTRATION_ID) return false
  const context = process.env.CONTEXT
  return !context || context === 'production'
}

/* -------------------------------- Webhook -------------------------------- */

/**
 * De sleutel in de webhook-url. Afgeleid van AUTH_SECRET, dus niets extra's
 * om te bewaren; wie de sleutel niet kent, wordt geweigerd. En ook met de
 * sleutel kan niemand iets in het CRM zetten: het portaal haalt het contact
 * altijd zelf opnieuw op bij Moneybird.
 */
export function webhookSleutel(): string {
  const geheim = process.env.AUTH_SECRET
  if (!geheim) throw new Error('AUTH_SECRET ontbreekt.')
  return createHmac('sha256', geheim).update('moneybird-webhook').digest('hex').slice(0, 40)
}

export function sleutelKlopt(sleutel: string | null): boolean {
  if (!sleutel) return false
  const goed = Buffer.from(webhookSleutel())
  const gegeven = Buffer.from(sleutel)
  return goed.length === gegeven.length && timingSafeEqual(goed, gegeven)
}

export function webhookUrl(): string {
  const basis = (process.env.APP_URL ?? '').replace(/\/+$/, '')
  if (!basis.startsWith('https://')) throw new Error('APP_URL moet een https-adres zijn; Moneybird belt alleen https.')
  return `${basis}/api/moneybird/webhook?sleutel=${webhookSleutel()}`
}

/** Alleen het deel voor het vraagteken: de sleutel hoort niet op een scherm. */
export function zonderSleutel(url: string): string {
  return url.split('?')[0] ?? url
}

/** De webhook van dit portaal in Moneybird, als die er is. */
export async function onzeWebhook(): Promise<MoneybirdWebhook | null> {
  const url = webhookUrl()
  const alle = await moneybirdClient().webhooks()
  return alle.find((w) => w.url === url) ?? null
}

/** De webhook aanmaken. Bestaat hij al, dan gebeurt er niets. */
export async function registreerWebhook(): Promise<MoneybirdWebhook> {
  const bestaand = await onzeWebhook()
  if (bestaand) return bestaand
  return moneybirdClient(AbortSignal.timeout(20_000)).maakWebhook(webhookUrl(), WEBHOOK_EVENTS)
}

/** Wat Moneybird stuurt, voor zover het portaal het gebruikt. De rest wordt niet gelezen. */
export function leesMelding(body: unknown): { administratie: string; contactId: string } | null {
  if (!body || typeof body !== 'object') return null
  const b = body as Record<string, unknown>
  const administratie = String(b.administration_id ?? '')
  const contactId = String(b.entity_id ?? '')
  const soort = String(b.entity_type ?? '')
  if (soort !== 'Contact' || !/^\d+$/.test(contactId) || !/^\d+$/.test(administratie)) return null
  return { administratie, contactId }
}

/* ------------------------ Van het portaal naar Moneybird ------------------------ */

export type NaarMoneybird =
  | { soort: 'niet-nodig' }
  | { soort: 'uit' }
  | { soort: 'gekoppeld'; reden: string }
  | { soort: 'voorstel'; aantal: number }
  | { soort: 'aangemaakt'; klantnummer: string | null }

/** De bedrijfsnaam zonder rechtsvorm: zo vindt Moneybird's zoekfunctie meer. */
function zoekNaam(naam: string) {
  return naam.trim().replace(/\s+(?:b\.?v\.?|n\.?v\.?|v\.?o\.?f\.?)$/i, '')
}

/** Een veld voor Moneybird: lege velden laten we weg. */
function velden(waarden: Record<string, string | null | undefined>): Record<string, string> {
  return Object.fromEntries(Object.entries(waarden).flatMap(([k, v]) => (v && v.trim() ? [[k, v.trim()]] : [])))
}

/**
 * Zorg dat een klant in Moneybird staat. Veilig om vaker aan te roepen: hangt
 * het bedrijf al aan een contact, of is het geen klant, dan gebeurt er niets.
 */
export async function zorgVoorMoneybirdContact(organizationId: string): Promise<NaarMoneybird> {
  const [org] = await db.select().from(organizations).where(eq(organizations.id, organizationId))
  if (!org || org.status !== 'client' || org.samengevoegdIn || org.moneybirdContactId) return { soort: 'niet-nodig' }
  const [al] = await db.select({ id: moneybirdKoppelingen.moneybirdContactId }).from(moneybirdKoppelingen)
    .where(eq(moneybirdKoppelingen.organizationId, organizationId)).limit(1)
  if (al) return { soort: 'niet-nodig' }
  if (!moneybirdSchrijftMee()) return { soort: 'uit' }

  const client = moneybirdClient(AbortSignal.timeout(15_000))

  // 1. Staat het al in Moneybird? Zoeken op KvK-nummer en naam, en dan dezelfde regels als het koppelscherm.
  const kvk = kvkNummer(org.kvkNumber)
  const termen = [...new Set([kvk, zoekNaam(org.name)].filter((t): t is string => !!t && t.length >= 2))]
  const gevonden = new Map<string, MoneybirdContact>()
  for (const lijst of await Promise.all(termen.map((t) => client.zoekContacten(t)))) {
    for (const c of lijst) if (!c.archived) gevonden.set(c.id, c)
  }
  const bedrijf = (await koppelBedrijven()).filter((b) => b.id === organizationId)
  let zeker: { contact: MoneybirdContact; reden: string } | null = null
  let voorstellen = 0
  for (const c of gevonden.values()) {
    const k = await bewaarContact(c)
    if (k.organizationId || k.genegeerdReden) continue // al van een ander bedrijf, of bewust genegeerd
    const u = zoekBedrijf(k, bedrijf, new Set(k.afgewezen))
    if (u.soort === 'zeker' && !zeker) zeker = { contact: c, reden: u.reden }
    else if (u.soort !== 'geen' && !k.voorstelOrganizationId) {
      await db.update(moneybirdKoppelingen)
        .set({ voorstelOrganizationId: organizationId, voorstelReden: u.reden })
        .where(and(eq(moneybirdKoppelingen.moneybirdContactId, c.id), isNull(moneybirdKoppelingen.organizationId)))
      voorstellen++
    } else if (u.soort !== 'geen') {
      voorstellen++
    }
  }
  if (zeker) {
    await koppel(zeker.contact.id, organizationId, 'automatisch', zeker.reden)
    await naKoppelen(zeker.contact.id, organizationId, zeker.contact)
    return { soort: 'gekoppeld', reden: zeker.reden }
  }
  if (voorstellen > 0) return { soort: 'voorstel', aantal: voorstellen }

  // 2. Niet gevonden: aanmaken. Het factuuradres als dat er is, anders het bezoekadres.
  const factuuradres = !!(org.invoiceAddressLine || org.invoicePostalCode)
  const c = await client.maakContact(velden({
    company_name: org.name,
    address1: factuuradres ? org.invoiceAddressLine : org.addressLine,
    zipcode: factuuradres ? org.invoicePostalCode : org.postalCode,
    city: factuuradres ? org.invoiceCity : org.city,
    country: 'NL',
    chamber_of_commerce: kvk,
    tax_number: org.vatNumber,
    email: org.email,
    phone: org.phone,
    send_invoices_to_email: org.invoiceEmail,
    send_invoices_to_attention: org.invoiceAttn,
  }))
  await bewaarContact(c)
  await koppel(c.id, organizationId, 'automatisch', 'Aangemaakt vanuit het portaal')
  await naKoppelen(c.id, organizationId, c)
  return { soort: 'aangemaakt', klantnummer: c.customer_id ?? null }
}

/**
 * Voor na een handeling van het team: Moneybird mag die nooit laten mislukken.
 * Gaat het mis, dan staat het bedrijf gewoon nog zonder koppeling, en ziet het
 * team dat op de bedrijfspagina.
 */
export async function probeerNaarMoneybird(organizationId: string): Promise<NaarMoneybird | null> {
  try {
    return await zorgVoorMoneybirdContact(organizationId)
  } catch (error) {
    console.error('[moneybird] klant naar Moneybird mislukt', error instanceof Error ? `${error.name} ${error.message}` : '')
    return null
  }
}
