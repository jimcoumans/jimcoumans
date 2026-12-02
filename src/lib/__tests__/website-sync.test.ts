/**
 * De sync van de site naar het portaal, zonder database: het lezen van de
 * export, het plan per item, wanneer een mens een concept open heeft, het
 * verschil per veld en wie de route mag aanroepen. Tegen een echte database
 * staat het in website-sync-db.test.ts.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { SignJWT } from 'jose'
import { blokkenGelijk, leesExport, mensconceptOpen, planSync, vatSamen, verschil, type ExportItem } from '../marketing/sync-regels'
import { controleerSyncToegang, isProductieDeploy } from '../marketing/sync-toegang'

const H1 = 'a'.repeat(64), H2 = 'b'.repeat(64)
const item = (slug: string, hash = H1, extra: Record<string, unknown> = {}) => ({ soort: 'tool', slug, pad: `/tools/${slug}`, titel: `Tool ${slug}`, velden: { naam: slug, kort: 'Kort.' }, relaties: {}, hash, ...extra })

test('leesExport: versie, items met hash, kapotte items met een reden', () => {
  const r = leesExport({ versie: 'abc123', items: [item('een'), item('twee', 'geen-hash'), { soort: 'onzin', slug: 'x' }] })
  assert.equal(r.versie, 'abc123')
  assert.deepEqual(r.items.map((i) => i.slug), ['een'])
  assert.equal(r.items[0]!.hash, H1)
  assert.equal(r.fouten.length, 2)
  assert.match(r.fouten.map((f) => f.reden).join(' '), /hash/)
  assert.equal(leesExport({ items: 'nee' }).fouten.length, 1)
  assert.equal(leesExport(null).items.length, 0)
})

const exp = (...xs: ReturnType<typeof item>[]) => leesExport({ versie: 'v', items: xs }).items as ExportItem[]

test('planSync: nieuw, eerste keer, ongewijzigd, gewijzigd, gearchiveerd en dubbel', () => {
  const plan = planSync(exp(item('nieuw'), item('import'), item('zelfde'), item('anders', H2), item('weg'), item('zelfde')), [
    { id: '1', soort: 'tool', slug: 'import', workflowStatus: 'draft', syncHash: null },
    { id: '2', soort: 'tool', slug: 'zelfde', workflowStatus: 'approved', syncHash: H1 },
    { id: '3', soort: 'tool', slug: 'anders', workflowStatus: 'approved', syncHash: H1 },
    { id: '4', soort: 'tool', slug: 'weg', workflowStatus: 'archived', syncHash: H1 },
    { id: '5', soort: 'dienst', slug: 'nieuw', workflowStatus: 'draft', syncHash: null },
  ])
  assert.deepEqual(plan.map((s) => s.actie), ['nieuw', 'eerste', 'ongewijzigd', 'gewijzigd', 'overslaan', 'overslaan'])
  assert.match(plan[4]!.reden!, /Gearchiveerd/)
  assert.match(plan[5]!.reden!, /twee keer/)
  assert.equal(plan[3]!.bestaand!.id, '3')
})

test('planSync: een actief item gaat voor een gearchiveerd item met dezelfde slug', () => {
  const [s] = planSync(exp(item('x', H2)), [
    { id: 'oud', soort: 'tool', slug: 'x', workflowStatus: 'archived', syncHash: H1 },
    { id: 'nu', soort: 'tool', slug: 'x', workflowStatus: 'draft', syncHash: H1 },
  ])
  assert.equal(s!.actie, 'gewijzigd')
  assert.equal(s!.bestaand!.id, 'nu')
})

const snap = (naam: string) => ({ velden: [{ sleutel: 'naam', eigen: naam }, { sleutel: 'kort', eigen: '' }] })

test('blokkenGelijk: leeg en ontbrekend zijn gelijk, witruimte aan de randen telt niet', () => {
  assert.ok(blokkenGelijk([{ fieldKey: 'naam', value: ' A ' }, { fieldKey: 'kop', value: null }], snap('A')))
  assert.ok(!blokkenGelijk([{ fieldKey: 'naam', value: 'B' }], snap('A')))
})

test('mensconceptOpen: wanneer de sync niet in de editor schrijft', () => {
  const blok = (naam: string) => [{ fieldKey: 'naam', value: naam }]
  // Goedgekeurd: de editor is de goedgekeurde versie.
  assert.equal(mensconceptOpen({ workflowStatus: 'approved', blokken: blok('A'), revisies: [{ kind: 'approved', origin: 'mens', snapshot: snap('A') }] }), false)
  // Uit de import, onaangeroerd.
  assert.equal(mensconceptOpen({ workflowStatus: 'draft', blokken: blok('A'), revisies: [{ kind: 'concept', origin: 'import', snapshot: snap('A') }] }), false)
  // Een eerder chatconcept, onaangeroerd: de chat mag het bijwerken.
  assert.equal(mensconceptOpen({ workflowStatus: 'draft', blokken: blok('C'), revisies: [{ kind: 'concept', origin: 'chat', snapshot: snap('C') }, { kind: 'approved', origin: 'mens', snapshot: snap('A') }] }), false)
  // Een mens heeft na goedkeuring zitten typen.
  assert.equal(mensconceptOpen({ workflowStatus: 'draft', blokken: blok('M'), revisies: [{ kind: 'approved', origin: 'mens', snapshot: snap('A') }] }), true)
  // Een mens heeft het aangeboden voor review.
  assert.equal(mensconceptOpen({ workflowStatus: 'in_review', blokken: blok('A'), revisies: [{ kind: 'review', origin: 'mens', snapshot: snap('A') }, { kind: 'concept', origin: 'chat', snapshot: snap('A') }] }), true)
  // Met de hand gemaakt, nooit goedgekeurd: van die mens.
  assert.equal(mensconceptOpen({ workflowStatus: 'draft', blokken: blok('A'), revisies: [] }), true)
})

test('verschil: per veld oud en nieuw, gewijzigde velden gemarkeerd', () => {
  const oud = { titel: 'Oud', pad: '/tools/x', velden: [{ sleutel: 'naam', eigen: 'X' }, { sleutel: 'kort', eigen: 'Kort.' }], relaties: { tools: [] } }
  const nieuw = { titel: 'Nieuw', pad: '/tools/x', velden: [{ sleutel: 'naam', eigen: 'X' }, { sleutel: 'kort', eigen: 'Korter.' }], relaties: { tools: ['ander'] } }
  const v = verschil('tool', oud, nieuw)
  const per = new Map(v.map((r) => [r.sleutel, r]))
  assert.equal(per.get('titel')!.gewijzigd, true)
  assert.equal(per.get('pad')!.gewijzigd, false)
  assert.equal(per.get('naam')!.gewijzigd, false)
  assert.deepEqual([per.get('kort')!.oud, per.get('kort')!.nieuw, per.get('kort')!.gewijzigd], ['Kort.', 'Korter.', true])
  assert.equal(per.get('relatie:tools')!.nieuw, 'ander')
  assert.ok(!per.has('kop'), 'lege velden aan beide kanten laten we weg')
  // Zonder goedgekeurde versie is alles nieuw.
  assert.ok(verschil('tool', null, nieuw).filter((r) => r.oud === '').length > 0)
})

test('vatSamen noemt alleen wat er is', () => {
  assert.equal(vatSamen({ nieuw: 1, gewijzigd: 0, naast: 0, ongewijzigd: 3, eerste: 0, overgeslagen: 0, fouten: 0 }), '1 nieuw, 0 gewijzigd, 3 ongewijzigd')
})

/* ------------------------------ Toegang ------------------------------ */

