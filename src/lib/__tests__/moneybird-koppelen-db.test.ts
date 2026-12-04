/**
 * De Moneybird-sync tegen een echte database, met een nagemaakte Moneybird.
 * Zonder DATABASE_URL slaat dit zichzelf over.
 */
import { test, after } from 'node:test'
import assert from 'node:assert/strict'

const zonderDb = !process.env.DATABASE_URL
const t = String(Date.now()).slice(-9)
const orgIds: string[] = []
const contactIds: string[] = []

async function modules() {
  const [{ db, client }, schema, kd, kn, drizzle] = await Promise.all([
    import('../../db'),
    import('../../db/schema'),
    import('../moneybird/koppelen-db'),
    import('../klantniveau-db'),
    import('drizzle-orm'),
  ])
  return { db, client, schema, kd, kn, inArray: drizzle.inArray, eq: drizzle.eq, and: drizzle.and }
}

after(async () => {
  if (zonderDb) return
  const { db, client, schema, inArray } = await modules()
  if (contactIds.length) await db.delete(schema.moneybirdKoppelingen).where(inArray(schema.moneybirdKoppelingen.moneybirdContactId, contactIds))
  if (orgIds.length) await db.delete(schema.organizations).where(inArray(schema.organizations.id, orgIds))
  await client.end()
})

const factuur = (id: string, contact: string, datum: string, bedrag: string) => ({
  id, contact_id: contact, invoice_id: id, state: 'paid', sent_at: `${datum}T10:00:00Z`, paid_at: null,
  invoice_date: datum, total_price_excl_tax: bedrag, total_price_incl_tax: bedrag, currency: 'EUR',
})

test('sync: zeker koppelt, voorstel wacht, nieuw bedrijf, negeren, omzet over alle contacten', { skip: zonderDb && 'geen DATABASE_URL' }, async () => {
  const { db, schema, kd, kn, eq, and } = await modules()
  const [henry] = await db.insert(schema.organizations).values({ slug: `henry-${t}`, name: 'Pub Henry', customerNumber: `k${t}` }).returning()
  const [bergske] = await db.insert(schema.organizations).values({ slug: `bergske-${t}`, name: 'Het Bergske', website: `bergske${t}.nl` }).returning()
  orgIds.push(henry!.id, bergske!.id)

  const c = (n: number) => `9${t}${n}`
  contactIds.push(c(1), c(2), c(3), c(4), c(5))
  const bron = {
    grootboeken: [{ id: '1', name: 'Adspend' }],
    facturen: [
      factuur(`8${t}1`, c(1), '2033-03-01', '1000.0'),
      factuur(`8${t}2`, c(2), '2033-04-01', '500.0'),
      factuur(`8${t}3`, c(3), '2033-05-01', '250.0'),
      factuur(`8${t}4`, c(4), '2033-06-01', '90.0'),
      factuur(`8${t}5`, c(5), '2033-07-01', '300.0'),
    ],
    contacten: [
      { id: c(1), company_name: 'Horeca Exploitatie', customer_id: `k${t}` },
      { id: c(2), company_name: 'Bergske Event', email: `info@bergske${t}.nl` },
      { id: c(3), company_name: `Movere ${t}` },
      { id: c(4), firstname: 'Jan', lastname: 'Particulier' },
      { id: c(5), company_name: 'Pub Henry tweede BV', customer_id: `x${t}` },
    ],
  }
  await kd.syncMoneybirdKoppelingen(2033, bron)
  const rij = async (id: string) => (await db.select().from(schema.moneybirdKoppelingen).where(eq(schema.moneybirdKoppelingen.moneybirdContactId, id)))[0]!

  // Klantnummer: zelf gekoppeld, en het hoofdcontact van Pub Henry.
  assert.equal((await rij(c(1))).organizationId, henry!.id)
  assert.equal((await rij(c(1))).wijze, 'automatisch')
  const [h] = await db.select().from(schema.organizations).where(eq(schema.organizations.id, henry!.id))
  assert.equal(h!.moneybirdContactId, c(1))
  // Domein: alleen een voorstel.
  assert.equal((await rij(c(2))).organizationId, null)
  assert.equal((await rij(c(2))).voorstelOrganizationId, bergske!.id)
  assert.equal((await rij(c(2))).omzetCents, 50_000)

  // Het team bevestigt, maakt Movere aan, negeert de particulier en hangt een tweede BV aan Pub Henry.
  await kd.koppelAan(c(2), bergske!.id)
  const slug = await kd.maakBedrijf(c(3), `Movere Fysio ${t}`, async (n) => n.toLowerCase().replace(/\W+/g, '-'))
  const [movere] = await db.select().from(schema.organizations).where(eq(schema.organizations.slug, slug))
  orgIds.push(movere!.id)
  assert.equal(movere!.moneybirdContactId, c(3))
  await assert.rejects(kd.negeer(c(4), ''), /waarom/)
  await kd.negeer(c(4), 'particulier')
  await kd.koppelAan(c(5), henry!.id)

  const { open, genegeerd } = await kd.koppelOverzicht()
  assert.ok(!open.some((r) => contactIds.includes(r.moneybirdContactId)))
  assert.ok(genegeerd.some((r) => r.moneybirdContactId === c(4)))

  // De omzet van Pub Henry telt beide contacten: € 1.000 + € 300.
  await kn.werkOmzetBij(2033, bron)
  const [omzet] = await db.select().from(schema.klantOmzet).where(and(eq(schema.klantOmzet.organizationId, henry!.id), eq(schema.klantOmzet.jaar, 2033)))
  assert.equal(omzet!.omzetCents, 130_000)

  // Ontkoppel het hoofdcontact: het andere contact wordt hoofdcontact, en het voorstel komt niet terug.
  await kd.ontkoppel(c(1))
  const [h2] = await db.select().from(schema.organizations).where(eq(schema.organizations.id, henry!.id))
  assert.equal(h2!.moneybirdContactId, c(5))
  await kd.deelVoorstellenUit()
  assert.equal((await rij(c(1))).organizationId, null)
})

