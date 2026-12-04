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
  const [{ db, client }, schema, kn, drizzle] = await Promise.all([
    import('../../db'),
    import('../../db/schema'),
    import('../klantniveau-db'),
    import('drizzle-orm'),
  ])
  return { db, client, schema, kn, inArray: drizzle.inArray, and: drizzle.and, eq: drizzle.eq }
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

const grootboeken = [{ id: '1', name: 'Omzet' }, { id: '2', name: 'Adspend' }]
const winter = (d: string) => new Date(`${d}T12:00:00Z`)

test('omzet per jaar, niveaus daarop, Blue houden, handmatig en een afspraak die voorgaat', { skip: zonderDb && 'geen DATABASE_URL' }, async () => {
  const { db, schema, kn, inArray, and, eq } = await modules()
  const [goud, blue] = await db.insert(schema.organizations).values([
    { slug: `niveau-goud-${t}`, name: 'Goudklant', moneybirdContactId: contact(1) },
    { slug: `niveau-blue-${t}`, name: 'Blueklant', moneybirdContactId: contact(2) },
  ]).returning({ id: schema.organizations.id })
  ids.push(goud!.id, blue!.id)
  const alleen = inArray(schema.klantOmzet.organizationId, ids)

  await kn.werkOmzetBij(2020, { grootboeken, facturen: [factuur(contact(2), '2020-04-01', '1000000.0')] })
  await kn.werkOmzetBij(2026, { grootboeken, facturen: [
    factuur(contact(1), '2026-04-01', '80000.0'),
    factuur(contact(1), '2026-05-01', '50000.0', '2'), // advertentiebudget: telt niet
    factuur(contact(2), '2026-04-01', '5000.0'),
  ] })
  assert.equal((await db.select().from(schema.klantOmzet).where(alleen)).length, 4)

  await kn.berekenNiveaus(2027)
  const g = await kn.klantPrijzen(goud!.id, winter('2027-02-01'))
  assert.equal(g.niveau, 'goud')
  assert.equal(g.berekening?.basisOmzetCents, 8_000_000)
  // De bedrijvenlijst toont hetzelfde niveau als de pas.
  const lijst = await kn.niveausVoorLijst(winter('2027-02-01'))
  assert.deepEqual(lijst.get(goud!.id), { niveau: 'goud', jaar: 2027, voorlopig: false })
  const voorlopig = await kn.niveausVoorLijst(winter('2026-11-01'))
  assert.equal(voorlopig.get(goud!.id)?.voorlopig, true, 'voor de start: de voorlopige indeling')
  assert.equal(g.korting.kortingHonderdsten, 800)
  assert.equal((await kn.klantPrijzen(blue!.id, winter('2027-02-01'))).niveau, 'blue')

  // Vlak na de jaarwisseling, voor de berekening: het niveau van het jaar ervoor.
  assert.equal((await kn.klantPrijzen(goud!.id, winter('2028-01-01'))).niveau, 'goud')

  // Blue blijft, ook in een rustig jaar.
  await kn.werkOmzetBij(2027, { grootboeken, facturen: [factuur(contact(2), '2027-04-01', '100.0')] })
  await kn.berekenNiveaus(2028)
  assert.equal((await kn.klantPrijzen(blue!.id, winter('2028-06-01'))).niveau, 'blue')
  assert.equal((await kn.klantPrijzen(goud!.id, winter('2028-06-01'))).niveau, 'black_label')

  // Met de hand: blijft staan bij opnieuw berekenen, en terug naar de berekening kan.
  await kn.zetNiveauHandmatig(goud!.id, 2028, 'zilver', 'Nieuw raamcontract')
  await kn.berekenNiveaus(2028)
  const hand = await kn.klantPrijzen(goud!.id, winter('2028-06-01'))
  assert.equal(hand.niveau, 'zilver')
  assert.equal(hand.berekening?.handmatig, true)
  await kn.herstelBerekendNiveau(goud!.id, 2028)
  assert.equal((await kn.klantPrijzen(goud!.id, winter('2028-06-01'))).niveau, 'black_label')

  // Alleen omhoog: een klant die zijn niveau al ziet, zakt in januari niet meer.
  // Stel: op 1 januari stond hij op Zilver; een creditfactuur daarna zou hem laten zakken.
  await db.update(schema.klantNiveaus).set({ niveau: 'zilver' })
    .where(and(eq(schema.klantNiveaus.organizationId, goud!.id), eq(schema.klantNiveaus.jaar, 2028)))
  await kn.berekenNiveaus(2028, { alleenOmhoog: true })
  assert.equal((await kn.klantPrijzen(goud!.id, winter('2028-06-01'))).niveau, 'zilver')

  // Incasso en een afspraak.
  await kn.zetIncasso(goud!.id, true)
  assert.equal((await kn.klantPrijzen(goud!.id, winter('2027-02-01'))).korting.kortingHonderdsten, 900)
  await kn.bewaarAfspraak(goud!.id, { soort: 'vast_uurtarief', uurtariefCents: 9_000, reden: 'Vast tarief', geldigTot: null }, null)
  const metAfspraak = await kn.klantPrijzen(goud!.id, winter('2027-02-01'))
  assert.equal(metAfspraak.korting.bron, 'afspraak')
  assert.equal(metAfspraak.korting.uurtariefCents, 9_000)
  await assert.rejects(kn.bewaarAfspraak(goud!.id, { soort: 'vaste_korting', kortingHonderdsten: 500, reden: '  ', geldigTot: null }, null), kn.KlantniveauFout)
  await kn.verwijderAfspraak(goud!.id)
  assert.equal((await kn.klantPrijzen(goud!.id, winter('2027-02-01'))).korting.bron, 'niveau')
})

