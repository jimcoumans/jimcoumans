/**
 * Intelligence tegen een echte database: een afgeronde Intelligence-aanvraag
 * wordt meteen een bedrijf met concurrenten, een meetset en een
 * klantaccount, met een uitnodiging. Herhalen geeft niets dubbel, er gaat
 * hooguit één uitnodiging per 24 uur, en een collega of een klant van een
 * ander bedrijf wordt nooit aangepast.
 *
 * Zonder DATABASE_URL slaat dit bestand zichzelf over; de regels zelf staan
 * zonder database getest in intelligence.test.ts.
 */
import { test, after } from 'node:test'
import assert from 'node:assert/strict'

const zonderDb = !process.env.DATABASE_URL
const t = Date.now()
const mail = (n: string) => `intel-${n}-${t}@jr.test`
const UUR = 60 * 60 * 1000

async function modules() {
  const [{ db, client }, schema, aanvragen, intelligence, { eq, like, inArray, and }] = await Promise.all([
    import('../../db'),
    import('../../db/schema'),
    import('../marketing/aanvragen'),
    import('../marketing/intelligence'),
    import('drizzle-orm'),
  ])
  return { db, client, schema, aanvragen, intelligence, eq, like, inArray, and }
}

const gebruikers: string[] = []
const bedrijven: string[] = []
after(async () => {
  if (zonderDb) return
  const { db, client, schema, like, inArray, eq } = await modules()
  const rijen = await db.select({ org: schema.websiteAanvragen.organizationId }).from(schema.websiteAanvragen).where(like(schema.websiteAanvragen.email, `intel-%-${t}@jr.test`))
  const ids = [...new Set([...bedrijven, ...rijen.map((r) => r.org).filter((x): x is string => !!x)])]
  await db.delete(schema.websiteAanvragen).where(like(schema.websiteAanvragen.email, `intel-%-${t}@jr.test`))
  if (ids.length) {
    await db.delete(schema.deals).where(inArray(schema.deals.organizationId, ids))
    await db.delete(schema.organizations).where(inArray(schema.organizations.id, ids))
  }
  await db.delete(schema.loginTokens).where(like(schema.loginTokens.email, `intel-%-${t}@jr.test`))
  for (const id of gebruikers) await db.delete(schema.users).where(eq(schema.users.id, id))
  await client.end()
})

/** Een Intelligence-aanvraag van begin tot eind, zoals de website hem stuurt. */
async function vraagAan(email: string, antwoorden: Record<string, string>, nu = new Date()) {
  const { aanvragen } = await modules()
  const s = await aanvragen.startAanvraag({ soort: 'intelligence', email, bron: '/intelligence', utm: null, lijktBot: false }, nu)
  await aanvragen.vulAanvraagAan({ id: s.id, sleutel: s.sleutel, antwoorden, stap: 4, afgerond: true }, nu)
  return s
}

