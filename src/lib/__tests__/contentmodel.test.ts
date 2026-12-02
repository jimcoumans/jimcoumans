/**
 * Het contentmodel van fase 0, zonder database. Wat vast moet liggen:
 * - de soorten en hun veldsleutels zijn die van de site, zodat import en
 *   weergave 1-op-1 zijn;
 * - veldwaarden: tekst, lijst en objecten heen en terug, getallen en ja/nee
 *   als tekst, een los object als lijst met één object;
 * - verouderd: alleen een vertaling op een andere nl-versie dan de huidige;
 * - het importbestand lezen en plannen: nooit iets overschrijven;
 * - Nalezen: het akkoord uit content komt erbij, zonder ankers.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  SOORTEN,
  isVerouderd,
  kindsVoorSoort,
  leesImport,
  naarOpslag,
  normaliseerContentPad,
  planImport,
  soortVoorSite,
  uitOpslag,
  voorEditor,
  zoekDoel,
} from '../marketing/contentmodel'
import { VELDEN, soortVan, veldenVan } from '../marketing/velden'
import { voegAkkoordSamen } from '../marketing/nalezen-regels'

/** De sleutels die de site in export/portaal/<soort>.json zet (contentmodel-site, 2 december 2026). */
const SITE: Record<string, string[]> = {
  pagina: ['registerId', 'titel', 'beschrijving', 'label', 'kop', 'intro', 'secties'],
  dienst: ['groep', 'titel', 'beschrijving', 'kop', 'intro', 'watHetIs', 'wanneer', 'watWeDoen', 'waaropMeten', 'inDeEngine', 'doelen', 'kennisbank', 'faq', 'naam'],
  microdienst: ['groep', 'dienst', 'titel', 'beschrijving', 'kop', 'intro', 'watHetIs', 'wanneer', 'watWeDoen', 'watJeKrijgt', 'kennisbank', 'faq', 'naam'],
  kennisbank: ['titel', 'onderwerp', 'definitie', 'overzicht', 'waarom', 'voorbeelden', 'tips', 'conclusie', 'synoniemen', 'verwant', 'links', 'registerId'],
  branche: ['naam', 'titel', 'beschrijving', 'kop', 'intro', 'watErSpeelt', 'uitdagingen', 'doelen', 'aanpak', 'regels', 'voorbeelden', 'diensten', 'kennisbank', 'faq'],
  tool: ['naam', 'categorie', 'groep', 'dienst', 'kort', 'kop', 'watHetIs', 'voorWie', 'watWeDoen', 'kennisbank', 'faq', 'nodig', 'domein'],
  case: ['klant', 'kop', 'intro', 'vraag', 'aanpak', 'sector', 'richting', 'doel', 'cijfers', 'diensten', 'foto', 'uitgelicht'],
  teamlid: ['naam', 'rooster', 'email', 'telefoon', 'telefoonLeesbaar', 'foto', 'fotoGroot', 'functie', 'sinds', 'studie', 'badges', 'intro'],
  event: ['titel', 'soort', 'datum', 'plaats', 'tot', 'van', 'totTijd', 'plek', 'tekst'],
  nieuws: ['oudPad', 'categorie', 'titel', 'datum', 'gewijzigd', 'samenvatting', 'html', 'afbeelding'],
  faq: ['vraag', 'antwoord'],
  accreditatie: ['naam', 'uitgever', 'kort', 'wat', 'voorJou', 'feiten', 'bron', 'logo', 'monogram', 'vragen', 'nodig'],
  partner: ['naam', 'wat', 'href'],
}

test('elke soort van het contract heeft velden, met de sleutels van de site', () => {
  for (const s of SOORTEN) assert.ok(VELDEN[s]?.length, `${s} heeft geen velden`)
  for (const [soort, sleutels] of Object.entries(SITE)) {
    const eigen = VELDEN[soort as keyof typeof VELDEN].map((v) => v.sleutel)
    for (const k of sleutels) assert.ok(eigen.includes(k), `${soort}.${k} ontbreekt`)
    assert.equal(new Set(eigen).size, eigen.length, `${soort} heeft een dubbel veld`)
  }
  // Een case van het eerste model werkt door: zijn velden bestaan nog, alleen de aanpak is verplicht.
  const caseVelden = veldenVan('case')
  for (const k of ['uitdaging', 'aanpak', 'resultaat', 'inzicht', 'quote']) assert.ok(caseVelden.some((v) => v.sleutel === k))
  assert.deepEqual(caseVelden.filter((v) => v.verplicht).map((v) => v.sleutel), ['aanpak'])
})

