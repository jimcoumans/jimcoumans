/**
 * De regels van het klantniveau, zonder database: drempels, korting, incasso,
 * prijsafspraken die voorgaan, en omzet zonder advertentiebudget.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { kortingVoor, niveauVoor, programmaGestart, prijsVoorKlant, volgendNiveau, type Afspraak } from '../klantniveau'
import { omzetPerContact, uitgeslotenGrootboeken } from '../moneybird/omzet'
import type { MoneybirdFactuur } from '../moneybird/client'

const euro = (e: number) => e * 100

test('drempels: precies op de grens hoort bij het hogere niveau', () => {
  assert.equal(niveauVoor(euro(9_999), euro(9_999)), 'black_label')
  assert.equal(niveauVoor(euro(10_000), euro(10_000)), 'brons')
  assert.equal(niveauVoor(euro(24_999), euro(50_000)), 'brons')
  assert.equal(niveauVoor(euro(25_000), euro(25_000)), 'zilver')
  assert.equal(niveauVoor(euro(75_000), euro(75_000)), 'goud')
  assert.equal(niveauVoor(euro(140_000), euro(999_999)), 'goud')
})

test('Blue gaat op het totaal over alle jaren, ook in een rustig jaar', () => {
  assert.equal(niveauVoor(euro(1_000_000), euro(1_000_000)), 'blue')
  assert.equal(niveauVoor(0, euro(1_200_000)), 'blue')
})

test('volgend niveau: wat er nog nodig is', () => {
  assert.deepEqual(volgendNiveau(euro(8_000), euro(8_000)), { niveau: 'brons', nogCents: euro(2_000) })
  assert.deepEqual(volgendNiveau(euro(60_000), euro(300_000)), { niveau: 'goud', nogCents: euro(15_000) })
  assert.deepEqual(volgendNiveau(euro(80_000), euro(300_000)), { niveau: 'blue', nogCents: euro(700_000) })
  assert.equal(volgendNiveau(0, euro(1_000_000)), null)
})

const dag = '2027-03-01'

test('korting per niveau, plus 1% voor automatische incasso', () => {
  const k = (niveau: Parameters<typeof kortingVoor>[0]['niveau'], incasso = false) =>
    kortingVoor({ niveau, incasso, afspraak: null, dag }).kortingHonderdsten
  assert.deepEqual([k('black_label'), k('brons'), k('zilver'), k('goud'), k('blue')], [0, 200, 500, 800, 1400])
  assert.deepEqual([k('black_label', true), k('goud', true), k('blue', true)], [100, 900, 1500])
})

test('een vaste korting gaat boven het niveau; de incassokorting komt er altijd bij', () => {
  const afspraak: Afspraak = { soort: 'vaste_korting', kortingHonderdsten: 500, reden: 'Raamcontract', geldigTot: null }
  const k = kortingVoor({ niveau: 'goud', incasso: true, afspraak, dag })
  assert.equal(k.bron, 'afspraak')
  assert.deepEqual([k.partnerHonderdsten, k.incassoHonderdsten, k.kortingHonderdsten], [500, 100, 600])
  assert.match(k.uitleg, /5%.*incasso/)
  assert.equal(kortingVoor({ niveau: 'goud', incasso: false, afspraak, dag }).kortingHonderdsten, 500)
})

test('partner- en incassovoordeel apart, voor twee regels op de factuur', () => {
  // Thiessen: Gold, met incasso. € 1.000 bruto wordt € 80 partnervoordeel en € 10 incassovoordeel.
  const k = kortingVoor({ niveau: 'goud', incasso: true, afspraak: null, dag })
  assert.equal((100_000 * k.partnerHonderdsten) / 10_000, 8_000)
  assert.equal((100_000 * k.incassoHonderdsten) / 10_000, 1_000)
  // Ook bij een kleine opdracht: € 50 geeft € 0,50.
  assert.equal((5_000 * kortingVoor({ niveau: 'black_label', incasso: true, afspraak: null, dag }).incassoHonderdsten) / 10_000, 50)
})

test('een verlopen afspraak telt niet meer: dan weer het niveau', () => {
  const afspraak: Afspraak = { soort: 'vaste_korting', kortingHonderdsten: 1000, reden: 'Actie', geldigTot: '2027-02-28' }
  const k = kortingVoor({ niveau: 'zilver', incasso: false, afspraak, dag })
  assert.equal(k.bron, 'niveau')
  assert.equal(k.kortingHonderdsten, 500)
  // Op de laatste dag geldt hij nog.
  assert.equal(kortingVoor({ niveau: 'zilver', incasso: false, afspraak, dag: '2027-02-28' }).bron, 'afspraak')
})

test('prijs: korting alleen op eigen werk, afgerond op centen', () => {
  const zilver = kortingVoor({ niveau: 'zilver', incasso: true, afspraak: null, dag }) // 6%
  assert.equal(prijsVoorKlant({ unitPriceCents: 50_000, unit: 'month', statusDiscount: true }, zilver), 47_000)
  assert.equal(prijsVoorKlant({ unitPriceCents: 34_800, unit: 'piece', statusDiscount: false }, zilver), 34_800)
  assert.equal(prijsVoorKlant({ unitPriceCents: 999, unit: 'piece', statusDiscount: true }, zilver), 939)
})

test('vast uurtarief: geldt voor uurwerk, de rest tegen lijstprijs', () => {
  const afspraak: Afspraak = { soort: 'vast_uurtarief', uurtariefCents: 8_500, reden: 'Vast uurtarief sinds 2024', geldigTot: null }
  const zonder = kortingVoor({ niveau: 'goud', incasso: false, afspraak, dag })
  assert.equal(prijsVoorKlant({ unitPriceCents: 11_000, unit: 'hour', statusDiscount: true }, zonder), 8_500)
  assert.equal(prijsVoorKlant({ unitPriceCents: 50_000, unit: 'month', statusDiscount: true }, zonder), 50_000)
  // Met incasso gaat er 1% af, ook van het afgesproken uurtarief.
  const met = kortingVoor({ niveau: 'goud', incasso: true, afspraak, dag })
  assert.equal(prijsVoorKlant({ unitPriceCents: 11_000, unit: 'hour', statusDiscount: true }, met), 8_415)
  assert.equal(prijsVoorKlant({ unitPriceCents: 50_000, unit: 'month', statusDiscount: true }, met), 49_500)
})

const factuur = (o: Partial<MoneybirdFactuur>): MoneybirdFactuur => ({
  id: '1', contact_id: '10', invoice_id: '2026-001', state: 'paid', sent_at: '2026-01-05', paid_at: '2026-01-20',
  invoice_date: '2026-01-05', total_price_excl_tax: '0.0', total_price_incl_tax: '0.0', currency: 'EUR', ...o,
})

test('omzet: zonder advertentiebudget, concepten en oninbare facturen; creditfacturen tellen af', () => {
  const adspend = uitgeslotenGrootboeken([{ id: '455', name: 'Adspend' }, { id: '210', name: 'Omzet marketing' }])
  assert.deepEqual([...adspend], ['455'])
  const omzet = omzetPerContact([
    factuur({ details: [
      { description: 'Beheer', ledger_account_id: '210', total_price_excl_tax_with_discount: '1000.0' },
      { description: 'Mediabudget', ledger_account_id: '455', total_price_excl_tax_with_discount: '5000.0' },
    ] }),
    factuur({ id: '2', state: 'draft', sent_at: null, paid_at: null, total_price_excl_tax: '999.0' }),
    factuur({ id: '3', state: 'uncollectible', total_price_excl_tax: '400.0' }),
    factuur({ id: '4', total_price_excl_tax: '-250.0' }),
    factuur({ id: '5', contact_id: '11', total_price_excl_tax: '300.0' }),
  ], adspend)
  assert.equal(omzet.get('10'), 75_000)
  assert.equal(omzet.get('11'), 30_000)
})

test('voortgang: de balk loopt per stap, zoals bij print.com', async () => {
  const { voortgang } = await import('../klantniveau')
  const leeg = voortgang(0)
  assert.equal(leeg.procent, 0)
  assert.deepEqual(leeg.stappen.map((s) => Math.round(s.plek)), [0, 33, 67, 100])
  assert.equal(leeg.opKoersVoor, 'black_label')
  // Halverwege Brons (10k) en Zilver (25k): halverwege de tweede stap.
  const half = voortgang(euro(17_500))
  assert.equal(half.procent, 50)
  assert.equal(half.opKoersVoor, 'brons')
  assert.equal(voortgang(euro(80_000)).procent, 100)
  assert.equal(voortgang(euro(80_000)).opKoersVoor, 'goud')
  // Andere drempels uit het beheer tellen mee.
  const eigen = voortgang(euro(12_000), [
    { niveau: 'black_label', naam: 'Black Label', vanafCents: 0, kortingHonderdsten: 0 },
    { niveau: 'brons', naam: 'Brons', vanafCents: euro(12_000), kortingHonderdsten: 200 },
    { niveau: 'zilver', naam: 'Zilver', vanafCents: euro(30_000), kortingHonderdsten: 500 },
    { niveau: 'goud', naam: 'Goud', vanafCents: euro(90_000), kortingHonderdsten: 800 },
    { niveau: 'blue', naam: 'Blue', vanafCents: euro(1_000_000), kortingHonderdsten: 1400 },
  ])
  assert.equal(eigen.opKoersVoor, 'brons')
})

test('het programma gaat in op 1 januari 2027, Nederlandse tijd', () => {
  assert.equal(programmaGestart(new Date('2026-12-31T22:59:59Z')), false)
  assert.equal(programmaGestart(new Date('2026-12-31T23:00:00Z')), true)
})
