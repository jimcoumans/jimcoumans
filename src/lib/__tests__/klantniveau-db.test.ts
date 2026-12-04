/**
 * Klantniveau en prijsafspraken tegen een echte database: niveaus berekenen
 * uit Moneybird-facturen (hier nagebootst), Blue dat blijft, en een
 * prijsafspraak die voorgaat. Zonder DATABASE_URL slaat dit zichzelf over;
 * de regels zelf staan getest in klantniveau.test.ts.
 */
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import type { MoneybirdFactuur } from '../moneybird/client'

const zonderDb = !process.env.DATABASE_URL
const t = Date.now()
const contact = (n: number) => `9${String(t).slice(-9)}${n}`
const ids: string[] = []

async function modules() {
  const [{ db, client }, schema, kn, { inArray }] = await Promise.all([
    import('../../db'),
    import('../../db/schema'),
    import('../klantniveau-db'),
    import('drizzle-orm'),
  ])
  return { db, client, schema, kn, inArray }
}

after(async () => {
  if (zonderDb) return
  const { db, client, schema, inArray } = await modules()
  if (ids.length) await db.delete(schema.organizations).where(inArray(schema.organizations.id, ids))
  await client.end()
})

const factuur = (contactId: string, datum: string, bedrag: string, grootboek = '1'): MoneybirdFactuur => ({
  id: String(Math.floor(Math.random() * 1e9)), contact_id: contactId, invoice_id: null, state: 'paid',
  sent_at: datum, paid_at: datum, invoice_date: datum, total_price_excl_tax: bedrag, total_price_incl_tax: bedrag, currency: 'EUR',
  details: [{ description: null, ledger_account_id: grootboek, total_price_excl_tax_with_discount: bedrag }],
})

test('niveaus berekenen, Blue houden, en een afspraak die voorgaat', { skip: zonderDb && 'geen DATABASE_URL' }, async () => {
  const { db, schema, kn } = await modules()
  const [goud, blue] = await db.insert(schema.organizations).values([
    { slug: `niveau-goud-${t}`, name: 'Goudklant', moneybirdContactId: contact(1) },
    { slug: `niveau-blue-${t}`, name: 'Blueklant', moneybirdContactId: contact(2) },
  ]).returning({ id: schema.organizations.id })
  ids.push(goud!.id, blue!.id)

  const grootboeken = [{ id: '1', name: 'Omzet' }, { id: '2', name: 'Adspend' }]
  await kn.berekenNiveaus(2027, {
    grootboeken,
    facturen: [
      factuur(contact(1), '2026-04-01', '80000.0'),
      factuur(contact(1), '2026-05-01', '50000.0', '2'), // advertentiebudget: telt niet
      factuur(contact(2), '2020-04-01', '1000000.0'),
      factuur(contact(2), '2026-04-01', '5000.0'),
    ],
  })

  const g = await kn.klantPrijzen(goud!.id, new Date('2027-02-01T12:00:00Z'))
  assert.equal(g.niveau, 'goud')
  assert.equal(g.berekening?.basisOmzetCents, 8_000_000)
  assert.equal(g.korting.kortingHonderdsten, 800)

  // Blue blijft, ook als het jaar erna rustig is en het totaal (hier) niet meegegeven wordt.
  await kn.berekenNiveaus(2028, { grootboeken, facturen: [factuur(contact(2), '2027-04-01', '100.0')] })
  assert.equal((await kn.klantPrijzen(blue!.id, new Date('2028-06-01T12:00:00Z'))).niveau, 'blue')

  await kn.zetIncasso(goud!.id, true)
  assert.equal((await kn.klantPrijzen(goud!.id, new Date('2027-02-01T12:00:00Z'))).korting.kortingHonderdsten, 900)

  await kn.bewaarAfspraak(goud!.id, { soort: 'vast_uurtarief', uurtariefCents: 9_000, reden: 'Vast tarief', geldigTot: null }, null)
  const metAfspraak = await kn.klantPrijzen(goud!.id, new Date('2027-02-01T12:00:00Z'))
  assert.equal(metAfspraak.korting.bron, 'afspraak')
  assert.equal(metAfspraak.korting.uurtariefCents, 9_000)

  await assert.rejects(kn.bewaarAfspraak(goud!.id, { soort: 'vaste_korting', kortingHonderdsten: 500, reden: '  ', geldigTot: null }, null), kn.KlantniveauFout)
  await kn.verwijderAfspraak(goud!.id)
  assert.equal((await kn.klantPrijzen(goud!.id, new Date('2027-02-01T12:00:00Z'))).korting.bron, 'niveau')
})

test('zonder het grootboek voor advertentiebudget wordt er niets berekend', { skip: zonderDb && 'geen DATABASE_URL' }, async () => {
  const { kn } = await modules()
  await assert.rejects(kn.berekenNiveaus(2027, { grootboeken: [{ id: '1', name: 'Omzet' }], facturen: [] }), /Adspend/)
})
