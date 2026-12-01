/**
 * Het nalezen tegen een echte database: ophalen houdt status en notities
 * vast, elke wijziging komt in het logboek, akkoord is aan een beheerder, en
 * de database weigert een akkoord zonder moment.
 *
 * Zonder DATABASE_URL slaat dit bestand zichzelf over; de regels zelf staan
 * zonder database getest in nalezen.test.ts.
 */
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { isConstraintViolation } from '../db-errors'

const zonderDb = !process.env.DATABASE_URL
const t = Date.now()
const pad = (p: string) => `/test-nalezen-${t}${p}`

async function modules() {
  const [{ db, client }, schema, nalezen, { eq, like }] = await Promise.all([
    import('../../db'),
    import('../../db/schema'),
    import('../marketing/nalezen'),
    import('drizzle-orm'),
  ])
  return { db, client, schema, nalezen, eq, like }
}

const gebruikers: string[] = []
after(async () => {
  if (zonderDb) return
  const { db, client, schema, like, eq } = await modules()
  await db.delete(schema.websitePages).where(like(schema.websitePages.path, `/test-nalezen-${t}%`))
  for (const id of gebruikers) await db.delete(schema.users).where(eq(schema.users.id, id))
  await client.end()
})

test('ophalen, nalezen en akkoord, met logboek', { skip: zonderDb && 'geen DATABASE_URL' }, async () => {
  const { db, schema, nalezen, eq, like } = await modules()
  const [s] = await db.insert(schema.users).values({ email: `nalezen-staff-${t}@jr.test`, name: 'Expert', role: 'staff' }).returning()
  const [a] = await db.insert(schema.users).values({ email: `nalezen-admin-${t}@jr.test`, name: 'Jim', role: 'admin' }).returning()
  gebruikers.push(s!.id, a!.id)
  const staff = { id: s!.id, role: 'staff' }, admin = { id: a!.id, role: 'admin' }

  // De echte tabel kan andere pagina's bevatten; die zouden als "weg" gemarkeerd
  // worden. Daarom alleen op een lege tabel draaien, of anders deze stap overslaan.
  const anderen = await db.select({ id: schema.websitePages.id }).from(schema.websitePages).limit(1)
  if (anderen.length) return

  const eerste = await nalezen.synchroniseer([
    { pad: pad('/seo'), titel: 'SEO', soort: 'Dienst', onderdeel: 'Search' },
    { pad: pad('/roas'), titel: 'ROAS', soort: 'Kennisbank', onderdeel: 'Kennisbank' },
  ])
  assert.deepEqual(eerste, { totaal: 2, nieuw: 2, terug: 0, weg: 0 })
  const rijen = await db.select().from(schema.websitePages).where(like(schema.websitePages.path, `/test-nalezen-${t}%`))
  const seo = rijen.find((r) => r.path === pad('/seo'))!
  assert.equal(seo.status, 'te_lezen')

  // Een medewerker mag lezen en notities zetten, geen akkoord geven.
  await nalezen.wijzigPaginas([seo.id], { status: 'aanpassen', notes: 'Tweede alinea klopt niet' }, staff)
  await assert.rejects(nalezen.wijzigPaginas([seo.id], { status: 'akkoord' }, staff), /beheerder/)
  await nalezen.wijzigPaginas([seo.id], { status: 'akkoord' }, admin)

  // Opnieuw ophalen: nieuwe titel, ROAS weg, status en notities blijven.
  const tweede = await nalezen.synchroniseer([{ pad: pad('/seo'), titel: 'SEO nieuw', soort: 'Dienst', onderdeel: 'Search' }])
  assert.deepEqual(tweede, { totaal: 1, nieuw: 0, terug: 0, weg: 1 })
  const [na] = await db.select().from(schema.websitePages).where(eq(schema.websitePages.id, seo.id))
  assert.equal(na!.title, 'SEO nieuw')
  assert.equal(na!.status, 'akkoord')
  assert.equal(na!.notes, 'Tweede alinea klopt niet')
  assert.equal(na!.approvedBy, admin.id)

  const akkoord = await nalezen.akkoordVoorSite()
  assert.deepEqual(akkoord.map((p) => [p.pad, p.door]), [[pad('/seo'), 'Jim']])

  const log = await nalezen.logboek([seo.id])
  assert.deepEqual(log.map((e) => [e.status, e.door]).reverse(), [['aanpassen', 'Expert'], ['akkoord', 'Jim']])

  // De database zelf weigert een akkoord zonder moment.
  await assert.rejects(
    db.update(schema.websitePages).set({ approvedAt: null }).where(eq(schema.websitePages.id, seo.id)),
    (e: unknown) => isConstraintViolation(e, 'website_page_akkoord_wie_wanneer'),
  )
})
