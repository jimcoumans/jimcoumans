/**
 * Partnervoordeel tegen een echte database: de korting wordt vastgelegd op
 * de dag van aanmaken en blijft staan als het niveau of de incasso later
 * verandert; de bedragen volgen ClickUp. Zonder DATABASE_URL slaat dit
 * zichzelf over.
 */
import { test, after } from 'node:test'
import assert from 'node:assert/strict'

const zonderDb = !process.env.DATABASE_URL
const t = Date.now()
const ids: string[] = []

async function modules() {
  const [{ db, client }, schema, kn, pv, drizzle] = await Promise.all([
    import('../../db'),
    import('../../db/schema'),
    import('../klantniveau-db'),
    import('../partnervoordeel-db'),
    import('drizzle-orm'),
  ])
  return { db, client, schema, kn, pv, inArray: drizzle.inArray, eq: drizzle.eq }
}

after(async () => {
  if (zonderDb) return
  const { db, client, schema, inArray } = await modules()
  if (ids.length) await db.delete(schema.organizations).where(inArray(schema.organizations.id, ids))
  await client.end()
})

const taak = (id: string, aangemaakt: string, bruto: number, minuten: number | null = null) => ({
  id: `${id}-${t}`, titel: `Taak ${id}`, aangemaaktOp: new Date(`${aangemaakt}T10:00:00Z`), afgerondOp: aangemaakt, brutoCents: bruto, minuten,
})

test('korting vastgelegd bij aanmaken, bedragen volgen ClickUp, totalen kloppen', { skip: zonderDb && 'geen DATABASE_URL' }, async () => {
  const { db, schema, kn, pv, eq } = await modules()
  const [org] = await db.insert(schema.organizations).values({ slug: `voordeel-${t}`, name: 'Voordeelklant' }).returning({ id: schema.organizations.id })
  ids.push(org!.id)

  // Voor 2027 geen korting.
  const oud = await pv.verrekenTaken(org!.id, [taak('oud', '2026-11-03', 50_000)])
  assert.equal(oud.get(`oud-${t}`)!.nettoCents, 50_000)

  // Gold in 2031, met incasso: Thiessen.
  await kn.zetNiveauHandmatig(org!.id, 2031, 'goud', 'Test')
  await kn.zetIncasso(org!.id, true)
  const r = await pv.verrekenTaken(org!.id, [taak('a', '2031-02-01', 100_000, 480)])
  const a = r.get(`a-${t}`)!
  assert.deepEqual([a.partnerCents, a.incassoCents, a.nettoCents], [8_000, 1_000, 91_000])
  assert.match(a.partnerLabel, /Gold-Partner \(8% korting\)/)

  // Later zakt het niveau en gaat de incasso uit: de vastgelegde korting blijft, het bedrag volgt ClickUp.
  await kn.zetNiveauHandmatig(org!.id, 2031, 'brons', 'Test')
  await kn.zetIncasso(org!.id, false)
  const r2 = await pv.verrekenTaken(org!.id, [taak('a', '2031-02-01', 50_000, 240)])
  assert.deepEqual([r2.get(`a-${t}`)!.partnerCents, r2.get(`a-${t}`)!.incassoCents], [4_000, 500])
  const [rij] = await db.select().from(schema.taakKortingen).where(eq(schema.taakKortingen.clickupTaakId, `a-${t}`))
  assert.equal(rij!.brutoCents, 50_000)
  assert.equal(rij!.niveau, 'goud')

  // Een nieuwe taak krijgt de korting van nu: Bronze, zonder incasso.
  const r3 = await pv.verrekenTaken(org!.id, [taak('b', '2031-03-01', 10_000)])
  assert.deepEqual([r3.get(`b-${t}`)!.partnerCents, r3.get(`b-${t}`)!.incassoCents], [200, 0])

  // Totalen voor het team en voor de klant.
  const k = await pv.voordeelVanKlant(org!.id, 2031)
  assert.deepEqual([k.brutoCents, k.partnerCents, k.incassoCents, k.taken], [60_000, 4_200, 500, 2])
  const jaar = await pv.voordeelInJaar(2031)
  assert.ok(jaar.perKlant.some((x) => x.organizationId === org!.id && x.partnerCents === 4_200))
  assert.deepEqual((await pv.werkzaamheden(org!.id, '2031-01-01', '2031-12-31')).map((w) => w.titel), ['Taak a', 'Taak b'])
})