test('zonder het grootboek voor advertentiebudget wordt er niets opgehaald', { skip: zonderDb && 'geen DATABASE_URL' }, async () => {
  const { kn } = await modules()
  await assert.rejects(kn.werkOmzetBij(2026, { grootboeken: [{ id: '1', name: 'Omzet' }], facturen: [] }), /Adspend/)
})

test('niveau-instellingen: aanpassen, en de drempels moeten oplopen', { skip: zonderDb && 'geen DATABASE_URL' }, async () => {
  const { kn } = await modules()
  const oud = await kn.leesNiveaus()
  const brons = oud.find((n) => n.niveau === 'brons')!
  try {
    await kn.bewaarNiveauInstelling('brons', { naam: 'Bronze', vanafCents: 1_200_000, kortingHonderdsten: 250, voordelen: ['Voorrang bij de planning', ' '] }, null)
    const nu = (await kn.leesNiveaus()).find((n) => n.niveau === 'brons')!
    assert.equal(nu.kortingHonderdsten, 250)
    assert.deepEqual(nu.voordelen, ['Voorrang bij de planning'])
    await assert.rejects(kn.bewaarNiveauInstelling('zilver', { naam: 'Silver', vanafCents: 500_000, kortingHonderdsten: 500, voordelen: [] }, null), /hoger/)
    await assert.rejects(kn.bewaarNiveauInstelling('black_label', { naam: 'Black Label', vanafCents: 100, kortingHonderdsten: 0, voordelen: [] }, null), /instap/)
  } finally {
    await kn.bewaarNiveauInstelling('brons', { naam: brons.naam, vanafCents: brons.vanafCents, kortingHonderdsten: brons.kortingHonderdsten, voordelen: brons.voordelen ?? [] }, null)
  }
})

