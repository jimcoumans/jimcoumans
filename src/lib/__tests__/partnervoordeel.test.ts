/**
 * Partnervoordeel: van bruto in ClickUp naar netto van het budget, en het
 * overzicht dat de klant downloadt. Zonder database.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { partnerLabel, verreken } from '../partnervoordeel'
import { periode, totalen, werkzaamhedenCsv } from '../werkzaamheden'

const gold = { partnerHonderdsten: 800, incassoHonderdsten: 100, uurtariefCents: null }

test('Thiessen: 8 uur à € 125, Gold met incasso: € 80 partner, € 10 incasso, € 910 netto', () => {
  const v = verreken(100_000, 480, gold)
  assert.deepEqual([v.partnerCents, v.incassoCents, v.nettoCents], [8_000, 1_000, 91_000])
  assert.equal(partnerLabel('Gold', 800, false), 'Partnervoordeel Gold-Partner (8% korting)')
})

test('de incassokorting geldt altijd, ook op een kleine opdracht', () => {
  const v = verreken(5_000, null, { partnerHonderdsten: 0, incassoHonderdsten: 100, uurtariefCents: null })
  assert.deepEqual([v.partnerCents, v.incassoCents, v.nettoCents], [0, 50, 4_950])
})

test('vast uurtarief: uren keer het afgesproken tarief, incasso daarover', () => {
  const afspraak = { partnerHonderdsten: 0, incassoHonderdsten: 100, uurtariefCents: 11_000 }
  // ClickUp rekende 8 uur à € 125; afgesproken is € 110: € 880, het verschil is partnervoordeel.
  const v = verreken(100_000, 480, afspraak)
  assert.deepEqual([v.partnerCents, v.incassoCents, v.nettoCents, v.uurtariefToegepast], [12_000, 880, 87_120, true])
  // Rekent ClickUp al lager, dan geldt ClickUp: niet stilletjes meer rekenen.
  assert.deepEqual([verreken(80_000, 480, afspraak).partnerCents, verreken(80_000, 480, afspraak).uurtariefToegepast], [0, false])
  // Zonder getrackte uren valt er niets te controleren.
  assert.equal(verreken(100_000, null, afspraak).partnerCents, 0)
  assert.equal(partnerLabel(null, 0, true), 'Partnervoordeel (vast uurtarief)')
})

test('netto is altijd bruto min de twee voordelen, ook bij een correctie', () => {
  for (const bruto of [0, 1, 999, -15_000, 123_457]) {
    const v = verreken(bruto, 90, gold)
    assert.equal(v.nettoCents, bruto - v.partnerCents - v.incassoCents)
  }
})

test('periode: van de eerste van de ene maand tot de laatste dag van de andere', () => {
  assert.deepEqual(periode('2027-01', '2027-02'), { van: '2027-01-01', tot: '2027-02-28' })
  assert.deepEqual(periode('2028-02', '2028-02'), { van: '2028-02-01', tot: '2028-02-29' })
  assert.equal(periode('2027-03', '2027-01'), null)
  assert.equal(periode('2027-13', '2027-12'), null)
  assert.equal(periode(null, '2027-01'), null)
})

test('csv: puntkomma, Nederlandse bedragen, totaal en geen formules', () => {
  const rijen = [
    { afgerondOp: '2027-02-03', titel: 'Social posts; februari', minuten: 480, brutoCents: 100_000, partnerCents: 8_000, incassoCents: 1_000, nettoCents: 91_000 },
    { afgerondOp: '2027-02-10', titel: '=HYPERLINK("x")', minuten: null, brutoCents: 5_000, partnerCents: 400, incassoCents: 50, nettoCents: 4_550 },
  ]
  const csv = werkzaamhedenCsv(rijen)
  const regels = csv.replace('﻿', '').trim().split('\r\n')
  assert.equal(regels[0], 'Datum;Werkzaamheid;Uren;Bruto;Partnervoordeel;Incassovoordeel;Netto')
  assert.equal(regels[1], '2027-02-03;"Social posts; februari";8,00;1000,00;-80,00;-10,00;910,00')
  assert.ok(regels[2]!.includes(`"'=HYPERLINK(""x"")"`))
  assert.equal(regels[3], ';Totaal;;1050,00;-84,00;-10,50;955,50')
  assert.deepEqual(totalen(rijen).nettoCents, 95_550)
})
