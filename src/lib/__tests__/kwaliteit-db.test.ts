/**
 * Kwaliteit tegen een echte database: scores ophalen (met een nagebootste
 * website) schrijft geschiedenis zonder dubbele regels, de lijst toont de
 * laatste stand, het verloop staat nieuwste eerst, en de spellingcontrole
 * (met een nagebootste LanguageTool) bewaart de fouten.
 *
 * Zonder DATABASE_URL slaat dit bestand zichzelf over; de regels zelf staan
 * zonder database getest in kwaliteit.test.ts.
 */
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { isConstraintViolation } from '../db-errors'

const zonderDb = !process.env.DATABASE_URL
const t = Date.now()
const pad = (p: string) => `/test-kwaliteit-${t}${p}`

async function modules() {
  const [{ db, client }, schema, kwaliteit, { eq, like }] = await Promise.all([
    import('../../db'),
    import('../../db/schema'),
    import('../marketing/kwaliteit'),
    import('drizzle-orm'),
  ])
  return { db, client, schema, kwaliteit, eq, like }
}

const gebruikers: string[] = []
after(async () => {
  if (zonderDb) return
  const { db, client, schema, like, eq } = await modules()
  await db.delete(schema.websitePages).where(like(schema.websitePages.path, `/test-kwaliteit-${t}%`))
  for (const id of gebruikers) await db.delete(schema.users).where(eq(schema.users.id, id))
  await client.end()
})

const json = (data: unknown) => new Response(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json' } })

test('scores ophalen, verloop en spelling', { skip: zonderDb && 'geen DATABASE_URL' }, async () => {
  const { db, schema, kwaliteit, eq } = await modules()
  const [s] = await db.insert(schema.users).values({ email: `kwaliteit-staff-${t}@jr.test`, name: 'Expert', role: 'staff' }).returning()
  gebruikers.push(s!.id)
  const staff = { id: s!.id, role: 'staff' }
  const [seo, roas] = await db
    .insert(schema.websitePages)
    .values([
      { path: pad('/seo'), title: 'SEO', kind: 'Dienst', section: 'Search' },
      { path: pad('/roas'), title: 'ROAS', kind: 'Kennisbank', section: 'Kennisbank' },
    ])
    .returning()

  // De website nabootsen.
  const echt = { fetch: globalThis.fetch, url: process.env.WEBSITE_URL, token: process.env.PUBLIEK_API_TOKEN }
  process.env.WEBSITE_URL = 'https://site.test'
  process.env.PUBLIEK_API_TOKEN = 'test'
  let berekend = '2026-11-01T08:00:00.000Z'
  let score = 55
  globalThis.fetch = (async (url: string | URL | Request) => {
    const u = new URL(String(url))
    assert.equal(u.pathname, '/api/kwaliteit')
    if (u.searchParams.get('tekst') === '1') return json({ ok: true, pad: u.searchParams.get('pad'), tekst: 'James Robinson verhoogt de omzett.' })
    return json({
      ok: true,
      berekend,
      paginas: [
        { pad: pad('/seo'), soort: 'Dienst', score, praktijk: false, aftrek: [{ reden: 'Geen voorbeeld uit de praktijk', punten: 20 }], taal: [] },
        { pad: pad('/onbekend'), score: 90 },
      ],
    })
  }) as typeof fetch
  try {
    const eerste = await kwaliteit.haalEnBewaarKwaliteit()
    assert.equal(eerste.nieuw, 1)
    assert.ok(eerste.onbekend.includes(pad('/onbekend')))
    // Dezelfde berekening nog eens: geen tweede regel.
    assert.equal((await kwaliteit.haalEnBewaarKwaliteit()).nieuw, 0)
    berekend = '2026-11-15T08:00:00.000Z'
    score = 81
    assert.equal((await kwaliteit.haalEnBewaarKwaliteit()).nieuw, 1)

    const lijst = await kwaliteit.lijstKwaliteit()
    const r = lijst.find((x) => x.id === seo!.id)!
    assert.equal(r.score, 81)
    assert.equal(r.data?.praktijk, false)
    assert.equal(r.spelling, null)
    assert.equal(lijst.find((x) => x.id === roas!.id)!.score, null, 'zonder meting geen score')

    const v = await kwaliteit.verloop([seo!.id, roas!.id])
    assert.deepEqual(v.get(seo!.id)!.map((m) => m.score), [81, 55], 'nieuwste eerst')
    assert.equal(v.has(roas!.id), false)

    // Spelling, met een nagebootste LanguageTool.
    const hulp = {
      env: {},
      wacht: async () => {},
      fetch: (async () =>
        json({
          matches: [
            { offset: 6, length: 8, message: 'Spelfout', rule: { id: 'MORFOLOGIK_RULE_NL_NL' } },
            { offset: 27, length: 6, message: 'Spelfout', replacements: [{ value: 'omzet' }], rule: { id: 'MORFOLOGIK_RULE_NL_NL' } },
          ],
        })) as typeof fetch,
    }
    await assert.rejects(kwaliteit.controleerSpelling([seo!.id], { id: s!.id, role: 'client' }, { hulp }), /team/)
    await assert.rejects(kwaliteit.controleerSpelling(Array.from({ length: 21 }, (_, i) => `id-${i}`), staff, { hulp }), /hooguit 20/)
    const uit = await kwaliteit.controleerSpelling([seo!.id, roas!.id], staff, { hulp, overslaanRecent: true })
    assert.deepEqual(uit, { gecontroleerd: 2, fouten: 2, recent: 0, open: 0 })
    // Nog eens met dezelfde selectie: het afgelopen uur al gedaan, dus overgeslagen.
    assert.deepEqual(await kwaliteit.controleerSpelling([seo!.id, roas!.id], staff, { hulp, overslaanRecent: true }), { gecontroleerd: 0, fouten: 0, recent: 2, open: 0 })

    const fouten = await kwaliteit.spellingFouten([seo!.id])
    assert.equal(fouten.get(seo!.id)!.length, 1, 'Robinson valt binnen James Robinson')
    assert.equal(fouten.get(seo!.id)![0]!.fragment, 'omzett')
    const [rij] = await db.select().from(schema.websitePageSpelling).where(eq(schema.websitePageSpelling.pageId, seo!.id))
    assert.equal(rij!.checkedBy, s!.id)
    assert.equal((await kwaliteit.lijstKwaliteit()).find((x) => x.id === seo!.id)!.spelling, 1)
  } finally {
    globalThis.fetch = echt.fetch
    if (echt.url === undefined) delete process.env.WEBSITE_URL
    else process.env.WEBSITE_URL = echt.url
    if (echt.token === undefined) delete process.env.PUBLIEK_API_TOKEN
    else process.env.PUBLIEK_API_TOKEN = echt.token
  }

  // De database zelf weigert een score buiten 0 tot 100.
  await assert.rejects(
    db.insert(schema.websitePageQuality).values({ pageId: seo!.id, score: 101, data: {} }),
    (e: unknown) => isConstraintViolation(e, 'website_page_quality_score_range'),
  )
})
