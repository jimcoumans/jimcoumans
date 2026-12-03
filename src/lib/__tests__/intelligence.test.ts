/**
 * Tests voor Intelligence, zonder database of netwerk. Wat vast moet liggen:
 * - concurrenten: splitsen op regels, komma's en puntkomma's, opschonen en ontdubbelen;
 * - een naam uit een domein en een website met https ervoor;
 * - wie een klantaccount krijgt: nooit een collega, een geblokkeerd account of
 *   een klant van een ander bedrijf;
 * - automatisch uitnodigen staat standaard aan en is uit te zetten;
 * - de uitnodiging en de bronnen: je/jij, geen Ahrefs, en [in te vullen] zolang
 *   het adres niet in Netlify staat.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  IN_TE_VULLEN,
  KLANT_BRONNEN,
  MAX_CONCURRENTEN,
  autoUitnodigen,
  besluitGebruiker,
  bronUitleg,
  merknamenVoor,
  naamUitDomein,
  splitsConcurrenten,
  teamRegels,
  toegangGegevens,
  uitnodigingTekst,
  voornaamVan,
  websiteUrl,
} from '../marketing/intelligence-regels'
import { mailAfgerond } from '../marketing/aanvragen-regels'

test('concurrenten: één per regel, met komma of puntkomma, opgeschoond en zonder dubbele', () => {
  assert.deepEqual(splitsConcurrenten('Bakker Jansen\nde Molen, Hotel Zuid ;  hotel zuid\n\n- Café Centraal\n2. Brasserie Noord\n• De Kroon'), [
    'Bakker Jansen',
    'de Molen',
    'Hotel Zuid',
    'Café Centraal',
    'Brasserie Noord',
    'De Kroon',
  ])
  assert.deepEqual(splitsConcurrenten('  Twee   spaties  \r\n'), ['Twee spaties'])
  assert.deepEqual(splitsConcurrenten(['Een, Twee', 'twee', 3]), ['Een', 'Twee'])
  assert.deepEqual(splitsConcurrenten(''), [])
  assert.deepEqual(splitsConcurrenten(null), [])
  assert.deepEqual(splitsConcurrenten(' - \n , ; ...'), [])
  const veel = Array.from({ length: 50 }, (_, i) => `Bedrijf ${i}`).join('\n')
  assert.equal(splitsConcurrenten(veel).length, MAX_CONCURRENTEN)
  assert.ok(splitsConcurrenten('x'.repeat(500))[0]!.length <= 120)
})

test('naam uit een domein, website met https', () => {
  assert.equal(naamUitDomein('bakkerij-jansen.nl'), 'Bakkerij Jansen')
  assert.equal(naamUitDomein('www.hotelzuid.nl'), 'Hotelzuid')
  assert.equal(naamUitDomein('voorbeeld.co.uk'), 'Voorbeeld')
  assert.equal(naamUitDomein('shop.voorbeeld.nl'), 'Voorbeeld')
  assert.equal(naamUitDomein(null), null)
  assert.equal(naamUitDomein('localhost'), null)

  assert.equal(websiteUrl('hotelzuid.nl'), 'https://hotelzuid.nl')
  assert.equal(websiteUrl('http://www.hotelzuid.nl/kamers'), 'http://www.hotelzuid.nl/kamers')
  assert.equal(websiteUrl('geen website'), null)
  assert.equal(websiteUrl('nee'), null)
  assert.equal(websiteUrl(''), null)

  assert.deepEqual(merknamenVoor('Hotel Zuid', 'hotelzuid.nl'), ['Hotel Zuid', 'hotelzuid.nl'])
  assert.deepEqual(merknamenVoor('jan@hotelzuid.nl', null), [])
  assert.deepEqual(merknamenVoor('x.nl', 'X.nl'), ['x.nl'])

  // Andere namen uit de intake: regels, komma's en puntkomma's; geen dubbelingen, geen losse letters.
  assert.deepEqual(
    merknamenVoor('Rutten x Welling Advocaten', 'ruttenwelling.nl', 'Rutten Welling, Rutten & Welling;\nrutten welling\nR'),
    ['Rutten x Welling Advocaten', 'ruttenwelling.nl', 'Rutten Welling', 'Rutten & Welling'],
  )
  assert.deepEqual(merknamenVoor('Hotel Zuid', null, ['geen tekst']), ['Hotel Zuid'])
})

test('klantaccount: een collega, een geblokkeerd account en een ander bedrijf worden niet geraakt', () => {
  const org = '11111111-1111-1111-1111-111111111111'
  const ander = '22222222-2222-2222-2222-222222222222'
  assert.deepEqual(besluitGebruiker(null, org), { actie: 'nieuw' })
  assert.deepEqual(besluitGebruiker({ role: 'client', organizationId: org, disabledAt: null }, org), { actie: 'hergebruik' })
  assert.deepEqual(besluitGebruiker({ role: 'client', organizationId: null, disabledAt: null }, org), { actie: 'koppel' })
  for (const role of ['staff', 'admin']) {
    const b = besluitGebruiker({ role, organizationId: null, disabledAt: null }, org)
    assert.equal(b.actie, 'niet')
    assert.match((b as { waarschuwing: string }).waarschuwing, /collega/)
  }
  assert.equal(besluitGebruiker({ role: 'client', organizationId: ander, disabledAt: null }, org).actie, 'niet')
  assert.equal(besluitGebruiker({ role: 'client', organizationId: org, disabledAt: new Date() }, org).actie, 'niet')
})

test('automatisch uitnodigen staat standaard aan', () => {
  assert.equal(autoUitnodigen(undefined), true)
  assert.equal(autoUitnodigen(''), true)
  assert.equal(autoUitnodigen('aan'), true)
  for (const uit of ['uit', 'UIT', '0', 'false', 'nee', 'off']) assert.equal(autoUitnodigen(uit), false, uit)
})

test('de uitnodiging: je/jij, met de link, hoe lang hij werkt en waar je een nieuwe vraagt', () => {
  const u = uitnodigingTekst({ voornaam: voornaamVan('Piet Jansen'), loginUrl: 'https://portal.test/auth/verify?token=abc', loginPagina: 'https://portal.test/login', geldigDagen: 3 })
  assert.match(u.tekst, /^Hoi Piet,/)
  assert.match(u.tekst, /https:\/\/portal\.test\/auth\/verify\?token=abc/)
  assert.match(u.tekst, /3 dagen/)
  assert.match(u.tekst, /https:\/\/portal\.test\/login/)
  assert.match(u.tekst, /binnen één werkdag/i)
  assert.ok(!/[—–]/.test(u.tekst), 'geen gedachtestreepjes')
  assert.match(uitnodigingTekst({ voornaam: voornaamVan(null), loginUrl: 'x', loginPagina: 'y', geldigDagen: 3 }).tekst, /^Hoi,/)
  assert.equal(voornaamVan('jan@x.nl'), null)
})

test('bronnen: geen Ahrefs, en [in te vullen] tot het adres in Netlify staat', () => {
  assert.ok(!(KLANT_BRONNEN as readonly string[]).includes('ahrefs'))
  const zonder = bronUitleg(toegangGegevens({}))
  assert.deepEqual(zonder.map((b) => b.bron), [...KLANT_BRONNEN])
  assert.ok(zonder.find((b) => b.bron === 'ga4')!.hoe.includes(IN_TE_VULLEN))
  const met = bronUitleg(toegangGegevens({ INTELLIGENCE_TOEGANG_EMAIL: 'meekijken@jr.test', INTELLIGENCE_META_BUSINESS_ID: '123' }))
  assert.ok(met.find((b) => b.bron === 'search_console')!.hoe.includes('meekijken@jr.test'))
  assert.ok(met.find((b) => b.bron === 'meta_ads')!.hoe.includes('123'))
  for (const b of met) assert.ok(!/[—–]/.test(b.hoe + b.levert), b.bron)
})

test('de mail aan het team krijgt de koppeling erbij', () => {
  const regels = teamRegels(
    { organisatie: { id: 'o', naam: 'Hotel Zuid', slug: 'hotel-zuid', nieuw: true }, concurrenten: { nieuw: ['De Kroon'], totaal: 1 }, meetsetId: 's', gebruiker: 'nieuw', waarschuwingen: ['Pas op'] },
    { status: 'verstuurd' },
    'https://portal.test',
  )
  const mail = mailAfgerond({ id: 'a', soort: 'intelligence', email: 'jan@x.nl', bron: null, utm: null, antwoorden: {}, stap: 3 }, null, regels)
  assert.match(mail.tekst, /https:\/\/portal\.test\/beheer\/klanten\/hotel-zuid/)
  assert.match(mail.tekst, /De Kroon/)
  assert.match(mail.tekst, /Uitnodiging met inloglink verstuurd/)
  assert.match(mail.tekst, /Let op: Pas op/)
  assert.match(teamRegels(null, null, null, 'kapot').join('\n'), /Stuur portaaltoegang/)
})