test('de soort volgt uit content_kind; context alleen bij pagina’s van het eerste model', () => {
  assert.equal(soortVan({ contentKind: 'tool', subjectId: null, industryId: null }), 'tool')
  assert.equal(soortVan({ contentKind: 'page', subjectId: 's', industryId: null }), 'algemeen')
  assert.equal(soortVoorSite('page'), 'pagina')
  assert.equal(soortVoorSite('insight'), 'kennisbank')
  assert.equal(soortVoorSite('dienst'), 'dienst')
  assert.deepEqual(kindsVoorSoort('pagina'), ['pagina', 'page'])
  assert.deepEqual(kindsVoorSoort('tool'), ['tool'])
})

test('veldwaarden: tekst, lijst en objecten, heen en terug', () => {
  const tekst = { label: 'Kop' }, lijst = { label: 'Tips', vorm: 'lijst' as const }, obj = { label: 'FAQ', vorm: 'objecten' as const }
  assert.equal(naarOpslag(tekst, '  Hallo \r\nwereld '), 'Hallo \nwereld')
  assert.equal(naarOpslag(lijst, 'een\n\n twee '), '["een","twee"]')
  assert.equal(naarOpslag(lijst, ['een', 'twee']), '["een","twee"]')
  assert.equal(naarOpslag(lijst, ''), '')
  assert.deepEqual(uitOpslag(lijst, '["een","twee"]'), ['een', 'twee'])
  assert.deepEqual(uitOpslag(lijst, 'oude\ntekst'), ['oude', 'tekst'], 'oude tekst in een lijstveld: per regel')
  const faq = [{ vraag: 'V?', antwoord: 'A.' }]
  assert.deepEqual(uitOpslag(obj, naarOpslag(obj, faq)), faq)
  assert.deepEqual(uitOpslag(obj, naarOpslag(obj, JSON.stringify(faq))), faq)
  assert.throws(() => naarOpslag(obj, 'geen json'), /JSON/)
  assert.throws(() => naarOpslag(tekst, ['a']), /tekst/)
  // Getallen en ja/nee worden tekst; een los object een lijst met één object.
  assert.equal(naarOpslag(tekst, 2019), '2019')
  assert.equal(naarOpslag(tekst, true), 'ja')
  assert.deepEqual(uitOpslag(obj, naarOpslag(obj, { src: '/a.png', breedte: 400 })), [{ src: '/a.png', breedte: '400' }])
  assert.deepEqual(uitOpslag(obj, naarOpslag(obj, [{ kop: 'K', lijst: ['a', 'b'] }])), [{ kop: 'K', lijst: ['a', 'b'] }])
  // In de editor: een lijst per regel, objecten als nette JSON.
  assert.equal(voorEditor(lijst, '["een","twee"]'), 'een\ntwee')
  assert.ok(voorEditor(obj, JSON.stringify(faq)).includes('\n  {'))
})

test('verouderd: alleen een vertaling op een andere nl-versie dan de huidige goedgekeurde', () => {
  assert.equal(isVerouderd('nl', null, 'r2'), false)
  assert.equal(isVerouderd('de', 'r2', 'r2'), false)
  assert.equal(isVerouderd('de', 'r1', 'r2'), true)
  assert.equal(isVerouderd('en', null, 'r2'), true, 'gemaakt voordat nl goedgekeurd was')
  assert.equal(isVerouderd('li', 'r1', null), false, 'geen goedgekeurde nl-versie: niets om tegen af te zetten')
})

test('paden: met een anker mag, spaties en een vraagteken niet', () => {
  assert.equal(normaliseerContentPad('/tools/leadinfo/'), '/tools/leadinfo')
  assert.equal(normaliseerContentPad('/'), '/')
  assert.equal(normaliseerContentPad('/events#pop-on-top-2026'), '/events#pop-on-top-2026')
  assert.equal(normaliseerContentPad('tools'), null)
  assert.equal(normaliseerContentPad('/a b'), null)
  assert.equal(normaliseerContentPad('/a?b=1'), null)
  assert.equal(normaliseerContentPad('//a'), null)
})