test('gegevens uit Moneybird: boekhouding leidend, de rest alleen als het leeg is, klant sinds de eerste factuur', { skip: zonderDb && 'geen DATABASE_URL' }, async () => {
  const { db, schema, kd, eq } = await modules()
  const id = `7${t}1`
  contactIds.push(id)
  const [org] = await db.insert(schema.organizations).values({
    slug: `agz-${t}`, name: 'AGZ', moneybirdContactId: id, phone: '043 000 00 00', kvkNumber: '11111111', invoiceEmail: 'oud@agz.nl',
  }).returning()
  orgIds.push(org!.id)
  await db.insert(schema.moneybirdKoppelingen).values({ moneybirdContactId: id, organizationId: org!.id, factuurnaam: 'AGZ', eersteFactuurOp: '2019-03-14' })
  await db.insert(schema.moneybirdKoppelingen).values({ moneybirdContactId: `7${t}2`, organizationId: org!.id, factuurnaam: 'AGZ oud', eersteFactuurOp: '2018-06-01' })
  contactIds.push(`7${t}2`)

  await kd.neemGegevensOver(org!.id, {
    id, company_name: 'AGZ', customer_id: `n${t}`, chamber_of_commerce: '3008 5488', tax_number: 'NL001234567B01',
    address1: 'Stationsstraat 1', zipcode: '6221 BN', city: 'Maastricht', phone: '06 12345678',
    email: 'info@agz.nl', send_invoices_to_email: 'crediteuren@agz.nl', delivery_method: 'Email',
  })
  const [o] = await db.select().from(schema.organizations).where(eq(schema.organizations.id, org!.id))
  assert.equal(o!.kvkNumber, '30085488', 'boekhouding: Moneybird leidend')
  assert.equal(o!.invoiceEmail, 'crediteuren@agz.nl')
  assert.equal(o!.invoiceAddressLine, 'Stationsstraat 1')
  assert.equal(o!.vatNumber, 'NL001234567B01')
  assert.equal(o!.verzendmethode, 'email')
  assert.equal(o!.addressLine, 'Stationsstraat 1', 'bezoekadres was leeg')
  assert.equal(o!.phone, '043 000 00 00', 'telefoon stond er al')
  assert.equal(o!.email, 'info@agz.nl')
  assert.equal(o!.customerNumber, `n${t}`)
  assert.equal(o!.clientSince!.toISOString().slice(0, 10), '2018-06-01', 'eerste factuur over alle contacten')
})

