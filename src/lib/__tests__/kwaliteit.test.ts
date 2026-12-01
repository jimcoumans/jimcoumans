/**
 * Tests voor Kwaliteit (jamesrobinson.nl), zonder netwerk en zonder database. Wat vast moet liggen:
 * - een vreemd antwoord van de site wijzigt niets, een vreemde pagina wordt overgeslagen en geteld;
 * - de score is een heel getal van 0 tot 100, het moment komt van de site;
 * - alleen paden die al bij Nalezen staan krijgen een meting;
 * - de stand en de filters tellen alleen pagina's met een score die nog op de site staan;
 * - tekst wordt geknipt in stukken onder de grens, zonder iets kwijt te raken;
 * - merk- en vaktermen tellen niet als fout;
 * - het antwoord van LanguageTool (nagebootst) wordt goed gelezen, met pauzes en sleutels.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { NalezenFout } from '../marketing/nalezen-regels'
import {
  MAX_STUK,
  UITZONDERINGEN,
  filterKwaliteit,
  knipTekst,
  leesData,
  leesKwaliteitAntwoord,
  leesLtAntwoord,
  naarSpellingFouten,
  pauzeNa,
  planKwaliteit,
  scoreKleur,
  telKwaliteit,
  uitzonderingBereiken,
  verzendGrootte,
  type KwaliteitRij,
} from '../marketing/kwaliteit-regels'
import { ltInstellingen, maakControle } from '../marketing/languagetool'

const voorbeeld = {
  pad: '/expertise/search/seo',
  soort: 'Dienst',
  score: 72,
  aftrek: [{ reden: 'Geen voorbeeld uit de praktijk', punten: 20 }],
  woorden: 512,
  zinnen: 40,
  leesbaarheid: 61,
  langeZinnen: 2,
  interneLinks: 7,
  vragen: 4,
  praktijk: false,
  overlap: { score: 0.08, met: '/expertise/search/sea' },
  taal: [{ regel: 'dubbele spatie', fragment: 'de  site' }],
}

/* ------------------------- Het antwoord van de site ------------------------- */

test('kwaliteit lezen: geldige pagina’s komen mee, met het moment van de site', () => {
  const r = leesKwaliteitAntwoord({ ok: true, berekend: '2026-12-01T08:00:00.000Z', paginas: [voorbeeld, { pad: '/kennisbank/roas/', score: 88.6 }] })
  assert.equal(r.berekend.toISOString(), '2026-12-01T08:00:00.000Z')
  assert.deepEqual(r.overgeslagen, [])
  assert.equal(r.metingen.length, 2)
  assert.equal(r.metingen[0]!.pad, '/expertise/search/seo')
  assert.equal(r.metingen[0]!.data.aftrek instanceof Array, true)
  assert.equal(r.metingen[1]!.pad, '/kennisbank/roas', 'slash aan het eind gaat eraf')
  assert.equal(r.metingen[1]!.score, 89, 'afgerond')
})

test('kwaliteit lezen: score blijft tussen 0 en 100, vreemde pagina’s worden overgeslagen en geteld', () => {
  const r = leesKwaliteitAntwoord({
    ok: true,
    paginas: [{ pad: '/a', score: 140 }, { pad: '/b', score: -3 }, { pad: 'geen-pad', score: 50 }, { pad: '/c' }, { pad: '/a', score: 10 }, null],
  })
  assert.deepEqual(r.metingen.map((m) => [m.pad, m.score]), [['/a', 100], ['/b', 0]])
  assert.deepEqual(r.overgeslagen, ['geen-pad', '/c', '(zonder pad)'])
})

test('kwaliteit lezen: zonder geldig moment geldt nu', () => {
  const nu = new Date('2026-12-01T10:00:00Z')
  assert.equal(leesKwaliteitAntwoord({ ok: true, berekend: 'gisteren', paginas: [] }, nu).berekend, nu)
  assert.equal(leesKwaliteitAntwoord({ ok: true, paginas: [] }, nu).berekend, nu)
})