test('afronden koppelt meteen: bedrijf, concurrenten, meetset, account en uitnodiging; herhalen geeft niets dubbel', { skip: zonderDb && 'geen DATABASE_URL' }, async () => {
  const { db, schema, aanvragen, intelligence, eq, and } = await modules()
  delete process.env.INTELLIGENCE_AUTO_UITNODIGEN
  const nu = new Date()
  const email = mail('piet')
  const s = await vraagAan(email, {
    website: `www.hotelzuid-${t}.nl`,
    naam: 'Piet Jansen',
    bedrijfsnaam: `Hotel Zuid ${t}`,
    concurrenten: 'De Kroon\nHotel Noord, hotel noord\n- Brasserie Oost',
  }, nu)

  const [a] = await db.select().from(schema.websiteAanvragen).where(eq(schema.websiteAanvragen.id, s.id))
  assert.ok(a!.organizationId, 'de aanvraag hangt aan het bedrijf')
  const orgId = a!.organizationId!
  bedrijven.push(orgId)
  const [org] = await db.select().from(schema.organizations).where(eq(schema.organizations.id, orgId))
  assert.equal(org!.name, `Hotel Zuid ${t}`)
  assert.equal(org!.status, 'prospect')
  assert.equal(org!.leadSource, 'inbound')
  assert.equal(org!.website, `https://www.hotelzuid-${t}.nl`)
  assert.equal(org!.intelligenceStatus, 'aangevraagd')
  assert.ok(org!.intelligenceSinds)
  assert.ok(a!.dealId, 'er is een deal')
  assert.equal(a!.status, 'in_behandeling')

  const conc = await db.select().from(schema.competitors).where(eq(schema.competitors.organizationId, orgId))
  assert.deepEqual(conc.map((c) => c.name).sort(), ['Brasserie Oost', 'De Kroon', 'Hotel Noord'])
  assert.ok(conc.every((c) => c.website === null))

  const sets = await db.select().from(schema.aiMeetsets).where(eq(schema.aiMeetsets.organizationId, orgId))
  assert.equal(sets.length, 1)
  assert.deepEqual(sets[0]!.merknamen, [`Hotel Zuid ${t}`, `hotelzuid-${t}.nl`])
  assert.deepEqual([...sets[0]!.concurrenten].sort(), ['Brasserie Oost', 'De Kroon', 'Hotel Noord'])

  const [u] = await db.select().from(schema.users).where(eq(schema.users.email, email))
  assert.equal(u!.role, 'client')
  assert.equal(u!.organizationId, orgId)
  assert.equal(u!.name, 'Piet Jansen')
  const [contact] = await db.select().from(schema.contacts).where(and(eq(schema.contacts.organizationId, orgId), eq(schema.contacts.email, email)))
  assert.equal(contact!.userId, u!.id)

  const uitnodigingen = await db.select().from(schema.portaalUitnodigingen).where(eq(schema.portaalUitnodigingen.email, email))
  assert.equal(uitnodigingen.length, 1)
  const [token] = await db.select().from(schema.loginTokens).where(eq(schema.loginTokens.email, email))
  assert.ok(token!.expiresAt.getTime() - Date.now() > 2 * 24 * UUR, 'de link in de uitnodiging werkt dagen, geen kwartier')

  // Nog een PATCH met afgerond: niets gebeurt opnieuw.
  const s2 = await aanvragen.startAanvraag({ soort: 'intelligence', email, bron: null, utm: null, lijktBot: false }, nu)
  assert.notEqual(s2.id, s.id)

  // De knop, of een tweede keer koppelen: niets dubbel, en geen tweede uitnodiging binnen 24 uur.
  const staff = await db.insert(schema.users).values({ email: mail('sales'), name: 'Sales', role: 'staff' }).returning()
  gebruikers.push(staff[0]!.id)
  const opnieuw = await intelligence.stuurPortaaltoegang(s.id, { id: staff[0]!.id, role: 'staff' }, new Date(nu.getTime() + UUR))
  assert.equal(opnieuw.koppeling.organisatie.id, orgId)
  assert.equal(opnieuw.koppeling.organisatie.nieuw, false)
  assert.deepEqual(opnieuw.koppeling.concurrenten.nieuw, [])
  assert.equal(opnieuw.koppeling.gebruiker, 'bestaand')
  assert.equal(opnieuw.uitnodiging?.status, 'al_verstuurd')
  assert.equal((await db.select().from(schema.competitors).where(eq(schema.competitors.organizationId, orgId))).length, 3)
  assert.equal((await db.select().from(schema.aiMeetsets).where(eq(schema.aiMeetsets.organizationId, orgId))).length, 1)
  assert.equal((await db.select().from(schema.users).where(eq(schema.users.email, email))).length, 1)
  assert.equal((await db.select().from(schema.portaalUitnodigingen).where(eq(schema.portaalUitnodigingen.email, email))).length, 1)
  assert.equal((await db.select().from(schema.deals).where(eq(schema.deals.organizationId, orgId))).length, 1)

  // Na 24 uur mag het weer.
  const later = await intelligence.stuurPortaaltoegang(s.id, { id: staff[0]!.id, role: 'staff' }, new Date(nu.getTime() + 25 * UUR))
  assert.equal(later.uitnodiging?.status, 'verstuurd')

  // Een klant mag de knop niet gebruiken.
  await assert.rejects(intelligence.stuurPortaaltoegang(s.id, { id: u!.id, role: 'client' }), /team/)

  // Wat de klant ziet.
  const overzicht = await intelligence.leesIntelligence(orgId)
  assert.equal(overzicht?.status, 'aangevraagd')
  assert.deepEqual(overzicht?.concurrenten, ['Brasserie Oost', 'De Kroon', 'Hotel Noord'])
  assert.equal(overzicht?.ai, null)
  assert.equal(overzicht?.gekoppeld.size, 0)

  // Het scherm Aanvragen: het bedrijf, de status en de laatste uitnodiging.
  const rij = (await aanvragen.lijstAanvragen({ soort: 'intelligence' })).find((x) => x.id === s.id)
  assert.equal(rij?.klantId, orgId)
  assert.equal(rij?.intelligenceStatus, 'aangevraagd')
  assert.ok(rij?.laatsteUitnodiging instanceof Date && !Number.isNaN(rij.laatsteUitnodiging.getTime()))

  // Het team zet de status om; de datum van het begin blijft.
  await intelligence.zetIntelligenceStatus(orgId, 'actief', { id: staff[0]!.id, role: 'staff' })
  const [na] = await db.select().from(schema.organizations).where(eq(schema.organizations.id, orgId))
  assert.equal(na!.intelligenceStatus, 'actief')
  assert.equal(na!.intelligenceSinds!.getTime(), org!.intelligenceSinds!.getTime())
  await intelligence.zetIntelligenceStatus(orgId, null, { id: staff[0]!.id, role: 'staff' })
  assert.equal(await intelligence.leesIntelligence(orgId), null)
})

