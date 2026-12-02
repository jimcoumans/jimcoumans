/**
 * De sync van de site naar het portaal tegen een echte database. Wat vast
 * moet liggen (contract van 3 december 2026):
 * - een nieuw item komt binnen als concept uit de chat, met de markering;
 * - een al geïmporteerd item krijgt de eerste keer alleen zijn hash;
 * - dezelfde hash doet niets, ook niet bij twee runs tegelijk;
 * - een andere hash geeft een nieuw chatconcept met een verschil per veld,
 *   en de goedgekeurde versie blijft live tot akkoord;
 * - een concept van een mens wordt nooit overschreven;
 * - akkoord of terugsturen haalt de markering weg;
 * - de knop is alleen voor een beheerder, de route alleen met het geheim.
 *
 * Zonder DATABASE_URL slaat dit bestand zichzelf over.
 */
import { test, after } from 'node:test'
import assert from 'node:assert/strict'

const zonderDb = !process.env.DATABASE_URL
const skip = zonderDb && 'geen DATABASE_URL'
const t = Date.now()
const H = (n: number) => String(n).padStart(64, '0').replace(/\d/g, (d) => 'abcdef0123'[Number(d)]!)

async function modules() {
  const [{ db, client }, schema, content, publiek, importen, sync, chat, orm, route] = await Promise.all([
    import('../../db'),
    import('../../db/schema'),
    import('../marketing/content'),
    import('../publiek/content'),
    import('../marketing/import'),
    import('../marketing/sync'),
    import('../marketing/chat'),
    import('drizzle-orm'),
    import('../../app/api/website/sync/route'),
  ])
  return { db, client, schema, content, publiek, importen, sync, chat, orm, route }
}

const gebruikers: string[] = [], runs: string[] = []
after(async () => {
  if (zonderDb) return
  const { db, client, schema, orm } = await modules()
  await db.delete(schema.marketingContentItems).where(orm.like(schema.marketingContentItems.slug, `%-${t}`))
  if (runs.length) await db.delete(schema.websiteSyncRuns).where(orm.inArray(schema.websiteSyncRuns.id, runs))
  if (gebruikers.length) await db.delete(schema.users).where(orm.inArray(schema.users.id, gebruikers))
  await client.end()
})

type U = { id: string; role: string }
let admin: U, specialist: U
const slugA = `bestaand-${t}`, slugB = `nieuw-${t}`
const tool = (slug: string, titel: string, kort: string, hash: string, extra: Record<string, unknown> = {}) => ({
  soort: 'tool', slug, pad: `/tools/${slug}`, titel, eigenaar: `sync-specialist-${t}@jr.test`,
  velden: { naam: titel, kort, watHetIs: 'Een tool.' }, relaties: { diensten: ['/diensten/seo'] }, hash, ...extra,
})
async function draai(items: unknown[], versie = 'v1') {
  const { sync } = await modules()
  const uit = await sync.synchroniseerMetSite({ trigger: 'handmatig', bron: async () => ({ versie, items }) })
  if (uit.runId) runs.push(uit.runId)
  return uit
}
async function item(slug: string) {
  const { db, schema, orm } = await modules()
  const [i] = await db.select().from(schema.marketingContentItems).where(orm.eq(schema.marketingContentItems.slug, slug))
  return i!
}
async function revisies(id: string) {
  const { db, schema, orm } = await modules()
  return db.select().from(schema.marketingContentRevisions).where(orm.eq(schema.marketingContentRevisions.contentItemId, id)).orderBy(orm.desc(schema.marketingContentRevisions.createdAt))
}

test('voorbereiding: een item uit de handmatige import, zonder hash', { skip }, async () => {
  const { db, schema, importen } = await modules()
  const [a] = await db.insert(schema.users).values({ email: `sync-admin-${t}@jr.test`, name: 'Beheerder', role: 'admin' }).returning()
  const [s] = await db.insert(schema.users).values({ email: `sync-specialist-${t}@jr.test`, name: 'Specialist', role: 'staff' }).returning()
  gebruikers.push(a!.id, s!.id)
  admin = { id: a!.id, role: 'admin' }
  specialist = { id: s!.id, role: 'staff' }
  const { hash: _h, ...zonderHash } = tool(slugA, 'Alfa', 'Kort.', H(1))
  void _h
  const r = await importen.voerImportUit([{ naam: 'tool.json', tekst: JSON.stringify([zonderHash]) }], admin)
  assert.equal(r.ingevoegd, 1)
  const [rev] = await revisies((await item(slugA)).id)
  assert.equal(rev!.origin, 'import', 'de import zet zijn herkomst')
})