test('kwaliteit lezen: een vreemd antwoord wijzigt niets', () => {
  for (const json of [null, {}, { ok: false, paginas: [] }, { ok: true }, { ok: true, paginas: 'x' }, 'html']) {
    assert.throws(() => leesKwaliteitAntwoord(json), NalezenFout)
  }
})

test('alleen paden die al bij Nalezen staan krijgen een meting', () => {
  const op = new Date('2026-12-01T08:00:00Z')
  const { metingen } = leesKwaliteitAntwoord({ ok: true, paginas: [voorbeeld, { pad: '/nieuw', score: 40 }] })
  const plan = planKwaliteit([{ id: 'p1', path: '/expertise/search/seo' }, { id: 'p2', path: '/anders' }], metingen, op)
  assert.deepEqual(plan.onbekend, ['/nieuw'])
  assert.equal(plan.regels.length, 1)
  assert.equal(plan.regels[0]!.pageId, 'p1')
  assert.equal(plan.regels[0]!.score, 72)
  assert.equal(plan.regels[0]!.measuredAt, op)
  assert.equal((plan.regels[0]!.data as { leesbaarheid: number }).leesbaarheid, 61, 'het hele object gaat mee')
})

test('data uit de database lezen: ontbrekende velden worden leeg', () => {
  const d = leesData({ pad: '/x', score: 50 })!
  assert.equal(d.praktijk, null)
  assert.deepEqual(d.aftrek, [])
  assert.deepEqual(d.taal, [])
  assert.equal(d.overlap, null)
  assert.equal(leesData({ iets: 'anders' }), null)
  assert.deepEqual(leesData(voorbeeld)!.overlap, { score: 0.08, met: '/expertise/search/sea' })
})

/* --------------------------- Stand en filters --------------------------- */

test('kleur: groen vanaf 80, oranje van 60 tot 79, rood onder 60', () => {
  assert.equal(scoreKleur(100), 'goed')
  assert.equal(scoreKleur(80), 'goed')
  assert.equal(scoreKleur(79), 'matig')
  assert.equal(scoreKleur(60), 'matig')
  assert.equal(scoreKleur(59), 'zwak')
  assert.equal(scoreKleur(0), 'zwak')
})

function rij(id: string, score: number | null, extra: Partial<KwaliteitRij> = {}): KwaliteitRij {
  return {
    id,
    path: `/${id}`,
    title: `Pagina ${id}`,
    kind: 'Dienst',
    section: 'Search',
    status: 'te_lezen',
    removedAt: null,
    score,
    data: score === null ? null : leesData({ pad: `/${id}`, score, praktijk: true }),
    spelling: null,
    ...extra,
  }
}

test('stand: alleen pagina’s met een score die nog op de site staan', () => {
  const rijen = [
    rij('a', 50, { data: leesData({ ...voorbeeld, score: 50 }), spelling: 3 }),
    rij('b', 90, { spelling: 0 }),
    rij('c', 70, { section: 'Kennisbank' }),
    rij('hub', null),
    rij('weg', 10, { removedAt: new Date() }),
  ]
  const s = telKwaliteit(rijen)
  assert.equal(s.metScore, 3)
  assert.equal(s.gemiddelde, 70)
  assert.equal(s.onder60, 1)
  assert.equal(s.zonderPraktijk, 1)
  assert.equal(s.metTaalfouten, 1)
  assert.equal(s.metSpellingfouten, 1)
  assert.equal(s.nietGecontroleerd, 1)
  assert.deepEqual(s.perOnderdeel, [
    { onderdeel: 'Kennisbank', paginas: 1, gemiddelde: 70 },
    { onderdeel: 'Search', paginas: 2, gemiddelde: 70 },
  ])
  assert.equal(telKwaliteit([]).gemiddelde, null)
})

