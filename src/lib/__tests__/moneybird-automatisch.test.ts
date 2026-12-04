/**
 * Moneybird en het CRM vanzelf gelijk: de webhook, en een klant vanuit het
 * portaal in Moneybird zetten. Moneybird is nagemaakt; de database is echt
 * (zonder DATABASE_URL slaan die tests zichzelf over).
 */
import { test, after, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { leesMelding, moneybirdSchrijftMee, sleutelKlopt, webhookSleutel, webhookUrl, zonderSleutel } from '../moneybird/automatisch'

const zonderDb = !process.env.DATABASE_URL
const t = String(Date.now()).slice(-9)
const orgIds: string[] = []
const contactIds: string[] = []

async function modules() {
  const [{ db, client }, schema, kd, auto, drizzle] = await Promise.all([
    import('../../db'),
    import('../../db/schema'),
    import('../moneybird/koppelen-db'),
    import('../moneybird/automatisch'),
    import('drizzle-orm'),
  ])
  return { db, client, schema, kd, auto, inArray: drizzle.inArray, eq: drizzle.eq }
}

after(async () => {
  if (zonderDb) return
  const { db, client, schema, inArray } = await modules()
  if (contactIds.length) await db.delete(schema.moneybirdKoppelingen).where(inArray(schema.moneybirdKoppelingen.moneybirdContactId, contactIds))
  if (orgIds.length) await db.delete(schema.organizations).where(inArray(schema.organizations.id, orgIds))
  await client.end()
})

function omgeving(t: TestContext, waarden: Record<string, string | undefined>) {
  const oud = Object.fromEntries(Object.keys(waarden).map((k) => [k, process.env[k]]))
  for (const [k, v] of Object.entries(waarden)) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
  t.after(() => {
    for (const [k, v] of Object.entries(oud)) {
      if (v === undefined) delete process.env[k]
      else process.env[k] = v
    }
  })
}

const moneybird = { MONEYBIRD_API_TOKEN: 'test', MONEYBIRD_ADMINISTRATION_ID: '123', CONTEXT: undefined }

/** Een nagemaakte Moneybird: contacten op id, zoeken, en aanmaken. */
function nepMoneybird(t: TestContext, contacten: Record<string, unknown>[], aangemaakt: object[] = []) {
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const u = new URL(url)
    const pad = u.pathname.replace('/api/v2/123/', '')
    if (pad === 'contacts.json' && init.method === 'POST') {
      const body = JSON.parse(String(init.body)).contact
      aangemaakt.push(body)
      const nieuw = { id: `7${t_}${aangemaakt.length}`, customer_id: `n${t_}`, ...body }
      contacten.push(nieuw)
      return Response.json(nieuw)
    }
    if (pad === 'contacts.json') {
      const q = (u.searchParams.get('query') ?? '').toLowerCase()
      return Response.json(contacten.filter((c) => JSON.stringify(c).toLowerCase().includes(q)))
    }
    const contact = /^contacts\/(\d+)\.json$/.exec(pad)
    if (contact) {
      const c = contacten.find((x) => x.id === contact[1])
      return c ? Response.json(c) : new Response('niet gevonden', { status: 404 })
    }
    if (pad === 'sales_invoices.json') return Response.json([])
    throw new Error(`onverwacht verzoek: ${init.method} ${pad}`)
  })
}
const t_ = t

test('de webhook-sleutel volgt AUTH_SECRET en staat niet op het scherm', (tc) => {
  omgeving(tc, { AUTH_SECRET: 'a'.repeat(40), APP_URL: 'https://portaal.test/' })
  const sleutel = webhookSleutel()
  assert.equal(sleutel.length, 40)
  assert.equal(sleutelKlopt(sleutel), true)
  assert.equal(sleutelKlopt(sleutel.slice(0, -1) + 'x'), false)
  assert.equal(sleutelKlopt(null), false)
  assert.equal(webhookUrl(), `https://portaal.test/api/moneybird/webhook?sleutel=${sleutel}`)
  assert.equal(zonderSleutel(webhookUrl()), 'https://portaal.test/api/moneybird/webhook')

  omgeving(tc, { APP_URL: 'http://localhost:3000' })
  assert.throws(() => webhookUrl(), /https/)
})

test('een melding: alleen contacten, met een id', () => {
  assert.deepEqual(leesMelding({ administration_id: '123', entity_type: 'Contact', entity_id: '456', entity: { company_name: 'genegeerd' } }), { administratie: '123', contactId: '456' })
  assert.equal(leesMelding({ administration_id: '123', entity_type: 'SalesInvoice', entity_id: '456' }), null)
  assert.equal(leesMelding({ administration_id: '123', entity_type: 'Contact', entity_id: '../1' }), null)
  assert.equal(leesMelding(null), null)
})

