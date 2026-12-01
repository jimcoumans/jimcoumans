/**
 * Aanvragen en "Uit de praktijk" tegen een echte database: starten,
 * hergebruiken binnen 24 uur, aanvullen alleen met de juiste sleutel,
 * samenvoegen, een deal maken die koppelt aan wat er al is, en het
 * praktijkvoorbeeld met logboek en openbare lijst.
 *
 * Zonder DATABASE_URL slaat dit bestand zichzelf over; de regels zelf staan
 * zonder database getest in aanvragen.test.ts.
 */
import { test, after } from 'node:test'
import assert from 'node:assert/strict'

const zonderDb = !process.env.DATABASE_URL
const t = Date.now()
const mail = (n: string) => `aanvraag-${n}-${t}@jr.test`

async function modules() {
  const [{ db, client }, schema, aanvragen, nalezen, { eq, like, inArray }] = await Promise.all([
    import('../../db'),
    import('../../db/schema'),
    import('../marketing/aanvragen'),
    import('../marketing/nalezen'),
    import('drizzle-orm'),
  ])
  return { db, client, schema, aanvragen, nalezen, eq, like, inArray }
}

const gebruikers: string[] = []
const bedrijven: string[] = []
after(async () => {
  if (zonderDb) return
  const { db, client, schema, like, eq, inArray } = await modules()
  await db.delete(schema.websiteAanvragen).where(like(schema.websiteAanvragen.email, `aanvraag-%-${t}@jr.test`))
  if (bedrijven.length) await db.delete(schema.organizations).where(inArray(schema.organizations.id, bedrijven))
  await db.delete(schema.websitePages).where(like(schema.websitePages.path, `/test-praktijk-${t}%`))
  for (const id of gebruikers) await db.delete(schema.users).where(eq(schema.users.id, id))
  await client.end()
})

test('starten, hergebruiken, aanvullen met de sleutel', { skip: zonderDb && 'geen DATABASE_URL' }, async () => {
  const { db, schema, aanvragen, eq } = await modules()
  const nu = new Date()
  const start = { soort: 'past_het' as const, email: mail('jan'), bron: '/past-het-bij-ons', utm: { utm_source: 'google' }, lijktBot: false }

  const eerste = await aanvragen.startAanvraag(start, nu)
  assert.equal(eerste.hergebruikt, false)
  const [rij] = await db.select().from(schema.websiteAanvragen).where(eq(schema.websiteAanvragen.id, eerste.id))
  assert.equal(rij!.email, start.email)
  assert.notEqual(rij!.sleutelHash, eerste.sleutel)

  // Binnen 24 uur opnieuw: dezelfde aanvraag, een nieuwe sleutel; de oude werkt niet meer.
  const tweede = await aanvragen.startAanvraag(start, new Date(nu.getTime() + 60 * 60 * 1000))
  assert.equal(tweede.id, eerste.id)
  assert.equal(tweede.hergebruikt, true)
  assert.notEqual(tweede.sleutel, eerste.sleutel)
  await assert.rejects(
    aanvragen.vulAanvraagAan({ id: eerste.id, sleutel: eerste.sleutel, antwoorden: { naam: 'Jan' }, stap: 1, afgerond: false }),
    aanvragen.SleutelFout,
  )

  // Een andere soort is een andere aanvraag.
  const ander = await aanvragen.startAanvraag({ ...start, soort: 'intelligence' }, nu)
  assert.notEqual(ander.id, eerste.id)

  // Aanvullen: samenvoegen, stap gaat niet terug, afgerond blijft.
  await aanvragen.vulAanvraagAan({ id: tweede.id, sleutel: tweede.sleutel, antwoorden: { naam: 'Jan de Vries', bedrijfsnaam: 'Oud' }, stap: 2, afgerond: false })
  await aanvragen.vulAanvraagAan({ id: tweede.id, sleutel: tweede.sleutel, antwoorden: { bedrijfsnaam: `Test Hotel ${t}`, website: `https://www.testhotel-${t}.nl` }, stap: 1, afgerond: true })
  const [na] = await db.select().from(schema.websiteAanvragen).where(eq(schema.websiteAanvragen.id, tweede.id))
  assert.deepEqual(na!.antwoorden, { naam: 'Jan de Vries', bedrijfsnaam: `Test Hotel ${t}`, website: `https://www.testhotel-${t}.nl` })
  assert.equal(na!.stap, 2)
  assert.equal(na!.afgerond, true)
  assert.ok(na!.afgerondAt)

  // Afgerond: een nieuwe start maakt een nieuwe aanvraag.
  const derde = await aanvragen.startAanvraag(start, new Date(nu.getTime() + 2 * 60 * 60 * 1000))
  assert.notEqual(derde.id, eerste.id)

  // Na 24 uur ook.
  const later = await aanvragen.startAanvraag({ ...start, soort: 'intelligence' }, new Date(nu.getTime() + 25 * 60 * 60 * 1000))
  assert.notEqual(later.id, ander.id)
})

