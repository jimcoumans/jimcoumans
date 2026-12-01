/**
 * Tests voor het nalezen van jamesrobinson.nl, zonder database. Wat vast moet liggen:
 * - een pad begint met een slash en eindigt er niet op (behalve "/");
 * - een vreemd antwoord van de site wijzigt niets, een fout pad wordt overgeslagen;
 * - ophalen voegt toe, werkt bij en markeert als weg, maar raakt nooit status of notities;
 * - een lege lijst van de site maakt niet alles in één klap "weg";
 * - akkoord legt wie en wanneer vast, elke andere status wist dat;
 * - de openbare API geeft alleen pad, wie en wanneer, van wat akkoord is en nog op de site staat.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  NalezenFout,
  filterPaginas,
  isGeldigPad,
  leesPaginasAntwoord,
  naarAkkoordLijst,
  normaliseerPad,
  planSync,
  siteLink,
  statusVelden,
  telStand,
  vraagtBeoordelaar,
  type NalezenRij,
} from '../marketing/nalezen-regels'

test('een pad begint met een slash en eindigt er niet op', () => {
  for (const p of ['/', '/diensten', '/diensten/seo', '/kennisbank/wat-is-roas', '/a.b_c-d']) assert.ok(isGeldigPad(p), p)
  for (const p of ['', 'diensten', '/diensten/', '//', '/a//b', '/a b', '/a?x=1', '/a#kop', 'https://jamesrobinson.nl/x']) assert.ok(!isGeldigPad(p), p)
})

test('normaliseren: spaties en een slash aan het eind gaan eraf, de rest raden we niet', () => {
  assert.equal(normaliseerPad(' /diensten/seo/ '), '/diensten/seo')
  assert.equal(normaliseerPad('/'), '/')
  assert.equal(normaliseerPad('//'), '/')
  assert.equal(normaliseerPad('diensten'), null)
  assert.equal(normaliseerPad('https://jamesrobinson.nl/diensten'), null)
  assert.equal(normaliseerPad('/a b'), null)
})

test('het antwoord van de site: vorm gecontroleerd, foute paden overgeslagen, dubbele één keer', () => {
  const r = leesPaginasAntwoord({
    ok: true,
    paginas: [
      { pad: '/diensten/seo/', titel: ' SEO ', soort: 'Dienst', onderdeel: 'Search' },
      { pad: '/diensten/seo', titel: 'Dubbel', soort: 'Dienst', onderdeel: 'Search' },
      { pad: 'zonder-slash', titel: 'Fout', soort: null, onderdeel: null },
      { pad: '/kennisbank/roas', titel: '', soort: '', onderdeel: 'Kennisbank' },
    ],
  })
  assert.deepEqual(r.paginas, [
    { pad: '/diensten/seo', titel: 'SEO', soort: 'Dienst', onderdeel: 'Search' },
    { pad: '/kennisbank/roas', titel: '/kennisbank/roas', soort: null, onderdeel: 'Kennisbank' },
  ])
  assert.deepEqual(r.overgeslagen, ['zonder-slash'])

  for (const fout of [null, {}, { ok: false, paginas: [] }, { ok: true }, { ok: true, paginas: [{ titel: 'geen pad' }] }, 'html']) {
    assert.throws(() => leesPaginasAntwoord(fout), NalezenFout)
  }
})

test('ophalen: nieuw, bijgewerkt, terug en weg, zonder status of notities aan te raken', () => {
  const nu = new Date('2026-12-01T10:00:00Z')
  const eerder = new Date('2026-11-01T10:00:00Z')
  const bestaand = [
    { id: 'a', path: '/diensten/seo', removedAt: null },
    { id: 'b', path: '/oud', removedAt: null },
    { id: 'c', path: '/terug', removedAt: eerder },
    { id: 'd', path: '/al-weg', removedAt: eerder },
  ]
  const plan = planSync(
    bestaand,
    [
      { pad: '/diensten/seo', titel: 'SEO, nieuwe titel', soort: 'Dienst', onderdeel: 'Search' },
      { pad: '/terug', titel: 'Terug', soort: null, onderdeel: null },
      { pad: '/nieuw', titel: 'Nieuw', soort: 'Kennisbank', onderdeel: 'Kennisbank' },
    ],
    nu,
  )
  assert.deepEqual(plan.nieuw, ['/nieuw'])
  assert.deepEqual(plan.terug, ['/terug'])
  // Alleen wat nog niet weg was; /al-weg houdt zijn oorspronkelijke datum.
  assert.deepEqual(plan.weg, [{ id: 'b', path: '/oud' }])
  assert.equal(plan.gemeld.length, 3)
  const seo = plan.gemeld.find((g) => g.path === '/diensten/seo')!
  assert.deepEqual(seo, { path: '/diensten/seo', title: 'SEO, nieuwe titel', kind: 'Dienst', section: 'Search', lastSeenAt: nu, removedAt: null })
  for (const g of plan.gemeld) {
    assert.ok(!('status' in g) && !('notes' in g) && !('approvedBy' in g), 'ophalen raakt status, notities en akkoord nooit')
  }
})

test('een lege lijst van de site wijzigt niets', () => {
  assert.throws(() => planSync([{ id: 'a', path: '/x', removedAt: null }], [], new Date()), NalezenFout)
})

test('akkoord legt wie en wanneer vast; een andere status wist het; blijft akkoord, dan blijft het eerste akkoord staan', () => {
  const nu = new Date('2026-12-01T10:00:00Z')
  const toen = new Date('2026-11-20T10:00:00Z')
  assert.deepEqual(statusVelden({ status: 'gelezen', approvedBy: null, approvedAt: null }, 'akkoord', 'jim', nu), { status: 'akkoord', approvedBy: 'jim', approvedAt: nu })
  assert.deepEqual(statusVelden({ status: 'akkoord', approvedBy: 'jim', approvedAt: toen }, 'akkoord', 'ander', nu), { status: 'akkoord', approvedBy: 'jim', approvedAt: toen })
  assert.deepEqual(statusVelden({ status: 'akkoord', approvedBy: 'jim', approvedAt: toen }, 'aanpassen', 'jim', nu), { status: 'aanpassen', approvedBy: null, approvedAt: null })
  assert.deepEqual(statusVelden({ status: 'te_lezen', approvedBy: null, approvedAt: null }, 'gelezen', 'jim', nu), { status: 'gelezen', approvedBy: null, approvedAt: null })
})

test('alleen akkoord geven of intrekken vraagt een beheerder', () => {
  assert.equal(vraagtBeoordelaar('gelezen', 'akkoord'), true)
  assert.equal(vraagtBeoordelaar('akkoord', 'aanpassen'), true)
  assert.equal(vraagtBeoordelaar('akkoord', 'akkoord'), false)
  assert.equal(vraagtBeoordelaar('te_lezen', 'gelezen'), false)
  assert.equal(vraagtBeoordelaar('gelezen', 'aanpassen'), false)
})

const rij = (p: Partial<NalezenRij> & { id: string }): NalezenRij => ({ path: `/${p.id}`, title: p.id, kind: null, section: null, status: 'te_lezen', notes: null, removedAt: null, ...p })

test('de stand per onderdeel telt verwijderde pagina’s niet mee', () => {
  const { perOnderdeel, totaal } = telStand([
    rij({ id: 'a', section: 'Search', status: 'akkoord' }),
    rij({ id: 'b', section: 'Search', status: 'te_lezen' }),
    rij({ id: 'c', section: 'Kennisbank', status: 'aanpassen' }),
    rij({ id: 'd', section: 'Search', status: 'akkoord', removedAt: new Date() }),
    rij({ id: 'e', status: 'gelezen' }),
  ])
  assert.deepEqual(perOnderdeel.map((t) => [t.onderdeel, t.totaal, t.te_lezen, t.gelezen, t.aanpassen, t.akkoord]), [
    ['Kennisbank', 1, 0, 0, 1, 0],
    ['Search', 2, 1, 0, 0, 1],
    ['Zonder onderdeel', 1, 0, 1, 0, 0],
  ])
  assert.equal(totaal.totaal, 4)
  assert.equal(totaal.akkoord, 1)
})

test('filters: onderdeel, soort, status, zoeken, en verwijderd apart', () => {
  const rijen = [
    rij({ id: 'seo', title: 'SEO-specialist', path: '/diensten/seo', section: 'Search', kind: 'Dienst', status: 'gelezen' }),
    rij({ id: 'roas', title: 'Wat is ROAS', path: '/kennisbank/roas', section: 'Kennisbank', kind: 'Kennisbank' }),
    rij({ id: 'weg', title: 'Oude SEO', path: '/oud-seo', section: 'Search', removedAt: new Date() }),
  ]
  const ids = (f: Parameters<typeof filterPaginas>[1]) => filterPaginas(rijen, f).map((r) => r.id)
  assert.deepEqual(ids({}), ['seo', 'roas'])
  assert.deepEqual(ids({ onderdeel: 'Search' }), ['seo'])
  assert.deepEqual(ids({ soort: 'Kennisbank' }), ['roas'])
  assert.deepEqual(ids({ status: 'gelezen' }), ['seo'])
  assert.deepEqual(ids({ q: 'ROAS' }), ['roas'])
  assert.deepEqual(ids({ q: '/diensten' }), ['seo'])
  assert.deepEqual(ids({ verwijderd: true }), ['weg'])
})

test('de openbare API: alleen pad, wie en wanneer, van wat akkoord is en nog op de site staat', () => {
  const op = new Date('2026-11-30T09:15:00Z')
  const lijst = naarAkkoordLijst([
    { path: '/diensten/seo', status: 'akkoord', approvedAt: op, removedAt: null, door: 'Jim Coumans' },
    { path: '/a', status: 'akkoord', approvedAt: op, removedAt: null, door: null },
    { path: '/weg', status: 'akkoord', approvedAt: op, removedAt: new Date(), door: 'Jim Coumans' },
    { path: '/gelezen', status: 'gelezen', approvedAt: null, removedAt: null, door: null },
  ])
  assert.deepEqual(lijst, [
    { pad: '/a', door: null, op: '2026-11-30T09:15:00.000Z' },
    { pad: '/diensten/seo', door: 'Jim Coumans', op: '2026-11-30T09:15:00.000Z' },
  ])
  for (const p of lijst) assert.deepEqual(Object.keys(p).sort(), ['door', 'op', 'pad'])
})

test('de link naar de site', () => {
  assert.equal(siteLink('https://jamesrobinson.nl/', '/diensten/seo'), 'https://jamesrobinson.nl/diensten/seo')
  assert.equal(siteLink('https://jamesrobinson.nl', '/'), 'https://jamesrobinson.nl/')
  assert.equal(siteLink(undefined, '/x'), null)
  assert.equal(siteLink('  ', '/x'), null)
})