test('een preview van Netlify schrijft niet in Moneybird', (tc) => {
  omgeving(tc, { ...moneybird, CONTEXT: 'deploy-preview' })
  assert.equal(moneybirdSchrijftMee(), false)
  omgeving(tc, { CONTEXT: 'production' })
  assert.equal(moneybirdSchrijftMee(), true)
  omgeving(tc, { MONEYBIRD_API_TOKEN: undefined })
  assert.equal(moneybirdSchrijftMee(), false)
})

test('webhook: zeker koppelt en neemt over, anders wacht het op het koppelscherm', { skip: zonderDb && 'geen DATABASE_URL' }, async (tc) => {
  omgeving(tc, moneybird)
  const { db, schema, kd, eq } = await modules()
  const [org] = await db.insert(schema.organizations).values({ slug: `wh-${t}`, name: 'Hotel Webhook', kvkNumber: `3${t.slice(-7)}` }).returning()
  orgIds.push(org!.id)
  const c = (n: number) => `6${t}${n}`
  contactIds.push(c(1), c(2))
  nepMoneybird(tc, [
    { id: c(1), company_name: 'Webhook Exploitatie BV', chamber_of_commerce: `3${t.slice(-7)}`, customer_id: `w${t}`, send_invoices_to_email: 'boekhouding@webhook.test' },
    { id: c(2), company_name: `Iets heel anders ${t}` },
  ])

  assert.equal(await kd.verwerkMoneybirdContact(c(1)), 'gekoppeld')
  const [na] = await db.select().from(schema.organizations).where(eq(schema.organizations.id, org!.id))
  assert.equal(na!.moneybirdContactId, c(1))
  assert.equal(na!.customerNumber, `w${t}`)
  assert.equal(na!.invoiceEmail, 'boekhouding@webhook.test')

  assert.equal(await kd.verwerkMoneybirdContact(c(2)), 'wacht')
  const [k] = await db.select().from(schema.moneybirdKoppelingen).where(eq(schema.moneybirdKoppelingen.moneybirdContactId, c(2)))
  assert.equal(k!.organizationId, null)
  assert.ok((await kd.aantalOpen()) >= 1, 'een nieuw contact zonder factuur telt mee als open')

  // Nogmaals gemeld (gewijzigd): al gekoppeld, dus bijwerken.
  assert.equal(await kd.verwerkMoneybirdContact(c(1)), 'bijgewerkt')
  assert.equal(await kd.verwerkMoneybirdContact(`5${t}99`), 'onbekend')
})

test('portaal naar Moneybird: aanmaken als het er niet staat, voorstel als het erop lijkt', { skip: zonderDb && 'geen DATABASE_URL' }, async (tc) => {
  omgeving(tc, moneybird)
  const { db, schema, auto, kd, eq } = await modules()
  const [nieuw] = await db.insert(schema.organizations).values({
    slug: `nieuw-${t}`, name: `Bakkerij Nieuw${t} BV`, status: 'client', city: 'Hulsberg', invoiceEmail: 'factuur@nieuw.test',
  }).returning()
  const [lijkt] = await db.insert(schema.organizations).values({ slug: `lijkt-${t}`, name: `Camping Lijkt${t}`, status: 'client' }).returning()
  const [prospect] = await db.insert(schema.organizations).values({ slug: `prosp-${t}`, name: `Prospect ${t}`, status: 'prospect' }).returning()
  orgIds.push(nieuw!.id, lijkt!.id, prospect!.id)
  const bestaand = `6${t}7`
  contactIds.push(bestaand, `7${t}1`)
  const aangemaakt: object[] = []
  nepMoneybird(tc, [{ id: bestaand, company_name: `Camping Lijkt${t} Exploitatie` }], aangemaakt)

  assert.deepEqual(await auto.zorgVoorMoneybirdContact(prospect!.id), { soort: 'niet-nodig' })

  const r1 = await auto.zorgVoorMoneybirdContact(nieuw!.id)
  assert.equal(r1.soort, 'aangemaakt')
  assert.equal(aangemaakt.length, 1)
  assert.deepEqual(aangemaakt[0], { company_name: `Bakkerij Nieuw${t} BV`, city: 'Hulsberg', country: 'NL', send_invoices_to_email: 'factuur@nieuw.test' })
  const [na] = await db.select().from(schema.organizations).where(eq(schema.organizations.id, nieuw!.id))
  assert.equal(na!.moneybirdContactId, `7${t}1`)
  assert.equal(na!.customerNumber, `n${t}`, 'het klantnummer komt uit Moneybird')
  assert.deepEqual(await auto.zorgVoorMoneybirdContact(nieuw!.id), { soort: 'niet-nodig' }, 'een tweede keer doet niets')

  const r2 = await auto.zorgVoorMoneybirdContact(lijkt!.id)
  assert.deepEqual(r2, { soort: 'voorstel', aantal: 1 })
  assert.equal(aangemaakt.length, 1, 'niets aangemaakt: het staat er al')
  const [k] = await db.select().from(schema.moneybirdKoppelingen).where(eq(schema.moneybirdKoppelingen.moneybirdContactId, bestaand))
  assert.equal(k!.voorstelOrganizationId, lijkt!.id)

  // Een preview maakt niets aan.
  omgeving(tc, { CONTEXT: 'deploy-preview' })
  const [nog] = await db.insert(schema.organizations).values({ slug: `prev-${t}`, name: `Preview ${t}`, status: 'client' }).returning()
  orgIds.push(nog!.id)
  assert.deepEqual(await auto.zorgVoorMoneybirdContact(nog!.id), { soort: 'uit' })
  void kd
})