test('een importbestand lezen: kapotte items gaan niet mee, de rest wel', () => {
  const { items, fouten } = leesImport([
    { soort: 'tool', slug: 'leadinfo', pad: '/tools/leadinfo', titel: 'Leadinfo', velden: { naam: 'Leadinfo', voorWie: ['B2B'], faq: [{ vraag: 'V', antwoord: 'A' }], onzin: 'x', kort: ['geen tekst'] }, relaties: { diensten: ['/expertise/versnellers/tooling'], klanten: ['Hotel Voncken'] }, eigenaar: 'Jim@JamesRobinson.nl' },
    { soort: 'event', slug: 'pop-on-top-2026', pad: '/events#pop-on-top-2026', titel: 'Pop on Top', velden: { datum: '2026-05-24' } },
    { soort: 'onbekend', slug: 'x', pad: '/x', titel: 'X', velden: {} },
    { soort: 'tool', slug: 'Geen Slug', pad: '/x', titel: 'X', velden: {} },
    { soort: 'tool', slug: 'x', pad: 'x', titel: 'X', velden: {} },
    { soort: 'tool', slug: 'x', pad: '/x', titel: ' ', velden: {} },
  ], 'tool.json')
  assert.equal(items.length, 2)
  assert.equal(fouten.length, 4)
  const t = items[0]!
  assert.deepEqual(t.velden, { naam: 'Leadinfo', voorWie: ['B2B'], faq: [{ vraag: 'V', antwoord: 'A' }] })
  assert.deepEqual(t.onbekendeVelden, ['onzin', 'kort (vorm past niet)'])
  assert.deepEqual(t.relaties.diensten, ['/expertise/versnellers/tooling'])
  assert.deepEqual(t.relaties.klanten, ['Hotel Voncken'])
  assert.equal(t.eigenaar, 'jim@jamesrobinson.nl')
  assert.equal(items[1]!.pad, '/events#pop-on-top-2026')
  assert.deepEqual(leesImport({ niet: 'een lijst' }).fouten.length, 1)
})

test('import plannen: bestaand en dubbel worden overgeslagen, nooit overschreven', () => {
  const { items } = leesImport([
    { soort: 'tool', slug: 'a', pad: '/tools/a', titel: 'A', velden: {} },
    { soort: 'tool', slug: 'b', pad: '/tools/b', titel: 'B', velden: {} },
    { soort: 'tool', slug: 'b', pad: '/tools/b', titel: 'B twee', velden: {} },
    { soort: 'dienst', slug: 'a', pad: '/diensten/a', titel: 'Dienst A', velden: {} },
  ])
  const plan = planImport(items, [{ soort: 'tool', slug: 'a' }])
  assert.deepEqual(plan.map((s) => s.actie), ['overslaan', 'nieuw', 'overslaan', 'nieuw'])
  assert.match(plan[0]!.reden!, /bestaat al/i)
  assert.match(plan[2]!.reden!, /twee keer/)
})

test('een relatie vindt zijn doel op pad of op slug, alleen bij de juiste soort', () => {
  const k = [
    { id: '1', kind: 'dienst', slug: 'expertise-versnellers-tooling', path: '/expertise/versnellers/tooling' },
    { id: '2', kind: 'teamlid', slug: 'jim-kikken', path: '/team/jim-kikken' },
  ]
  assert.equal(zoekDoel('/expertise/versnellers/tooling/', k, ['dienst', 'microdienst'])?.id, '1')
  assert.equal(zoekDoel('jim-kikken', k, ['teamlid'])?.id, '2')
  assert.equal(zoekDoel('jim-kikken', k, ['tool']), null)
})

test('Nalezen: akkoord uit content komt erbij, Nalezen gaat voor, geen ankers', () => {
  const uit = voegAkkoordSamen(
    [{ pad: '/seo', door: 'Jim', op: '2026-12-01T10:00:00.000Z' }],
    [
      { pad: '/seo', door: 'Stan', op: '2026-12-02T10:00:00.000Z' },
      { pad: '/tools/leadinfo', door: 'Jim Kikken', op: '2026-12-02T11:00:00.000Z' },
      { pad: '/events#pop', door: 'Jim', op: '2026-12-02T11:00:00.000Z' },
    ],
  )
  assert.deepEqual(uit, [
    { pad: '/seo', door: 'Jim', op: '2026-12-01T10:00:00.000Z' },
    { pad: '/tools/leadinfo', door: 'Jim Kikken', op: '2026-12-02T11:00:00.000Z' },
  ])
})
