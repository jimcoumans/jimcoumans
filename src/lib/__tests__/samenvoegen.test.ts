/**
 * Het aanvullen van velden bij samenvoegen, zonder database: lege velden
 * worden gevuld, gevulde velden blijven staan, en verschillen worden gemeld.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isLeeg, vulAan } from '../samenvoegen'

const regels = {
  nooit: new Set(['id', 'name']),
  groepen: [['birthDay', 'birthMonth']],
  uniek: new Set(['customerNumber']),
}

test('leeg is null, lege tekst of een lege lijst', () => {
  assert.equal(isLeeg(null), true)
  assert.equal(isLeeg('  '), true)
  assert.equal(isLeeg([]), true)
  assert.equal(isLeeg(0), false)
  assert.equal(isLeeg(false), false)
  assert.equal(isLeeg('x'), false)
})

test('alleen lege velden worden aangevuld; gevulde blijven en verschillen worden gemeld', () => {
  const blijft = { id: 'a', name: 'A', website: 'a.nl', phone: null, city: '', customerNumber: null, birthDay: null, birthMonth: null }
  const gaatOp = { id: 'b', name: 'B', website: 'b.nl', phone: '045', city: 'Hulsberg', customerNumber: 'K2', birthDay: 3, birthMonth: 4 }
  const v = vulAan(blijft, gaatOp, Object.keys(blijft), regels)
  assert.deepEqual(v.set, { phone: '045', city: 'Hulsberg', customerNumber: 'K2', birthDay: 3, birthMonth: 4 })
  assert.deepEqual(v.leegBijOpgaand, { customerNumber: null }, 'een unieke waarde verhuist, dus eerst weg bij het opgaande record')
  assert.deepEqual(v.verschillen, [{ veld: 'Website', blijft: 'a.nl', gaatOp: 'b.nl' }])
  assert.equal('website' in v.set, false, 'een gevuld veld wordt nooit overschreven')
  assert.equal('name' in v.set, false)
})

test('een groep gaat alleen in zijn geheel mee', () => {
  const v = vulAan({ birthDay: 1, birthMonth: null }, { birthDay: 3, birthMonth: 4 }, ['birthDay', 'birthMonth'], regels)
  assert.deepEqual(v.set, {}, 'half gevuld bij het blijvende record: niets aanvullen')
  assert.equal(v.verschillen.length, 1)
})

test('hoofdletters en spaties maken geen verschil', () => {
  const v = vulAan({ website: 'A.nl ' }, { website: 'a.nl' }, ['website'], regels)
  assert.deepEqual(v.verschillen, [])
})