test('klantnummers: verschil met Moneybird zien en overnemen', { skip: zonderDb && 'geen DATABASE_URL' }, async () => {
  const { db, schema, kd, eq } = await modules()
  const contact = `6${t}8`
  contactIds.push(contact)
  await db.insert(schema.moneybirdKoppelingen).values({ moneybirdContactId: contact, factuurnaam: 'Verschil BV', klantnummer: `m${t}` })
  const [org] = await db.insert(schema.organizations).values({ slug: `versch-${t}`, name: 'Verschil', customerNumber: `p${t}`, moneybirdContactId: contact }).returning()
  orgIds.push(org!.id)
  await db.update(schema.moneybirdKoppelingen).set({ organizationId: org!.id, wijze: 'handmatig', gekoppeldOp: new Date() }).where(eq(schema.moneybirdKoppelingen.moneybirdContactId, contact))

  const v = (await kd.klantnummerVerschillen()).find((x) => x.id === org!.id)
  assert.deepEqual(v && { portaal: v.portaal, moneybird: v.moneybird }, { portaal: `p${t}`, moneybird: `m${t}` })
  await kd.neemKlantnummerOver(org!.id)
  const [na] = await db.select().from(schema.organizations).where(eq(schema.organizations.id, org!.id))
  assert.equal(na!.customerNumber, `m${t}`)
  assert.equal((await kd.klantnummerVerschillen()).some((x) => x.id === org!.id), false)
  await assert.rejects(kd.neemKlantnummerOver(org!.id), /al gelijk/)
})

test('na koppelen telt de omzet meteen, zonder advertentiebudget; na ontkoppelen weer nul', { skip: zonderDb && 'geen DATABASE_URL' }, async (tc) => {
  omgeving(tc, moneybird)
  const { db, schema, eq } = await modules()
  const kn = await import('../klantniveau-db')
  const contact = `6${t}9`
  contactIds.push(contact)
  const [org] = await db.insert(schema.organizations).values({ slug: `omzet-${t}`, name: 'Omzet Meteen', moneybirdContactId: contact }).returning()
  orgIds.push(org!.id)
  await db.insert(schema.moneybirdKoppelingen).values({ moneybirdContactId: contact, factuurnaam: 'Omzet Meteen BV', organizationId: org!.id, wijze: 'handmatig', gekoppeldOp: new Date() })
  const factuur = (id: string, datum: string, regels: [string, string][]) => ({
    id, contact_id: contact, invoice_id: id, state: 'paid', sent_at: `${datum}T10:00:00Z`, paid_at: null, invoice_date: datum,
    total_price_excl_tax: '0', total_price_incl_tax: '0', currency: 'EUR',
    details: regels.map(([grootboek, bedrag]) => ({ description: 'x', ledger_account_id: grootboek, total_price_excl_tax_with_discount: bedrag })),
  })
  tc.mock.method(globalThis, 'fetch', async (url: string) => {
    const pad = new URL(url).pathname.replace('/api/v2/123/', '')
    if (pad === 'ledger_accounts.json') return Response.json([{ id: '1', name: 'Adspend' }, { id: '2', name: 'Omzet' }])
    if (pad === 'sales_invoices.json') {
      return Response.json([
        factuur('81', '2031-02-01', [['2', '8000.0'], ['1', '5000.0']]),
        factuur('82', '2031-05-01', [['2', '4000.0']]),
        factuur('83', '2030-12-01', [['2', '9999.0']]),
      ])
    }
    throw new Error(`onverwacht verzoek: ${pad}`)
  })
  const omzet = async () => (await db.select().from(schema.klantOmzet).where(eq(schema.klantOmzet.organizationId, org!.id)))[0]?.omzetCents
  await kn.werkOmzetBijVoorBedrijf(org!.id, new Date('2031-06-01T12:00:00Z'))
  assert.equal(await omzet(), 1_200_000, 'eigen werk van 2031: 8.000 + 4.000, zonder adspend en zonder 2030')

  await db.update(schema.organizations).set({ moneybirdContactId: null }).where(eq(schema.organizations.id, org!.id))
  await db.update(schema.moneybirdKoppelingen).set({ organizationId: null }).where(eq(schema.moneybirdKoppelingen.moneybirdContactId, contact))
  await kn.werkOmzetBijVoorBedrijf(org!.id, new Date('2031-06-01T12:00:00Z'))
  assert.equal(await omzet(), 0)
  await db.delete(schema.klantOmzet).where(eq(schema.klantOmzet.organizationId, org!.id))
})