test('een tweede aanmelding bij hetzelfde bedrijf voegt alleen nieuwe concurrenten toe', { skip: zonderDb && 'geen DATABASE_URL' }, async () => {
  const { db, schema, eq } = await modules()
  const eerste = await vraagAan(mail('anna'), { website: `https://bakkerij-${t}.nl`, naam: 'Anna', concurrenten: 'Bakker Bart; De Molen' })
  const [a] = await db.select().from(schema.websiteAanvragen).where(eq(schema.websiteAanvragen.id, eerste.id))
  const orgId = a!.organizationId!
  bedrijven.push(orgId)
  const [org] = await db.select().from(schema.organizations).where(eq(schema.organizations.id, orgId))
  assert.equal(org!.name, `Bakkerij ${t}`, 'zonder bedrijfsnaam een naam uit het domein')

  const tweede = await vraagAan(mail('bram'), { website: `bakkerij-${t}.nl/contact`, naam: 'Bram', concurrenten: 'de molen\nKorenaar' })
  const [b] = await db.select().from(schema.websiteAanvragen).where(eq(schema.websiteAanvragen.id, tweede.id))
  assert.equal(b!.organizationId, orgId, 'hetzelfde domein is hetzelfde bedrijf')
  const conc = await db.select().from(schema.competitors).where(eq(schema.competitors.organizationId, orgId))
  assert.deepEqual(conc.map((c) => c.name).sort(), ['Bakker Bart', 'De Molen', 'Korenaar'])
  const [set] = await db.select().from(schema.aiMeetsets).where(eq(schema.aiMeetsets.organizationId, orgId))
  assert.deepEqual([...set!.concurrenten].sort(), ['Bakker Bart', 'De Molen', 'Korenaar'])
})

test('een collega en een klant van een ander bedrijf worden niet geraakt', { skip: zonderDb && 'geen DATABASE_URL' }, async () => {
  const { db, schema, intelligence, eq } = await modules()
  const [collega] = await db.insert(schema.users).values({ email: mail('collega'), name: 'Collega', role: 'admin' }).returning()
  gebruikers.push(collega!.id)
  const s = await vraagAan(mail('collega'), { website: `https://collega-${t}.nl`, naam: 'Iemand anders', bedrijfsnaam: `Collega BV ${t}` })
  const [na] = await db.select().from(schema.users).where(eq(schema.users.id, collega!.id))
  assert.equal(na!.role, 'admin')
  assert.equal(na!.organizationId, null)
  assert.equal(na!.name, 'Collega')
  assert.equal((await db.select().from(schema.portaalUitnodigingen).where(eq(schema.portaalUitnodigingen.email, mail('collega')))).length, 0)
  const opnieuw = await intelligence.koppelIntelligence(s.id, { door: null, uitnodigen: 'ja' })
  assert.equal(opnieuw.koppeling.gebruiker, 'niet')
  assert.match(opnieuw.koppeling.waarschuwingen.join(' '), /collega/)
  assert.equal(opnieuw.uitnodiging?.status, 'geen_account')

  // Een klant van een ander bedrijf blijft bij dat bedrijf.
  const [ander] = await db.insert(schema.organizations).values({ slug: `ander-${t}`, name: `Ander ${t}` }).returning()
  bedrijven.push(ander!.id)
  const [klant] = await db.insert(schema.users).values({ email: mail('klant'), role: 'client', organizationId: ander!.id }).returning()
  await vraagAan(mail('klant'), { website: `https://nieuw-${t}.nl`, bedrijfsnaam: `Nieuw ${t}` })
  const [klantNa] = await db.select().from(schema.users).where(eq(schema.users.id, klant!.id))
  assert.equal(klantNa!.organizationId, ander!.id)
  assert.equal((await db.select().from(schema.portaalUitnodigingen).where(eq(schema.portaalUitnodigingen.email, mail('klant')))).length, 0)
})

test('automatisch uitnodigen uit: wel koppelen, geen mail; de knop verstuurt hem wel', { skip: zonderDb && 'geen DATABASE_URL' }, async () => {
  const { db, schema, intelligence, eq } = await modules()
  process.env.INTELLIGENCE_AUTO_UITNODIGEN = 'uit'
  try {
    const email = mail('stil')
    const s = await vraagAan(email, { website: `https://stil-${t}.nl`, bedrijfsnaam: `Stil ${t}` })
    const [u] = await db.select().from(schema.users).where(eq(schema.users.email, email))
    assert.equal(u!.role, 'client')
    assert.equal((await db.select().from(schema.portaalUitnodigingen).where(eq(schema.portaalUitnodigingen.email, email))).length, 0)
    const [staff] = await db.insert(schema.users).values({ email: mail('knop'), role: 'staff' }).returning()
    gebruikers.push(staff!.id)
    const knop = await intelligence.stuurPortaaltoegang(s.id, { id: staff!.id, role: 'staff' })
    assert.equal(knop.uitnodiging?.status, 'verstuurd')
    assert.equal((await db.select().from(schema.portaalUitnodigingen).where(eq(schema.portaalUitnodigingen.email, email))).length, 1)
  } finally {
    delete process.env.INTELLIGENCE_AUTO_UITNODIGEN
  }
})
