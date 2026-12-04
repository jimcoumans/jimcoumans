import { test } from 'node:test'
import assert from 'node:assert/strict'
import { domein, kvkNummer, namenLijken, zoekBedrijf, type KoppelBedrijf, type KoppelContact } from '../moneybird/koppelen'

const bedrijf = (b: Partial<KoppelBedrijf> & { id: string; naam: string }): KoppelBedrijf => ({
  klantnummer: null, kvk: null, website: null, email: null, factuurEmail: null, postcode: null, contactEmails: [], ...b,
})
const contact = (c: Partial<KoppelContact> & { factuurnaam: string }): KoppelContact => ({
  klantnummer: null, kvk: null, email: null, postcode: null, ...c,
})

test('KvK, domein en naam worden opgeschoond', () => {
  assert.equal(kvkNummer('1234 5678'), '12345678')
  assert.equal(kvkNummer('1234'), null)
  assert.equal(domein('info@PubHenry.nl'), 'pubhenry.nl')
  assert.equal(domein('https://www.pubhenry.nl/menu'), 'pubhenry.nl')
  assert.equal(domein('jan@gmail.com'), null, 'gratis mailbox zegt niets')
  assert.ok(namenLijken('Pub Henry VIII', 'Pub Henry VIII B.V.'))
  assert.ok(namenLijken('Hotel Voncken', 'Voncken'), 'een eigen, lang woord is genoeg')
  assert.ok(!namenLijken('Hotel De Kroon', 'Hotel'), 'een kort algemeen woord niet')
  assert.ok(!namenLijken('Bergske Event', 'Kasteel Oost'))
})

test('klantnummer en KvK-nummer koppelen zelf; de naam doet dat nooit', () => {
  const crm = [
    bedrijf({ id: 'henry', naam: 'Pub Henry', klantnummer: '516' }),
    bedrijf({ id: 'bergske', naam: 'Het Bergske', kvk: '12345678' }),
    bedrijf({ id: 'movere', naam: 'Fysiotherapie Zuid', website: 'movere.nl' }),
  ]
  // Klantnummer gelijk, ook met voorloopnullen; een heel andere naam maakt niet uit.
  assert.deepEqual(zoekBedrijf(contact({ factuurnaam: 'Horeca BV', klantnummer: '0516' }), crm), { soort: 'zeker', organizationId: 'henry', reden: 'Klantnummer gelijk' })
  // KvK gelijk: Bergske Event is Het Bergske.
  assert.equal(zoekBedrijf(contact({ factuurnaam: 'Bergske Event', kvk: '12345678' }), crm).soort, 'zeker')
  // Klantnummer gelijk maar KvK tegenstrijdig: alleen een voorstel.
  const strijd = zoekBedrijf(contact({ factuurnaam: 'X', klantnummer: '516', kvk: '87654321' }), [bedrijf({ id: 'henry', naam: 'Pub Henry', klantnummer: '516', kvk: '11112222' })])
  assert.equal(strijd.soort, 'voorstel')
  // Domein van de website: voorstel.
  assert.deepEqual(zoekBedrijf(contact({ factuurnaam: 'Movere', email: 'admin@movere.nl' }), crm), { soort: 'voorstel', organizationId: 'movere', reden: 'Zelfde domein (movere.nl)' })
  // Alleen een naam die erop lijkt: voorstel, nooit zeker.
  assert.equal(zoekBedrijf(contact({ factuurnaam: 'Pub Henry B.V.' }), crm).soort, 'voorstel')
  // Niets: geen.
  assert.deepEqual(zoekBedrijf(contact({ factuurnaam: 'Bakkerij Smeets' }), crm), { soort: 'geen' })
})

test('een afgewezen voorstel komt niet terug', () => {
  const crm = [bedrijf({ id: 'henry', naam: 'Pub Henry' })]
  const c = contact({ factuurnaam: 'Pub Henry VIII' })
  assert.equal(zoekBedrijf(c, crm).soort, 'voorstel')
  assert.deepEqual(zoekBedrijf(c, crm, new Set(['henry'])), { soort: 'geen' })
})

test('e-mailadres van een contactpersoon, en twee bedrijven met hetzelfde signaal', () => {
  const crm = [
    bedrijf({ id: 'a', naam: 'Kasteel Oost', contactEmails: ['els@kasteeloost.nl'] }),
    bedrijf({ id: 'b', naam: 'Restaurant Oost', website: 'kasteeloost.nl' }),
    bedrijf({ id: 'c', naam: 'Brasserie Oost', website: 'kasteeloost.nl' }),
  ]
  assert.deepEqual(zoekBedrijf(contact({ factuurnaam: 'KO Exploitatie', email: 'ELS@kasteeloost.nl' }), crm), { soort: 'voorstel', organizationId: 'a', reden: 'E-mailadres van een contactpersoon' })
  // Domein bij twee bedrijven: geen keuze voor het team maken.
  assert.deepEqual(zoekBedrijf(contact({ factuurnaam: 'KO Exploitatie', email: 'boekhouding@kasteeloost.nl' }), crm.slice(1)), { soort: 'geen' })
})
