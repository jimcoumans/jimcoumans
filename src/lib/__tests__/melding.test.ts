/**
 * Tests voor de melding onder het hoofdmenu van jamesrobinson.nl, zonder
 * database of netwerk. Wat vast moet liggen:
 * - een soort met label heeft hooguit 45 tekens, zonder label hooguit 120;
 * - kleuren alleen uit de vaste lijst;
 * - een melding blijft binnen de grens van zijn soort, op één regel;
 * - een eigen label alleen bij een soort met label;
 * - een link is een pad op de site of een volledige http(s)-link;
 * - de site krijgt precies { soort, label, kleur, tekst, href, maxTekens },
 *   met het label al opgelost, of null als er niets (zichtbaar) aan staat.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  KLEUREN,
  MAX_MET_LABEL,
  MAX_ZONDER_LABEL,
  MeldingFout,
  controleerMeldingenBijSoort,
  isKleur,
  isZichtbaar,
  leesHref,
  leesMelding,
  leesSoort,
  maakSleutel,
  naarAmsterdamseTijd,
  naarPubliekeMelding,
  telTekens,
  vanAmsterdamseTijd,
} from '../marketing/melding-regels'

test('kleuren alleen uit de vaste lijst', () => {
  assert.deepEqual([...KLEUREN], ['blauw', 'rood', 'oranje', 'paars', 'groen', 'zwart'])
  assert.ok(isKleur('paars'))
  assert.ok(!isKleur('geel'))
  assert.ok(!isKleur('#FF0000'))
  assert.throws(() => leesSoort({ naam: 'X', kleur: 'geel' }), MeldingFout)
})

test('een soort met label: hooguit 45 tekens; zonder label: hooguit 120', () => {
  assert.deepEqual(leesSoort({ naam: ' Commercieel ', label: 'Nieuw', kleur: 'blauw', maxTekens: '45' }), { naam: 'Commercieel', label: 'Nieuw', kleur: 'blauw', maxTekens: 45 })
  assert.throws(() => leesSoort({ naam: 'X', label: 'Nieuw', kleur: 'blauw', maxTekens: '46' }), /hooguit 45/)
  assert.equal(leesSoort({ naam: 'X', label: '', kleur: 'zwart', maxTekens: '120' }).maxTekens, 120)
  assert.throws(() => leesSoort({ naam: 'X', label: '', kleur: 'zwart', maxTekens: '121' }), /hooguit 120/)
  // Leeg = de hoogste grens die past.
  assert.equal(leesSoort({ naam: 'X', label: 'Let op', kleur: 'rood', maxTekens: '' }).maxTekens, MAX_MET_LABEL)
  assert.equal(leesSoort({ naam: 'X', label: '  ', kleur: 'zwart' }).maxTekens, MAX_ZONDER_LABEL)
  assert.equal(leesSoort({ naam: 'X', label: '  ', kleur: 'zwart' }).label, null)
  assert.throws(() => leesSoort({ naam: 'X', kleur: 'zwart', maxTekens: '0' }), MeldingFout)
  assert.throws(() => leesSoort({ naam: 'X', kleur: 'zwart', maxTekens: '4.5' }), MeldingFout)
  assert.throws(() => leesSoort({ naam: ' ', kleur: 'zwart' }), /naam/)
  assert.throws(() => leesSoort({ naam: 'X', label: 'Een veel te lang label hier', kleur: 'zwart' }), /te lang/)
})

test('de sleutel voor de website komt uit de naam', () => {
  assert.equal(maakSleutel('Commercieel'), 'commercieel')
  assert.equal(maakSleutel('Événement 2027!'), 'evenement-2027')
  assert.throws(() => maakSleutel('!!!'), MeldingFout)
})

const metLabel = { label: 'Nieuw', maxTekens: 45 }
const zonderLabel = { label: null, maxTekens: 120 }

test('een melding blijft binnen de grens van zijn soort, op één regel', () => {
  const precies = 'a'.repeat(45)
  assert.equal(leesMelding({ tekst: precies }, metLabel).tekst, precies)
  assert.throws(() => leesMelding({ tekst: 'a'.repeat(46) }, metLabel), /46 tekens, hooguit 45/)
  assert.equal(leesMelding({ tekst: 'a'.repeat(120) }, zonderLabel).tekst.length, 120)
  assert.throws(() => leesMelding({ tekst: 'a'.repeat(121) }, zonderLabel), MeldingFout)
  assert.equal(leesMelding({ tekst: '  Nieuw:\n  Intelligence  ' }, metLabel).tekst, 'Nieuw: Intelligence')
  assert.throws(() => leesMelding({ tekst: '   ' }, metLabel), /tekst/)
  // Tekens zoals een mens ze telt: een emoji is één teken.
  assert.equal(telTekens('🎉'), 1)
  assert.doesNotThrow(() => leesMelding({ tekst: '🎉'.repeat(45) }, metLabel))
})

test('een eigen label alleen bij een soort met label', () => {
  assert.equal(leesMelding({ tekst: 'x', label: 'Event' }, metLabel).label, 'Event')
  assert.equal(leesMelding({ tekst: 'x', label: '' }, metLabel).label, null)
  assert.throws(() => leesMelding({ tekst: 'x', label: 'Event' }, zonderLabel), /geen label/)
})

test('een link is een pad op de site of een volledige link', () => {
  assert.equal(leesHref(''), null)
  assert.equal(leesHref(' /intelligence '), '/intelligence')
  assert.equal(leesHref('/vacatures?soort=stage#open'), '/vacatures?soort=stage#open')
  assert.equal(leesHref('https://example.com/event'), 'https://example.com/event')
  assert.throws(() => leesHref('//example.com'), MeldingFout)
  assert.throws(() => leesHref('intelligence'), MeldingFout)
  assert.throws(() => leesHref('javascript:alert(1)'), MeldingFout)
  assert.throws(() => leesHref('/met spatie'), MeldingFout)
})

test('tonen tot ligt na tonen vanaf', () => {
  const a = new Date('2026-12-01T09:00:00Z'), b = new Date('2026-12-02T09:00:00Z')
  assert.doesNotThrow(() => leesMelding({ tekst: 'x', tonenVanaf: a, tonenTot: b }, metLabel))
  assert.throws(() => leesMelding({ tekst: 'x', tonenVanaf: b, tonenTot: a }, metLabel), /na tonen vanaf/)
})

test('een soort strenger maken mag niet als een melding dan niet meer past', () => {
  assert.doesNotThrow(() => controleerMeldingenBijSoort({ maxTekens: 45 }, [{ tekst: 'a'.repeat(45) }]))
  assert.throws(() => controleerMeldingenBijSoort({ maxTekens: 45 }, [{ tekst: 'a'.repeat(60) }]), /60 tekens/)
})

test('tijden zijn Nederlandse tijd, ook rond zomer- en wintertijd', () => {
  assert.equal(vanAmsterdamseTijd('2026-12-01T09:00')!.toISOString(), '2026-12-01T08:00:00.000Z')
  assert.equal(vanAmsterdamseTijd('2026-07-01T09:00')!.toISOString(), '2026-07-01T07:00:00.000Z')
  assert.equal(vanAmsterdamseTijd(''), null)
  assert.throws(() => vanAmsterdamseTijd('morgen'), MeldingFout)
  assert.equal(naarAmsterdamseTijd(new Date('2026-07-01T07:00:00Z')), '2026-07-01T09:00')
  assert.equal(naarAmsterdamseTijd(null), '')
})

const commercieel = { sleutel: 'commercieel', label: 'Nieuw', kleur: 'blauw' as const, maxTekens: 45 }
const melding = { sleutel: 'melding', label: null, kleur: 'zwart' as const, maxTekens: 120 }
const rij = (m: Partial<{ aan: boolean; label: string | null; tekst: string; href: string | null; tonenVanaf: Date | null; tonenTot: Date | null }> = {}) => ({
  aan: true, label: null, tekst: 'Intelligence is er', href: '/intelligence', tonenVanaf: null, tonenTot: null, ...m,
})

test('de site krijgt precies de afgesproken vorm, met het label opgelost', () => {
  const nu = new Date('2026-12-01T12:00:00Z')
  const p = naarPubliekeMelding([{ melding: rij(), soort: commercieel }], nu)
  assert.deepEqual(p, { soort: 'commercieel', label: 'Nieuw', kleur: 'blauw', tekst: 'Intelligence is er', href: '/intelligence', maxTekens: 45 })
  assert.deepEqual(Object.keys(p!), ['soort', 'label', 'kleur', 'tekst', 'href', 'maxTekens'])
  // Eigen label gaat voor.
  assert.equal(naarPubliekeMelding([{ melding: rij({ label: 'Event' }), soort: commercieel }], nu)!.label, 'Event')
  // Zonder label bij de soort: null, ook als er nog een eigen label zou staan.
  assert.equal(naarPubliekeMelding([{ melding: rij({ label: 'Event', href: null }), soort: melding }], nu)!.label, null)
  assert.equal(naarPubliekeMelding([{ melding: rij({ href: null }), soort: melding }], nu)!.href, null)
})

test('niets aan of buiten de tijden: null', () => {
  const nu = new Date('2026-12-01T12:00:00Z')
  assert.equal(naarPubliekeMelding([], nu), null)
  assert.equal(naarPubliekeMelding([{ melding: rij({ aan: false }), soort: commercieel }], nu), null)
  assert.equal(naarPubliekeMelding([{ melding: rij({ tonenVanaf: new Date('2026-12-02T00:00:00Z') }), soort: commercieel }], nu), null)
  assert.equal(naarPubliekeMelding([{ melding: rij({ tonenTot: new Date('2026-12-01T12:00:00Z') }), soort: commercieel }], nu), null)
  assert.ok(isZichtbaar(rij({ tonenVanaf: new Date('2026-12-01T00:00:00Z'), tonenTot: new Date('2026-12-02T00:00:00Z') }), nu))
})