test('eerste sync: bestaand item alleen de hash, nieuw item als chatconcept', { skip }, async () => {
  const voor = (await revisies((await item(slugA)).id)).length
  const uit = await draai([tool(slugA, 'Alfa', 'Kort.', H(1)), tool(slugB, 'Beta', 'Nieuw.', H(2))])
  assert.equal(uit.ok, true)
  assert.deepEqual([uit.nieuw, uit.eerste, uit.gewijzigd, uit.fouten], [1, 1, 0, 0])
  const a = await item(slugA)
  assert.equal(a.syncHash, H(1))
  assert.equal(a.chatRevisionId, null, 'geen markering de eerste keer')
  assert.equal((await revisies(a.id)).length, voor, 'geen nieuwe revisie')
  const b = await item(slugB)
  assert.equal(b.workflowStatus, 'draft')
  assert.equal(b.approvedRevisionId, null, 'nooit goedgekeurd')
  assert.equal(b.ownerId, specialist.id, 'eigenaar uit de export')
  assert.equal(b.syncHash, H(2))
  const [rb] = await revisies(b.id)
  assert.equal(rb!.origin, 'chat')
  assert.equal(b.chatRevisionId, rb!.id, 'oranje markering')
  assert.ok(b.chatPendingSince)
})

test('ongewijzigde hash: niets, idempotent', { skip }, async () => {
  const a = await item(slugA), b = await item(slugB)
  const [ra, rb] = [(await revisies(a.id)).length, (await revisies(b.id)).length]
  const uit = await draai([tool(slugA, 'Alfa', 'Kort.', H(1)), tool(slugB, 'Beta', 'Nieuw.', H(2))])
  assert.deepEqual([uit.nieuw, uit.gewijzigd, uit.ongewijzigd, uit.eerste], [0, 0, 2, 0])
  assert.equal((await revisies(a.id)).length, ra)
  assert.equal((await revisies(b.id)).length, rb)
  assert.equal((await item(slugA)).updatedAt.getTime(), a.updatedAt.getTime())
})

test('gewijzigde hash: chatconcept met verschil, goedgekeurde versie blijft live, akkoord haalt de markering weg', { skip }, async () => {
  const { content, publiek, chat } = await modules()
  const a0 = await item(slugA)
  await content.dienIn(a0.id, admin)
  await content.keurGoed(a0.id, admin)
  const goed = await item(slugA)
  assert.ok(goed.approvedRevisionId)

  const uit = await draai([tool(slugA, 'Alfa nieuw', 'Korter.', H(3))], 'v2')
  assert.equal(uit.gewijzigd, 1)
  const a = await item(slugA)
  assert.equal(a.approvedRevisionId, goed.approvedRevisionId, 'de goedgekeurde versie blijft')
  assert.equal(a.workflowStatus, 'draft')
  assert.equal(a.title, 'Alfa', 'de titel is live, die gaat pas bij akkoord mee')
  assert.ok(a.chatRevisionId)
  assert.equal(a.syncHash, H(3))
  const live = (await publiek.goedgekeurdeContent({ soort: 'tool' })).find((c) => c.slug === slugA)!
  assert.equal(live.velden.kort, 'Kort.', 'de site ziet nog de goedgekeurde tekst')

  const c = (await chat.chatConcept(a.id))!
  assert.equal(c.naast, false)
  const per = new Map(c.verschil.map((r) => [r.sleutel, r]))
  assert.deepEqual([per.get('kort')!.oud, per.get('kort')!.nieuw, per.get('kort')!.gewijzigd], ['Kort.', 'Korter.', true])
  assert.equal(per.get('titel')!.gewijzigd, true)
  assert.equal(per.get('watHetIs')!.gewijzigd, false)

  // Akkoord rechtstreeks vanuit het chatconcept, door de eigenaar.
  await content.keurGoed(a.id, specialist)
  const na = await item(slugA)
  assert.equal(na.chatRevisionId, null, 'markering weg')
  assert.equal(na.title, 'Alfa nieuw', 'de titel uit de chat gaat mee bij akkoord')
  const live2 = (await publiek.goedgekeurdeContent({ soort: 'tool' })).find((c) => c.slug === slugA)!
  assert.equal(live2.velden.kort, 'Korter.')
})