test('een groep telt samen: hotel en restaurant van dezelfde eigenaar krijgen één niveau', { skip: zonderDb && 'geen DATABASE_URL' }, async () => {
  const { db, schema, kn } = await modules()
  const [hotel, restaurant, los] = await db.insert(schema.organizations).values([
    { slug: `groep-hotel-${t}`, name: 'Groephotel', moneybirdContactId: contact(5) },
    { slug: `groep-restaurant-${t}`, name: 'Groeprestaurant', moneybirdContactId: contact(6) },
    { slug: `groep-los-${t}`, name: 'Losse zaak', moneybirdContactId: contact(7) },
  ]).returning({ id: schema.organizations.id })
  ids.push(hotel!.id, restaurant!.id, los!.id)

  // Elk apart Zilver (50k en 30k), samen 80k: Goud.
  await kn.werkOmzetBij(2030, { grootboeken, facturen: [
    factuur(contact(5), '2030-03-01', '50000.0'),
    factuur(contact(6), '2030-03-01', '30000.0'),
    factuur(contact(7), '2030-03-01', '40000.0'),
  ] })
  await kn.werkOmzetBij(2031, { grootboeken, facturen: [factuur(contact(5), '2031-03-01', '1000.0'), factuur(contact(6), '2031-03-01', '500.0')] })

  await kn.zetNiveauGroep(restaurant!.id, hotel!.id)
  await assert.rejects(kn.zetNiveauGroep(hotel!.id, los!.id), /hoofd van een groep/)
  await assert.rejects(kn.zetNiveauGroep(los!.id, restaurant!.id), /al bij een groep/)

  await kn.berekenNiveaus(2031)
  const r = await kn.klantPrijzen(restaurant!.id, winter('2031-06-01'))
  const h = await kn.klantPrijzen(hotel!.id, winter('2031-06-01'))
  const l = await kn.klantPrijzen(los!.id, winter('2031-06-01'))
  assert.equal(r.berekening?.basisOmzetCents, 8_000_000)
  assert.equal(r.niveau, 'goud')
  assert.equal(h.niveau, 'goud')
  assert.equal(l.niveau, 'zilver')
  assert.equal(l.berekening?.basisOmzetCents, 4_000_000)
  assert.equal(r.omzetDitJaar?.omzetCents, 150_000) // de balk telt de groep
  assert.deepEqual(r.groep?.leden.map((x) => x.naam), ['Groephotel', 'Groeprestaurant'])
  // Voorlopig voor 2032, op de omzet van 2031 tot nu (samen € 1.500): Black Label.
  assert.equal(r.verwacht.jaar, 2032)
  assert.equal(r.verwacht.niveau, 'black_label')
  const voorlopig = await kn.voorlopigeIndeling(2031)
  assert.equal(voorlopig?.find((x) => x.organizationId === restaurant!.id)?.groep, 'Groephotel')
  assert.equal(voorlopig?.find((x) => x.organizationId === restaurant!.id)?.niveau, 'goud')
  assert.equal(l.groep, null)

  await kn.zetNiveauGroep(restaurant!.id, null)
  assert.equal((await kn.klantPrijzen(restaurant!.id, winter('2031-06-01'))).groep, null)
})

test('een correctie voor voorgefinancierd advertentiebudget gaat van de omzet af, ook in de indeling', { skip: zonderDb && 'geen DATABASE_URL' }, async () => {
  const { db, schema, kn, eq } = await modules()
  const [org] = await db.insert(schema.organizations).values({ slug: `niveau-corr-${t}`, name: 'Correctieklant', moneybirdContactId: contact(9) }).returning({ id: schema.organizations.id })
  ids.push(org!.id)
  await kn.werkOmzetBij(2028, { grootboeken, facturen: [factuur(contact(9), '2028-03-01', '30000.0')] })
  const zomer = winter('2028-06-01')

  assert.equal((await kn.klantPrijzen(org!.id, zomer)).verwacht.niveau, 'zilver', '30.000 zonder correctie')

  await assert.rejects(kn.zetOmzetCorrectie(org!.id, 2028, 1_800_000, ' ', null), /waarom/)
  await kn.zetOmzetCorrectie(org!.id, 2028, 1_800_000, 'Adspend Meta op Marketing geboekt', null)
  const p = await kn.klantPrijzen(org!.id, zomer)
  assert.equal(p.verwacht.niveau, 'brons', '30.000 min 18.000 is 12.000')
  assert.equal(p.omzetDitJaar?.omzetCents, 1_200_000)
  assert.deepEqual(p.correcties.map((c) => [c.jaar, c.bedragCents, c.reden]), [[2028, 1_800_000, 'Adspend Meta op Marketing geboekt']])
  const rij = (await kn.voorlopigeIndeling(2029))?.find((r) => r.organizationId === org!.id)
  assert.equal(rij?.niveau, 'brons')
  assert.equal(rij?.basisOmzetCents, 1_200_000)

  // Een nieuwe sync uit Moneybird laat de correctie staan.
  await kn.werkOmzetBij(2028, { grootboeken, facturen: [factuur(contact(9), '2028-03-01', '30000.0')] })
  assert.equal((await kn.klantPrijzen(org!.id, zomer)).verwacht.niveau, 'brons')

  // Meer correctie dan omzet: nul, niet negatief.
  await kn.zetOmzetCorrectie(org!.id, 2028, 5_000_000, 'Te veel', null)
  assert.equal((await kn.klantPrijzen(org!.id, zomer)).omzetDitJaar?.omzetCents, 0)

  await kn.zetOmzetCorrectie(org!.id, 2028, 0, '', null)
  assert.equal((await kn.klantPrijzen(org!.id, zomer)).verwacht.niveau, 'zilver', 'nul haalt de correctie weg')
  assert.equal((await db.select().from(schema.omzetCorrecties).where(eq(schema.omzetCorrecties.organizationId, org!.id))).length, 0)
})