test('filters: standaard laagste score eerst, zonder hubs en verwijderde pagina’s', () => {
  const rijen = [rij('b', 80), rij('a', 80), rij('c', 40, { spelling: 2, status: 'aanpassen' }), rij('hub', null), rij('weg', 5, { removedAt: new Date() })]
  assert.deepEqual(filterKwaliteit(rijen, {}).map((r) => r.id), ['c', 'a', 'b'])
  assert.deepEqual(filterKwaliteit(rijen, { sorteer: 'hoogste' }).map((r) => r.id), ['a', 'b', 'c'])
  assert.deepEqual(filterKwaliteit(rijen, { sorteer: 'onzin' }).map((r) => r.id), ['c', 'a', 'b'])
  assert.deepEqual(filterKwaliteit(rijen, { spelling: true }).map((r) => r.id), ['c'])
  assert.deepEqual(filterKwaliteit(rijen, { status: 'aanpassen' }).map((r) => r.id), ['c'])
  assert.deepEqual(filterKwaliteit(rijen, { onderdeel: 'Kennisbank' }), [])
  assert.deepEqual(filterKwaliteit(rijen, { soort: 'Dienst', q: 'pagina b' }).map((r) => r.id), ['b'])
})

/* ------------------------------- Opknippen ------------------------------- */

test('knippen: een korte tekst blijft één stuk, een lege tekst geen', () => {
  assert.deepEqual(knipTekst('Een korte zin.'), [{ begin: 0, tekst: 'Een korte zin.' }])
  assert.deepEqual(knipTekst(''), [])
})

test('knippen: stukken blijven onder de grens en samen precies de tekst', () => {
  const alinea = 'Dit is een zin over zoekmachines en advertenties. Nog een zin met een é en een ë erin! '.repeat(40)
  const tekst = Array.from({ length: 12 }, () => alinea).join('\n\n')
  const stukken = knipTekst(tekst)
  assert.ok(stukken.length > 1)
  for (const s of stukken) assert.ok(verzendGrootte(s.tekst) <= MAX_STUK, `stuk van ${verzendGrootte(s.tekst)}`)
  assert.equal(stukken.map((s) => s.tekst).join(''), tekst)
  for (const s of stukken) assert.equal(tekst.slice(s.begin, s.begin + s.tekst.length), s.tekst, 'het begin klopt')
  // Bij voorkeur tussen alinea's: elk stuk behalve het laatste eindigt met een witregel.
  for (const s of stukken.slice(0, -1)) assert.match(s.tekst, /\n\n$/)
})

test('knippen: zonder alinea’s tussen zinnen, en zonder spaties op tekens', () => {
  const zinnen = 'Korte zin hier. '.repeat(50)
  const stukken = knipTekst(zinnen, 100)
  for (const s of stukken) assert.ok(verzendGrootte(s.tekst) <= 100)
  assert.equal(stukken.map((s) => s.tekst).join(''), zinnen)
  for (const s of stukken.slice(0, -1)) assert.match(s.tekst, /\. $/)
  const woord = 'x'.repeat(250)
  const delen = knipTekst(woord, 100)
  assert.deepEqual(delen.map((d) => d.tekst.length), [100, 100, 50])
})

test('de grens telt zoals het verstuurd wordt: een é telt zwaarder dan een e', () => {
  assert.equal(verzendGrootte('e'), 1)
  assert.equal(verzendGrootte('é'), 6)
  assert.equal(verzendGrootte('a b'), 3)
})

/* ---------------------------- Uitzonderingen ---------------------------- */

test('uitzonderingen: alleen hele woorden, hoofdletters maken niet uit', () => {
  const tekst = 'James Robinson uit Hulsberg meet ROAS in ga4. Robinsonnetje niet.'
  const b = uitzonderingBereiken(tekst)
  const gevonden = b.map(([s, e]) => tekst.slice(s, e))
  assert.ok(gevonden.includes('James Robinson'))
  assert.ok(gevonden.includes('Hulsberg'))
  assert.ok(gevonden.includes('ROAS'))
  assert.ok(gevonden.includes('ga4'))
  assert.ok(!gevonden.some((g) => g.startsWith('Robinsonnetje')))
})

test('uitzonderingen: de lijst is makkelijk uit te breiden en bevat de vaste termen', () => {
  for (const t of ['James Robinson', 'Hulsberg', 'Engine', 'ROAS', 'GA4', 'GEO', 'CRO', 'SEO', 'Ahrefs', 'ClickUp']) assert.ok(UITZONDERINGEN.includes(t), t)
  assert.deepEqual(uitzonderingBereiken('Wij werken met Zapier.', ['Zapier']), [[15, 21]])
})