test('maak een deal: bedrijf, contactpersoon en deal, en koppelen aan wat er is', { skip: zonderDb && 'geen DATABASE_URL' }, async () => {
  const { db, schema, aanvragen, eq } = await modules()
  const [s] = await db.insert(schema.users).values({ email: `aanvraag-staff-${t}@jr.test`, name: 'Sales', role: 'staff' }).returning()
  gebruikers.push(s!.id)
  const staff = { id: s!.id, role: 'staff' }
  const [fase] = await db.select().from(schema.pipelineStages).limit(1)
  if (!fase) return // Zonder fases kan er geen deal komen; dat test de pijplijn zelf.

  const a = await aanvragen.startAanvraag({ soort: 'past_het', email: mail('deal'), bron: null, utm: null, lijktBot: false })
  await aanvragen.vulAanvraagAan({ id: a.id, sleutel: a.sleutel, antwoorden: { bedrijfsnaam: `Deal Hotel ${t}`, naam: 'Piet Jansen', telefoon: '0612345678' }, stap: 3, afgerond: true })
  const eerste = await aanvragen.maakDealVanAanvraag(a.id, staff)
  bedrijven.push((await db.select().from(schema.deals).where(eq(schema.deals.id, eerste.dealId)))[0]!.organizationId)
  assert.equal(eerste.nieuwBedrijf, true)
  assert.equal(eerste.nieuwContact, true)
  const [deal] = await db.select().from(schema.deals).where(eq(schema.deals.id, eerste.dealId))
  assert.equal(deal!.source, 'inbound')
  const [rij] = await db.select().from(schema.websiteAanvragen).where(eq(schema.websiteAanvragen.id, a.id))
  assert.equal(rij!.dealId, eerste.dealId)
  await assert.rejects(aanvragen.maakDealVanAanvraag(a.id, staff), /al een deal/)

  // Een tweede aanvraag van hetzelfde mailadres koppelt aan hetzelfde bedrijf en dezelfde persoon.
  const b = await aanvragen.startAanvraag({ soort: 'intelligence', email: mail('deal'), bron: null, utm: null, lijktBot: false })
  const tweede = await aanvragen.maakDealVanAanvraag(b.id, staff)
  assert.equal(tweede.nieuwBedrijf, false)
  assert.equal(tweede.nieuwContact, false)
  const [deal2] = await db.select().from(schema.deals).where(eq(schema.deals.id, tweede.dealId))
  assert.equal(deal2!.organizationId, deal!.organizationId)
  assert.equal(deal2!.contactId, deal!.contactId)

  // Zonder bedrijfsnaam wordt het mailadres de naam.
  const c = await aanvragen.startAanvraag({ soort: 'past_het', email: mail('zonder'), bron: null, utm: null, lijktBot: false })
  const derde = await aanvragen.maakDealVanAanvraag(c.id, staff)
  assert.equal(derde.bedrijf, mail('zonder'))
  bedrijven.push((await db.select().from(schema.deals).where(eq(schema.deals.id, derde.dealId)))[0]!.organizationId)

  // Een klant mag niets.
  await assert.rejects(aanvragen.maakDealVanAanvraag(c.id, { id: s!.id, role: 'client' }), /team/)
})

test('uit de praktijk: apart van de notitie, met logboek, en zo naar de site', { skip: zonderDb && 'geen DATABASE_URL' }, async () => {
  const { db, schema, nalezen, eq } = await modules()
  const [u] = await db.insert(schema.users).values({ email: `aanvraag-jim-${t}@jr.test`, name: 'Jim', role: 'admin' }).returning()
  gebruikers.push(u!.id)
  const jim = { id: u!.id, role: 'admin' }
  const [p] = await db.insert(schema.websitePages).values({ path: `/test-praktijk-${t}`, title: 'ROAS', notes: 'Interne feedback' }).returning()

  assert.equal(await nalezen.wijzigPraktijk(p!.id, '  Zoals een kassabon.  ', jim), true)
  assert.equal(await nalezen.wijzigPraktijk(p!.id, 'Zoals een kassabon.', jim), false)
  const [na] = await db.select().from(schema.websitePages).where(eq(schema.websitePages.id, p!.id))
  assert.equal(na!.practiceText, 'Zoals een kassabon.')
  assert.equal(na!.notes, 'Interne feedback')
  assert.equal(na!.practiceBy, jim.id)

  const lijst = (await nalezen.praktijkVoorSite()).filter((x) => x.pad === p!.path)
  assert.deepEqual(lijst.map((x) => [x.tekst, x.door]), [['Zoals een kassabon.', 'Jim']])
  assert.ok(!JSON.stringify(lijst).includes('Interne feedback'))

  // Leeg haalt het blok weg.
  assert.equal(await nalezen.wijzigPraktijk(p!.id, '', jim), true)
  assert.equal((await nalezen.praktijkVoorSite()).filter((x) => x.pad === p!.path).length, 0)

  const log = await nalezen.logboek([p!.id])
  assert.deepEqual(log.map((e) => e.practiceText).reverse(), ['Zoals een kassabon.', ''])

  await assert.rejects(nalezen.wijzigPraktijk(p!.id, 'x', { id: u!.id, role: 'client' }), /team/)
})