const GEHEIM = 'een-geheim-van-ruim-zestien-tekens'
const kop = (h: Record<string, string>) => new Headers(h)
async function netlify(body: string, geheim = GEHEIM, sha = createHash('sha256').update(body).digest('hex')) {
  return new SignJWT({ sha256: sha }).setProtectedHeader({ alg: 'HS256' }).setIssuer('netlify').sign(new TextEncoder().encode(geheim))
}

test('route: zonder geheim dicht, met een verkeerd geheim geweigerd, met het goede open', async () => {
  assert.deepEqual(await controleerSyncToegang(kop({ authorization: `Bearer ${GEHEIM}` }), '', undefined), { ok: false, status: 503 })
  assert.deepEqual(await controleerSyncToegang(kop({ authorization: 'Bearer kort' }), '', 'kort'), { ok: false, status: 503 })
  assert.deepEqual(await controleerSyncToegang(kop({}), '', GEHEIM), { ok: false, status: 401 })
  assert.deepEqual(await controleerSyncToegang(kop({ authorization: `Bearer ${GEHEIM}x` }), '', GEHEIM), { ok: false, status: 401 })
  assert.deepEqual(await controleerSyncToegang(kop({ authorization: `Bearer ${GEHEIM}` }), '', GEHEIM), { ok: true, via: 'header' })
})

test('route: de handtekening van de Netlify-webhook', async () => {
  const body = JSON.stringify({ context: 'production', state: 'ready' })
  assert.deepEqual(await controleerSyncToegang(kop({ 'x-webhook-signature': await netlify(body) }), body, GEHEIM), { ok: true, via: 'netlify' })
  assert.equal((await controleerSyncToegang(kop({ 'x-webhook-signature': await netlify(body) }), body + ' ', GEHEIM)).ok, false, 'andere body')
  assert.equal((await controleerSyncToegang(kop({ 'x-webhook-signature': await netlify(body, 'ander-geheim-van-ruim-zestien') }), body, GEHEIM)).ok, false, 'ander geheim')
  assert.equal((await controleerSyncToegang(kop({ 'x-webhook-signature': 'onzin' }), body, GEHEIM)).ok, false)
  // Een kapotte handtekening valt niet terug op de header.
  assert.equal((await controleerSyncToegang(kop({ 'x-webhook-signature': 'onzin', authorization: `Bearer ${GEHEIM}` }), body, GEHEIM)).ok, false)
})

test('route: alleen een productie-deploy start een sync', () => {
  assert.equal(isProductieDeploy(JSON.stringify({ context: 'production', state: 'ready' })), true)
  assert.equal(isProductieDeploy(JSON.stringify({ context: 'deploy-preview', state: 'ready' })), false)
  assert.equal(isProductieDeploy(JSON.stringify({ context: 'production', state: 'error' })), false)
  assert.equal(isProductieDeploy(''), true)
})