test('een concept van een mens wordt nooit overschreven; terugsturen haalt de markering weg', { skip }, async () => {
  const { content, db, schema, orm } = await modules()
  const b = await item(slugB)
  await content.bewaarVelden(b.id, { kort: { value: 'Door een mens.' } }, specialist)
  const uit = await draai([tool(slugA, 'Alfa nieuw', 'Korter.', H(3)), tool(slugB, 'Beta', 'Chat wil dit.', H(4))], 'v3')
  assert.deepEqual([uit.naast, uit.gewijzigd, uit.ongewijzigd], [1, 0, 1])
  assert.match(uit.meldingen.map((m) => m.melding).join(' '), /mens/)
  const [blok] = await db.select().from(schema.marketingContentBlocks).where(orm.and(orm.eq(schema.marketingContentBlocks.contentItemId, b.id), orm.eq(schema.marketingContentBlocks.fieldKey, 'kort')))
  assert.equal(blok!.value, 'Door een mens.', 'de editor is niet aangeraakt')
  const [rev] = await revisies(b.id)
  assert.equal(rev!.origin, 'chat')
  const nb = await item(slugB)
  assert.equal(nb.chatRevisionId, rev!.id, 'markering, met het chatconcept ernaast')
  await assert.rejects(content.keurGoed(b.id, specialist), /review|chatconcept/, 'geen akkoord op een mensenconcept buiten review om')
  await content.stuurTerug(b.id, specialist, 'Laat maar.')
  assert.equal((await item(slugB)).chatRevisionId, null)
  assert.equal((await item(slugB)).workflowStatus, 'draft')
})

test('twee runs tegelijk doen het werk één keer', { skip }, async () => {
  const a = await item(slugA)
  const voor = (await revisies(a.id)).length
  const items = [tool(slugA, 'Alfa nieuw', 'Nog korter.', H(5)), tool(slugB, 'Beta', 'Chat wil dit.', H(4))]
  const [x, y] = await Promise.all([draai(items, 'v4'), draai(items, 'v4')])
  assert.equal(x.gewijzigd + y.gewijzigd, 1)
  assert.equal((await revisies(a.id)).length, voor + 1)
  const nog = await draai(items, 'v4')
  assert.equal(nog.gewijzigd, 0)
})

test('rechten: de knop alleen voor een beheerder, de route alleen met het geheim', { skip }, async () => {
  const { sync, route } = await modules()
  await assert.rejects(sync.synchroniseerNu(specialist), /beheerder/)
  const oud = process.env.WEBSITE_SYNC_SECRET
  try {
    delete process.env.WEBSITE_SYNC_SECRET
    const dicht = await route.POST(new Request('http://x/api/website/sync', { method: 'POST', headers: { authorization: 'Bearer iets-van-zestien-tekens' } }))
    assert.equal(dicht.status, 503)
    process.env.WEBSITE_SYNC_SECRET = 'het-goede-geheim-van-ruim-16'
    const fout = await route.POST(new Request('http://x/api/website/sync', { method: 'POST', headers: { authorization: 'Bearer het-verkeerde-geheim-van-16' } }))
    assert.equal(fout.status, 401)
    const preview = await route.POST(new Request('http://x/api/website/sync', { method: 'POST', body: JSON.stringify({ context: 'deploy-preview' }), headers: { 'x-webhook-signature': 'kapot' } }))
    assert.equal(preview.status, 401)
  } finally {
    if (oud === undefined) delete process.env.WEBSITE_SYNC_SECRET
    else process.env.WEBSITE_SYNC_SECRET = oud
  }
})

test('de site onbereikbaar: een run met een fout, niets gewijzigd', { skip }, async () => {
  const { sync } = await modules()
  const uit = await sync.synchroniseerMetSite({ trigger: 'handmatig', bron: async () => { throw new Error('De website gaf geen antwoord.') } })
  if (uit.runId) runs.push(uit.runId)
  assert.equal(uit.ok, false)
  assert.equal(uit.fouten, 1)
  const [laatste] = await sync.laatsteRuns(1)
  assert.equal(laatste!.ok, false)
})
