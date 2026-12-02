/**
 * Tests voor de aanvragen van jamesrobinson.nl en "Uit de praktijk", zonder
 * database of netwerk. Wat vast moet liggen:
 * - alleen de website met het geheim komt binnen (Bearer), zonder geheim niemand;
 * - een start heeft een geldige soort en een geldig mailadres, het lokvakje telt;
 * - antwoorden zijn vrij, maar met grenzen (20 KB samen, 2000 tekens per tekst);
 * - samenvoegen overschrijft wat meekomt en laat de rest staan, de stap gaat niet terug,
 *   afgerond blijft afgerond en "net afgerond" komt maar één keer;
 * - de sleutel: willekeurig, alleen de hash wordt bewaard, een andere sleutel past niet;
 * - hergebruik alleen binnen 24 uur, zelfde mailadres en soort, open en niet afgerond;
 * - de openbare praktijk-API geeft pad, tekst, naam en moment, nooit een mailadres.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  AanvraagFout,
  MAX_ANTWOORDEN_BYTES,
  MAX_TEKST,
  crmGegevens,
  domeinVan,
  hashSleutel,
  leesAanvulling,
  leesAntwoorden,
  leesBron,
  leesStart,
  leesUtm,
  magHergebruiken,
  mailAfgerond,
  mailGestart,
  maakSleutel,
  sleutelKlopt,
  voegSamen,
} from '../marketing/aanvragen-regels'
import { naarPraktijkLijst } from '../marketing/nalezen-regels'
import { websiteMagSchrijven } from '../publiek/ingang'

const ID = '7d3f4c1e-9a2b-4c5d-8e6f-0a1b2c3d4e5f'

test('alleen met het geheim als Bearer komt de website binnen', () => {
  const oud = process.env.SOLLICITATIE_SECRET
  try {
    const req = (kop?: string, url = 'https://portaal.test/api/aanvraag') =>
      new Request(url, { method: 'POST', headers: kop ? { authorization: kop } : {} })
    process.env.SOLLICITATIE_SECRET = 'geheim-van-minstens-16-tekens'
    assert.equal(websiteMagSchrijven(req('Bearer geheim-van-minstens-16-tekens')), true)
    assert.equal(websiteMagSchrijven(req('Bearer fout')), false)
    assert.equal(websiteMagSchrijven(req()), false)
    // In de URL alleen waar dat uitdrukkelijk mag (de oude sollicitatie-webhook).
    const metUrl = req(undefined, 'https://portaal.test/api/aanvraag?sleutel=geheim-van-minstens-16-tekens')
    assert.equal(websiteMagSchrijven(metUrl), false)
    assert.equal(websiteMagSchrijven(metUrl, { ookInUrl: true }), true)
    // Te kort of geen geheim: dicht, ook als de afzender hetzelfde stuurt.
    process.env.SOLLICITATIE_SECRET = 'kort'
    assert.equal(websiteMagSchrijven(req('Bearer kort')), false)
    delete process.env.SOLLICITATIE_SECRET
    assert.equal(websiteMagSchrijven(req('Bearer ')), false)
  } finally {
    if (oud === undefined) delete process.env.SOLLICITATIE_SECRET
    else process.env.SOLLICITATIE_SECRET = oud
  }
})

test('een start heeft een soort en een geldig mailadres', () => {
  const s = leesStart({ soort: 'past_het', email: '  Jan@Voorbeeld.NL ', bron: '/past-het-bij-ons', utm: { utm_source: 'google', leeg: '', getal: 3 } })
  assert.deepEqual(s, { soort: 'past_het', email: 'jan@voorbeeld.nl', bron: '/past-het-bij-ons', utm: { utm_source: 'google' }, lijktBot: false })
  assert.equal(leesStart({ soort: 'intelligence', email: 'a@b.nl' }).bron, null)
  assert.throws(() => leesStart({ soort: 'iets', email: 'a@b.nl' }), AanvraagFout)
  assert.throws(() => leesStart({ soort: 'past_het', email: 'geen-mail' }), AanvraagFout)
  assert.throws(() => leesStart({ soort: 'past_het' }), AanvraagFout)
  assert.throws(() => leesStart(null), AanvraagFout)
  assert.throws(() => leesStart([1]), AanvraagFout)
  // Het lokvakje: gevuld is een bot, leeg niet.
  assert.equal(leesStart({ soort: 'past_het', email: 'a@b.nl', website: 'http://spam' }).lijktBot, true)
  assert.equal(leesStart({ soort: 'past_het', email: 'a@b.nl', website: '' }).lijktBot, false)
})

test('bron is een pad op de site, utm is begrensd', () => {
  assert.equal(leesBron('/intelligence'), '/intelligence')
  assert.equal(leesBron('https://jamesrobinson.nl/x'), null)
  assert.equal(leesBron('//elders.nl'), null)
  assert.equal(leesBron('/met spatie'), null)
  assert.equal(leesBron(12), null)
  assert.equal(leesUtm('utm_source=x'), null)
  assert.equal(leesUtm({}), null)
  const veel = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`k${i}`, 'x'.repeat(400)]))
  const u = leesUtm(veel)!
  assert.equal(Object.keys(u).length, 20)
  assert.equal(u.k0!.length, 300)
})

test('antwoorden: vrije sleutels, maar met grenzen', () => {
  assert.deepEqual(leesAntwoorden({ bedrijf: ' Hotel X ', budget: 2500, akkoord: true, kanalen: ['Google', 'Meta'], leeg: null }), {
    bedrijf: 'Hotel X',
    budget: 2500,
    akkoord: true,
    kanalen: ['Google', 'Meta'],
    leeg: null,
  })
  assert.deepEqual(leesAntwoorden(undefined), {})
  assert.doesNotThrow(() => leesAntwoorden({ toelichting: 'x'.repeat(MAX_TEKST) }))
  assert.throws(() => leesAntwoorden({ toelichting: 'x'.repeat(MAX_TEKST + 1) }), /te lang/)
  assert.throws(() => leesAntwoorden({ kanalen: ['x'.repeat(MAX_TEKST + 1)] }), /te lang/)
  assert.throws(() => leesAntwoorden({ genest: { a: 1 } }), AanvraagFout)
  assert.throws(() => leesAntwoorden({ getal: Number.NaN }), AanvraagFout)
  assert.throws(() => leesAntwoorden({ '': 'x' }), AanvraagFout)
  assert.throws(() => leesAntwoorden(['x']), AanvraagFout)
  // Samen hooguit 20 KB: elf teksten van 2000 tekens is te veel.
  const groot = Object.fromEntries(Array.from({ length: 11 }, (_, i) => [`v${i}`, 'x'.repeat(MAX_TEKST)]))
  assert.throws(() => leesAntwoorden(groot), /20 KB/)
})

test('een aanvulling heeft id, sleutel en stap', () => {
  const a = leesAanvulling({ id: ID, sleutel: 'abc', antwoorden: { naam: 'Jan' }, stap: 2 })
  assert.deepEqual(a, { id: ID, sleutel: 'abc', antwoorden: { naam: 'Jan' }, stap: 2, afgerond: false })
  assert.equal(leesAanvulling({ id: ID, sleutel: 'abc', antwoorden: {}, stap: 5, afgerond: true }).afgerond, true)
  assert.throws(() => leesAanvulling({ id: 'geen-uuid', sleutel: 'abc', stap: 1 }), /id/)
  assert.throws(() => leesAanvulling({ id: ID, sleutel: '', stap: 1 }), /sleutel/)
  assert.throws(() => leesAanvulling({ id: ID, sleutel: 'abc', stap: -1 }), /stap/)
  assert.throws(() => leesAanvulling({ id: ID, sleutel: 'abc', stap: 1.5 }), /stap/)
  assert.throws(() => leesAanvulling({ id: ID, sleutel: 'abc', stap: '2' }), /stap/)
  assert.throws(() => leesAanvulling({ id: ID, sleutel: 'abc', stap: 1, afgerond: 'ja' }), /Afgerond/)
})

test('samenvoegen: overschrijven wat meekomt, de rest blijft, de stap gaat niet terug', () => {
  const huidig = { antwoorden: { naam: 'Jan', bedrijf: 'Oud' }, stap: 3, afgerond: false }
  const s = voegSamen(huidig, { antwoorden: { bedrijf: 'Nieuw', budget: 1000 }, stap: 2, afgerond: false })
  assert.deepEqual(s.antwoorden, { naam: 'Jan', bedrijf: 'Nieuw', budget: 1000 })
  assert.equal(s.stap, 3)
  assert.equal(s.afgerond, false)
  assert.equal(s.netAfgerond, false)
  // Het origineel blijft onaangeroerd.
  assert.deepEqual(huidig.antwoorden, { naam: 'Jan', bedrijf: 'Oud' })

  const af = voegSamen(huidig, { antwoorden: {}, stap: 6, afgerond: true })
  assert.equal(af.stap, 6)
  assert.equal(af.netAfgerond, true)
  // Nog een aanvulling na afronden: blijft afgerond, maar de mail gaat niet nog eens.
  const daarna = voegSamen({ antwoorden: af.antwoorden, stap: af.stap, afgerond: true }, { antwoorden: { extra: 'x' }, stap: 6, afgerond: false })
  assert.equal(daarna.afgerond, true)
  assert.equal(daarna.netAfgerond, false)
})

test('samenvoegen bewaakt de 20 KB over alle antwoorden samen', () => {
  const tien = Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`v${i}`, 'x'.repeat(MAX_TEKST)]))
  const s = voegSamen({ antwoorden: tien, stap: 1, afgerond: false }, { antwoorden: { w: 'x'.repeat(MAX_TEKST) }, stap: 2, afgerond: false })
  assert.ok(JSON.stringify(s.antwoorden).length <= MAX_ANTWOORDEN_BYTES)
  assert.throws(
    () => voegSamen({ antwoorden: s.antwoorden, stap: 2, afgerond: false }, { antwoorden: { y: 'x'.repeat(MAX_TEKST) }, stap: 3, afgerond: false }),
    /20 KB/,
  )
})

test('de sleutel: willekeurig, alleen de hash wordt bewaard, een andere past niet', () => {
  const a = maakSleutel()
  const b = maakSleutel()
  assert.notEqual(a, b)
  assert.ok(a.length >= 40)
  const hash = hashSleutel(a)
  assert.match(hash, /^[0-9a-f]{64}$/)
  assert.ok(!hash.includes(a))
  assert.equal(sleutelKlopt(a, hash), true)
  assert.equal(sleutelKlopt(b, hash), false)
  assert.equal(sleutelKlopt('', hash), false)
  assert.equal(sleutelKlopt(a, null), false)
  assert.equal(sleutelKlopt(a, 'niet-hex'), false)
})

test('hergebruik alleen binnen 24 uur, zelfde mailadres en soort, open en niet afgerond', () => {
  const nu = new Date('2026-12-01T12:00:00Z')
  const uurGeleden = new Date(nu.getTime() - 60 * 60 * 1000)
  const basis = { soort: 'past_het', email: 'jan@voorbeeld.nl', afgerond: false, status: 'nieuw', createdAt: uurGeleden }
  const start = { soort: 'past_het', email: 'Jan@Voorbeeld.nl' }
  assert.equal(magHergebruiken(basis, start, nu), true)
  assert.equal(magHergebruiken({ ...basis, createdAt: new Date(nu.getTime() - 24 * 60 * 60 * 1000) }, start, nu), false)
  assert.equal(magHergebruiken({ ...basis, createdAt: new Date(nu.getTime() - 23.9 * 60 * 60 * 1000) }, start, nu), true)
  assert.equal(magHergebruiken({ ...basis, afgerond: true }, start, nu), false)
  assert.equal(magHergebruiken({ ...basis, status: 'in_behandeling' }, start, nu), false)
  assert.equal(magHergebruiken(basis, { ...start, soort: 'intelligence' }, nu), false)
  assert.equal(magHergebruiken(basis, { ...start, email: 'piet@voorbeeld.nl' }, nu), false)
})

test('de mails noemen de soort en het mailadres, de tweede alle antwoorden', () => {
  const a = { id: ID, soort: 'intelligence' as const, email: 'jan@voorbeeld.nl', bron: '/intelligence', utm: { utm_source: 'linkedin' }, antwoorden: { bedrijfsnaam: 'Hotel X', kanalen: ['Google', 'Meta'], akkoord: true }, stap: 4 }
  const g = mailGestart(a, 'https://portaal.test/beheer/marketing/website/aanvragen')
  assert.match(g.onderwerp, /^Nieuwe aanvraag gestart: Intelligence/)
  assert.match(g.tekst, /jan@voorbeeld\.nl/)
  assert.match(g.tekst, /Begonnen op: \/intelligence/)
  assert.match(g.tekst, /utm_source=linkedin/)
  const af = mailAfgerond(a, null)
  assert.match(af.onderwerp, /Hotel X/)
  assert.match(af.tekst, /bedrijfsnaam: Hotel X/)
  assert.match(af.tekst, /kanalen: Google, Meta/)
  assert.match(af.tekst, /akkoord: ja/)
  assert.doesNotMatch(af.tekst, /In het portaal/)
})

test('CRM-gegevens uit de antwoorden, onder de gangbare namen', () => {
  assert.deepEqual(crmGegevens({ Bedrijfsnaam: 'Hotel X', website: 'hotelx.nl', voornaam: 'Jan', achternaam: 'de Vries', telefoon: '0612345678' }, 'jan@x.nl'), {
    bedrijf: 'Hotel X',
    website: 'hotelx.nl',
    naam: 'Jan de Vries',
    telefoon: '0612345678',
    email: 'jan@x.nl',
  })
  assert.deepEqual(crmGegevens({}, 'jan@x.nl'), { bedrijf: null, website: null, naam: null, telefoon: null, email: 'jan@x.nl' })
  assert.equal(domeinVan('https://www.HotelX.nl/over-ons'), 'hotelx.nl')
  assert.equal(domeinVan('hotelx.nl'), 'hotelx.nl')
  assert.equal(domeinVan('geen domein'), null)
  assert.equal(domeinVan(null), null)
})

test('de praktijk-API: pad, tekst, naam en moment; niets van verwijderde of lege pagina’s', () => {
  const op = new Date('2026-11-30T10:00:00Z')
  const lijst = naarPraktijkLijst([
    { path: '/kennisbank/roas', practiceText: '  Zoals een kassabon.  ', practiceUpdatedAt: op, removedAt: null, door: 'Jim' },
    { path: '/kennisbank/cpc', practiceText: '   ', practiceUpdatedAt: op, removedAt: null, door: 'Jim' },
    { path: '/kennisbank/weg', practiceText: 'Oud', practiceUpdatedAt: op, removedAt: op, door: 'Jim' },
    { path: '/kennisbank/ctr', practiceText: 'Als een etalage.', practiceUpdatedAt: op, removedAt: null, door: 'jim@jamesrobinson.nl' },
    { path: '/kennisbank/geen', practiceText: null, practiceUpdatedAt: null, removedAt: null, door: null },
  ])
  assert.deepEqual(lijst, [
    { pad: '/kennisbank/ctr', tekst: 'Als een etalage.', door: null, op: op.toISOString() },
    { pad: '/kennisbank/roas', tekst: 'Zoals een kassabon.', door: 'Jim', op: op.toISOString() },
  ])
  for (const p of lijst) assert.deepEqual(Object.keys(p).sort(), ['door', 'op', 'pad', 'tekst'])
})

test('vraagNaam: leesbare namen, ook voor "Iets anders" en onbekende sleutels', async () => {
  const { vraagNaam } = await import('../marketing/aanvragen-regels')
  assert.equal(vraagNaam('doelen'), 'Wil bereiken')
  assert.equal(vraagNaam('branche_anders'), 'Branche (anders)')
  assert.equal(vraagNaam('iets_nieuws'), 'Iets nieuws')
})