test('fouten binnen een merk- of vakterm tellen niet, andere wel', () => {
  const stuk = 'Bij James Robinson verhogen we de ROAS en de omzett.'
  const matches = [
    { offset: stuk.indexOf('Robinson'), length: 8, message: 'Mogelijke spelfout', rule: { id: 'MORFOLOGIK_RULE_NL_NL' } },
    { offset: stuk.indexOf('ROAS'), length: 4, message: 'Mogelijke spelfout', rule: { id: 'MORFOLOGIK_RULE_NL_NL' } },
    {
      offset: stuk.indexOf('omzett'),
      length: 6,
      message: 'Mogelijke spelfout gevonden.',
      replacements: [{ value: 'omzet' }, { value: 'omzette' }],
      context: { text: '...de ROAS en de omzett.', offset: 17, length: 6 },
      rule: { id: 'MORFOLOGIK_RULE_NL_NL', category: { name: 'Spelling' } },
    },
  ]
  const fouten = naarSpellingFouten(stuk, matches)
  assert.equal(fouten.length, 1)
  assert.deepEqual(fouten[0], {
    bericht: 'Mogelijke spelfout gevonden.',
    context: { tekst: '...de ROAS en de omzett.', begin: 17, lengte: 6 },
    fragment: 'omzett',
    voorstellen: ['omzet', 'omzette'],
    regel: 'MORFOLOGIK_RULE_NL_NL',
    categorie: 'Spelling',
  })
})

test('een fout die over een uitzondering heen gaat, telt wel', () => {
  const stuk = 'Robinson James Robinson'
  const fouten = naarSpellingFouten(stuk, [{ offset: 0, length: 14, message: 'Herhaling' }])
  assert.equal(fouten.length, 1)
  assert.equal(fouten[0]!.regel, 'ONBEKEND')
  assert.equal(fouten[0]!.fragment, 'Robinson James')
})

/* ------------------------------ LanguageTool ------------------------------ */

test('antwoord van LanguageTool: zonder matches-lijst is het een fout', () => {
  assert.deepEqual(leesLtAntwoord({ matches: [] }), [])
  assert.throws(() => leesLtAntwoord({ error: 'x' }), NalezenFout)
  assert.throws(() => leesLtAntwoord({ matches: [{ offset: -1, length: 2 }] }), NalezenFout)
})

test('pauze: gratis minstens drie seconden en langer na een groot stuk, betaald korter', () => {
  assert.equal(pauzeNa(100, false), 3100)
  assert.equal(pauzeNa(18_000, false), 14_400)
  assert.equal(pauzeNa(18_000, true), 500)
})

test('instellingen: standaard de gratis API, betaald alleen met naam én sleutel', () => {
  assert.deepEqual(ltInstellingen({}), { basis: 'https://api.languagetool.org', gebruiker: null, sleutel: null, betaald: false })
  assert.equal(ltInstellingen({ LANGUAGETOOL_USERNAME: 'jim@example.com' }).betaald, false)
  const b = ltInstellingen({ LANGUAGETOOL_URL: 'https://lt.example.com/', LANGUAGETOOL_USERNAME: 'jim@example.com', LANGUAGETOOL_API_KEY: 'geheim' })
  assert.deepEqual(b, { basis: 'https://lt.example.com', gebruiker: 'jim@example.com', sleutel: 'geheim', betaald: true })
})

type Verzoek = { url: string; body: URLSearchParams }

function nepFetch(antwoorden: ((v: Verzoek) => Response)[]) {
  const verzoeken: Verzoek[] = []
  const f = (async (url: string | URL | Request, init?: RequestInit) => {
    const v = { url: String(url), body: new URLSearchParams(String(init?.body ?? '')) }
    verzoeken.push(v)
    const a = antwoorden[Math.min(verzoeken.length - 1, antwoorden.length - 1)]!
    return a(v)
  }) as typeof fetch
  return { f, verzoeken }
}

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } })

test('controle: stuurt de tekst als nl naar /v2/check en leest de fouten', async () => {
  const tekst = 'James Robinson helpt met de omzett.'
  const { f, verzoeken } = nepFetch([
    () =>
      json({
        matches: [
          { offset: 6, length: 8, message: 'Spelfout', rule: { id: 'MORFOLOGIK_RULE_NL_NL' } },
          { offset: 28, length: 6, message: 'Spelfout', replacements: [{ value: 'omzet' }], rule: { id: 'MORFOLOGIK_RULE_NL_NL' } },
        ],
      }),
  ])
  const wachten: number[] = []
  const c = maakControle({ fetch: f, wacht: async (ms) => void wachten.push(ms), env: {} })
  const fouten = await c.controleer(tekst)
  assert.equal(verzoeken.length, 1)
  assert.equal(verzoeken[0]!.url, 'https://api.languagetool.org/v2/check')
  assert.equal(verzoeken[0]!.body.get('language'), 'nl')
  assert.equal(verzoeken[0]!.body.get('text'), tekst)
  assert.equal(verzoeken[0]!.body.get('apiKey'), null, 'gratis: geen sleutel')
  assert.deepEqual(wachten, [], 'het eerste verzoek wacht niet')
  assert.equal(fouten.length, 1)
  assert.equal(fouten[0]!.fragment, 'omzett')
  assert.deepEqual(fouten[0]!.voorstellen, ['omzet'])
})

test('controle: een lange tekst gaat in stukken, met een pauze ertussen', async () => {
  const alinea = `${'Een gewone zin zonder fouten. '.repeat(300)}\n\n`
  const tekst = alinea.repeat(3)
  const { f, verzoeken } = nepFetch([() => json({ matches: [{ offset: 0, length: 3, message: 'Test', rule: { id: 'X' } }] })])
  const wachten: number[] = []
  const c = maakControle({ fetch: f, wacht: async (ms) => void wachten.push(ms), env: {} })
  const fouten = await c.controleer(tekst)
  assert.ok(verzoeken.length >= 2)
  for (const v of verzoeken) assert.ok(verzendGrootte(v.body.get('text')!) <= MAX_STUK)
  assert.equal(verzoeken.map((v) => v.body.get('text')).join(''), tekst)
  assert.equal(wachten.length, verzoeken.length - 1, 'tussen elk verzoek een pauze')
  for (const ms of wachten) assert.ok(ms >= 3000, `pauze van ${ms} ms`)
  assert.equal(fouten.length, verzoeken.length, 'een fout per stuk')
})

test('controle: met naam en sleutel gaan die mee naar de betaalde API', async () => {
  const { f, verzoeken } = nepFetch([() => json({ matches: [] })])
  const c = maakControle({ fetch: f, wacht: async () => {}, env: { LANGUAGETOOL_USERNAME: 'jim@example.com', LANGUAGETOOL_API_KEY: 'geheim' } })
  assert.equal(c.betaald, true)
  assert.deepEqual(await c.controleer('Goed.'), [])
  assert.equal(verzoeken[0]!.body.get('username'), 'jim@example.com')
  assert.equal(verzoeken[0]!.body.get('apiKey'), 'geheim')
})

test('controle: te veel verzoeken, een foute sleutel of een vreemd antwoord geven een duidelijke melding', async () => {
  const geval = async (r: Response) => maakControle({ fetch: nepFetch([() => r]).f, wacht: async () => {}, env: {} }).controleer('Tekst.')
  await assert.rejects(geval(new Response('', { status: 429 })), /even te wachten/)
  await assert.rejects(geval(new Response('', { status: 403 })), /weigerde de sleutel/)
  await assert.rejects(geval(new Response('', { status: 500 })), /HTTP 500/)
  await assert.rejects(geval(new Response('<html>', { status: 200 })), /niet begrijpen/)
  const kapot = (async () => {
    throw new Error('netwerk')
  }) as typeof fetch
  await assert.rejects(maakControle({ fetch: kapot, wacht: async () => {}, env: {} }).controleer('Tekst.'), /geen antwoord/)
})

test('controle: een tekst van alleen witruimte stuurt niets', async () => {
  const { f, verzoeken } = nepFetch([() => json({ matches: [] })])
  assert.deepEqual(await maakControle({ fetch: f, wacht: async () => {}, env: {} }).controleer('   \n\n  '), [])
  assert.equal(verzoeken.length, 0)
})
