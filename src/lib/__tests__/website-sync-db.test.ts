/**
 * De sync van de site naar het portaal tegen een echte database. Wat vast
 * moet liggen (contract van 3 december 2026):
 * - de eerste sync van een soort is de import: nieuwe items zonder markering;
 * - daarna komt een nieuw item binnen als concept uit de chat, met de markering;
 * - het herstel voor een eerste sync die al als chat binnenkwam, raakt alleen
 *   de items uit die eerste run;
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
const slugA = `bestaand-${t}`, slugB = `nieuw-${t}`, slugC = `later-${t}`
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
  const { orm } = await modules()
  const al = await db.select({ id: schema.marketingContentItems.id }).from(schema.marketingContentItems).where(orm.and(orm.eq(schema.marketingContentItems.contentKind, 'tool'), orm.isNotNull(schema.marketingContentItems.syncHash)))
  assert.equal(al.length, 0, 'deze tests verwachten dat de sync de soort tool nog niet kent (gebruik een lege testdatabase)')
  const r = await importen.voerImportUit([{ naam: 'tool.json', tekst: JSON.stringify([zonderHash]) }], admin)
  assert.equal(r.ingevoegd, 1)
  const [rev] = await revisies((await item(slugA)).id)
  assert.equal(rev!.origin, 'import', 'de import zet zijn herkomst')
})

test('eerste sync van een soort: bestaand item alleen de hash, nieuw item als import zonder markering', { skip }, async () => {
  const voor = (await revisies((await item(slugA)).id)).length
  const uit = await draai([tool(slugA, 'Alfa', 'Kort.', H(1)), tool(slugB, 'Beta', 'Nieuw.', H(2))])
  assert.equal(uit.ok, true)
  assert.deepEqual([uit.nieuw, uit.alsImport, uit.eerste, uit.gewijzigd, uit.fouten], [1, 1, 1, 0, 0])
  assert.match(uit.meldingen.map((m) => m.melding).join(' '), /Eerste sync van deze soort/)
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
  assert.equal(rb!.origin, 'import')
  assert.equal(rb!.changeNote, 'Ingelezen uit de bestanden van de website.')
  assert.equal(b.chatRevisionId, null, 'geen oranje markering: dit is de import')
  assert.equal(b.chatPendingSince, null)
})

test('tweede sync: een nieuw item in een bekende soort komt uit de chat, met de markering', { skip }, async () => {
  const uit = await draai([tool(slugA, 'Alfa', 'Kort.', H(1)), tool(slugB, 'Beta', 'Nieuw.', H(2)), tool(slugC, 'Gamma', 'Later.', H(9))])
  assert.deepEqual([uit.nieuw, uit.alsImport, uit.ongewijzigd], [1, 0, 2])
  const c = await item(slugC)
  const [rc] = await revisies(c.id)
  assert.equal(rc!.origin, 'chat')
  assert.equal(c.chatRevisionId, rc!.id, 'oranje markering')
  assert.ok(c.chatPendingSince)
  const { sync } = await modules()
  const v = await sync.bekijkHerstelEersteSync(admin)
  assert.ok(!v.items.some((i) => i.id === c.id), 'het herstel raakt een echte chatwijziging niet')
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

/* ---------------- Herstel: de eerste sync kwam al als chat binnen ---------------- */

/** Zoals de sync vóór deze regel: nieuwe items als chat met markering, in één transactie (één run). */
async function oudeRun(items: ReturnType<typeof faq>[]) {
  const { db, schema, importen, orm } = await modules()
  const ctx = await importen.context([])
  return db.transaction(async (tx) => {
    const nieuw = await importen.schrijfNieuw(tx, items as never, ctx, { authorId: null, status: 'draft', origin: 'chat', note: 'Uit de chat: nieuw in de code van de site.', hash: (i) => (i as unknown as { hash: string }).hash })
    for (const n of nieuw) await tx.update(schema.marketingContentItems).set({ chatRevisionId: n.revisieId, chatPendingSince: new Date() }).where(orm.eq(schema.marketingContentItems.id, n.id))
    return nieuw
  })
}
const faq = (slug: string, hash: string) => ({
  soort: 'faq' as const, slug, pad: `/veelgestelde-vragen#${slug}`, titel: `Vraag ${slug}`, eigenaar: null, velden: { vraag: `Vraag ${slug}?`, antwoord: 'Antwoord.' }, relaties: { diensten: [], branches: [], tools: [], teamleden: [], cases: [], klanten: [] }, onbekendeVelden: [], hash,
})

test('herstel: alleen items uit de eerste run van een lege soort; inhoud en status blijven', { skip }, async () => {
  const { db, schema, orm, sync } = await modules()
  const al = await db.select({ id: schema.marketingContentItems.id }).from(schema.marketingContentItems).where(orm.and(orm.eq(schema.marketingContentItems.contentKind, 'faq'), orm.isNotNull(schema.marketingContentItems.syncHash)))
  assert.equal(al.length, 0, 'deze test verwacht dat de sync de soort faq nog niet kent')
  // Run 1 op de lege soort faq: twee items, als chat (de fout die we herstellen).
  const [f1, f2] = await oudeRun([faq(`f1-${t}`, H(11)), faq(`f2-${t}`, H(12))])
  // Run 2: een echt nieuw item uit de chat.
  const [f3] = await oudeRun([faq(`f3-${t}`, H(13))])
  // f2 kreeg daarna een echte wijziging uit de chat: die markering blijft.
  const uit = await draai([faq(`f1-${t}`, H(11)), faq(`f2-${t}`, H(22)), faq(`f3-${t}`, H(13))] as never, 'v9')
  assert.equal(uit.gewijzigd, 1)
  const f2Na = await item(`f2-${t}`)
  assert.notEqual(f2Na.chatRevisionId, f2!.revisieId)

  const voorF1 = await item(`f1-${t}`)
  const blokkenVoor = await db.select().from(schema.marketingContentBlocks).where(orm.eq(schema.marketingContentBlocks.contentItemId, f1!.id))

  await assert.rejects(sync.bekijkHerstelEersteSync(specialist), /beheerder/)
  await assert.rejects(sync.herstelEersteSync(specialist, 2), /beheerder/)
  const v = await sync.bekijkHerstelEersteSync(admin)
  const ids = new Set(v.items.map((i) => i.id))
  assert.ok(ids.has(f1!.id) && ids.has(f2!.id), 'beide items uit de eerste run')
  assert.ok(!ids.has(f3!.id), 'niet het item uit de tweede run')
  assert.ok(!ids.has((await item(slugB)).id) && !ids.has((await item(slugC)).id), 'niet de import en niet een echte chatwijziging')

  await assert.rejects(sync.herstelEersteSync(admin, v.aantal + 1), /veranderd/, 'een ander aantal dan bekeken: niets')
  assert.equal((await item(`f1-${t}`)).chatRevisionId, f1!.revisieId)

  const r = await sync.herstelEersteSync(admin, v.aantal)
  assert.equal(r.items, v.aantal)
  const n1 = await item(`f1-${t}`), n2 = await item(`f2-${t}`), n3 = await item(`f3-${t}`)
  assert.equal(n1.chatRevisionId, null, 'markering weg')
  assert.equal(n1.chatPendingSince, null)
  assert.equal(n2.chatRevisionId, f2Na.chatRevisionId, 'een latere echte chatwijziging houdt zijn markering')
  assert.equal(n3.chatRevisionId, f3!.revisieId, 'het item uit de tweede run houdt zijn markering')
  const herkomst = async (revId: string) => (await db.select().from(schema.marketingContentRevisions).where(orm.eq(schema.marketingContentRevisions.id, revId)))[0]!.origin
  assert.equal(await herkomst(f1!.revisieId), 'import')
  assert.equal(await herkomst(f2!.revisieId), 'import')
  assert.equal(await herkomst(f3!.revisieId), 'chat')
  assert.equal(await herkomst(f2Na.chatRevisionId!), 'chat')
  // Inhoud, status en goedkeuring onaangeroerd.
  assert.deepEqual([n1.title, n1.workflowStatus, n1.approvedRevisionId, n1.syncHash, n1.updatedAt.getTime()], [voorF1.title, voorF1.workflowStatus, voorF1.approvedRevisionId, voorF1.syncHash, voorF1.updatedAt.getTime()])
  const blokkenNa = await db.select().from(schema.marketingContentBlocks).where(orm.eq(schema.marketingContentBlocks.contentItemId, f1!.id))
  assert.deepEqual(blokkenNa, blokkenVoor)
  // Nog een keer: niets meer te doen.
  assert.equal((await sync.bekijkHerstelEersteSync(admin)).items.filter((i) => [f1!.id, f2!.id, f3!.id].includes(i.id)).length, 0)
})
