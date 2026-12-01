/**
 * Niets overschrijven en dubbelen samenvoegen, tegen een echte database.
 *
 * - Een account toevoegen op een bestaand mailadres verandert niets aan dat
 *   account, ook niet bij een collega of een klant van een ander bedrijf.
 * - Bedrijven samenvoegen: verwijzingen verhuizen, gevulde velden blijven,
 *   lege worden aangevuld, botsingen blijven bij het opgaande bedrijf staan,
 *   en de voorvertoning verandert niets.
 * - Wat niet veilig kan, wordt geweigerd zonder iets te veranderen.
 * - Contactpersonen en klantaccounts alleen binnen hetzelfde bedrijf;
 *   collega's nooit.
 *
 * Zonder DATABASE_URL slaat dit bestand zichzelf over.
 */
import { test, after } from 'node:test'
import assert from 'node:assert/strict'

const zonderDb = !process.env.DATABASE_URL
const t = Date.now()

async function modules() {
  const [{ db, client }, schema, sv, na, { eq, inArray, and, sql }] = await Promise.all([
    import('../../db'),
    import('../../db/schema'),
    import('../samenvoegen'),
    import('../nieuw-account'),
    import('drizzle-orm'),
  ])
  return { db, client, schema, sv, na, eq, inArray, and, sql }
}

const orgs: string[] = []
const gebruikers: string[] = []
after(async () => {
  if (zonderDb) return
  const { db, client, schema, inArray } = await modules()
  if (orgs.length) {
    await db.delete(schema.invoices).where(inArray(schema.invoices.organizationId, orgs))
    await db.delete(schema.organizations).where(inArray(schema.organizations.id, orgs))
  }
  if (gebruikers.length) await db.delete(schema.users).where(inArray(schema.users.id, gebruikers))
  await client.end()
})

async function maakOrg(waarden: Record<string, unknown>) {
  const { db, schema } = await modules()
  const [o] = await db
    .insert(schema.organizations)
    .values({ slug: `sv-${t}-${orgs.length}`, name: `Samenvoegen ${t} ${orgs.length}`, ...waarden } as typeof schema.organizations.$inferInsert)
    .returning()
  orgs.push(o!.id)
  return o!
}

async function maakStaff(rol: 'staff' | 'admin' = 'staff') {
  const { db, schema } = await modules()
  const [s] = await db.insert(schema.users).values({ email: `sv-${rol}-${t}-${gebruikers.length}@jr.test`, name: 'Collega Origineel', role: rol }).returning()
  gebruikers.push(s!.id)
  return s!
}

test('een account toevoegen op een bestaand mailadres verandert niets', { skip: zonderDb && 'geen DATABASE_URL' }, async () => {
  const { db, schema, na, eq } = await modules()
  const a = await maakOrg({})
  const b = await maakOrg({})
  const admin = await maakStaff('admin')

  // Een collega blijft collega, met zijn eigen naam en zonder bedrijf.
  const r1 = await na.maakAccountAlsNieuw({ email: admin.email, name: 'Iemand Anders', role: 'client', organizationId: a.id })
  assert.equal(r1.status, 'bestaat')
  const [naAdmin] = await db.select().from(schema.users).where(eq(schema.users.id, admin.id))
  assert.equal(naAdmin!.role, 'admin')
  assert.equal(naAdmin!.organizationId, null)
  assert.equal(naAdmin!.name, 'Collega Origineel')
  if (r1.status === 'bestaat') {
    assert.match(na.meldingBestaandAccount(r1.account, a.id), /Er bestaat al een account met dit mailadres\. Het hoort bij een collega\. Er is niets aangepast\./)
    assert.deepEqual(na.linkNaarAccount(r1.account), { href: `/beheer/medewerkers/${admin.id}`, tekst: 'Bekijk deze collega' })
  }

  // Een nieuwe klantgebruiker.
  const mail = `sv-klant-${t}@voorbeeld.test`
  const r2 = await na.maakAccountAlsNieuw({ email: mail, name: 'Klant Een', role: 'client', organizationId: a.id })
  assert.equal(r2.status, 'nieuw')
  await db.update(schema.users).set({ disabledAt: new Date() }).where(eq(schema.users.email, mail))

  // Dezelfde klant bij een ander bedrijf: niet verplaatst, niet hernoemd, niet vrijgegeven.
  const r3 = await na.maakAccountAlsNieuw({ email: mail, name: 'Nieuwe Naam', role: 'client', organizationId: b.id })
  assert.equal(r3.status, 'bestaat')
  const [klant] = await db.select().from(schema.users).where(eq(schema.users.email, mail))
  assert.equal(klant!.organizationId, a.id)
  assert.equal(klant!.name, 'Klant Een')
  assert.notEqual(klant!.disabledAt, null)
  if (r3.status === 'bestaat') {
    assert.match(na.meldingBestaandAccount(r3.account, b.id), new RegExp(`Het hoort bij ${a.name}\\.`))
    assert.match(na.meldingBestaandAccount(r3.account, a.id), /^Dit mailadres heeft al een account bij deze klant\. Het account is geblokkeerd/)
    assert.equal(na.linkNaarAccount(r3.account)?.href, `/beheer/klanten/${a.slug}?tab=contacten`)
  }

  // Een klantadres als collega toevoegen: ook niets aangepast.
  const r4 = await na.maakAccountAlsNieuw({ email: mail, name: null, role: 'staff', organizationId: null })
  assert.equal(r4.status, 'bestaat')
  const [nogKlant] = await db.select().from(schema.users).where(eq(schema.users.email, mail))
  assert.equal(nogKlant!.role, 'client')
})

test('website uit de vragenlijst vult alleen een lege website', { skip: zonderDb && 'geen DATABASE_URL' }, async () => {
  const { db, schema, eq } = await modules()
  const { websiteOpKlantkaart } = await import('../formulieren')
  const gevuld = await maakOrg({ website: 'https://bestaand.nl' })
  const leeg = await maakOrg({ website: '' })
  await websiteOpKlantkaart(gevuld.id, { website: 'https://nieuw.nl' } as never)
  await websiteOpKlantkaart(leeg.id, { website: 'https://nieuw.nl' } as never)
  const [a] = await db.select().from(schema.organizations).where(eq(schema.organizations.id, gevuld.id))
  const [b] = await db.select().from(schema.organizations).where(eq(schema.organizations.id, leeg.id))
  assert.equal(a!.website, 'https://bestaand.nl', 'publieke invoer overschrijft niets')
  assert.equal(b!.website, 'https://nieuw.nl', 'maar vult wel aan')
})

test('elke verwijzing naar een bedrijf, contact of account is een enkele kolom', { skip: zonderDb && 'geen DATABASE_URL' }, async () => {
  // Samenvoegen leest de foreign keys uit de database. Een sleutel over twee
  // kolommen zou het missen; die bestaan nu niet, en deze test zorgt dat dat zo blijft.
  const { db, sql } = await modules()
  const rijen = await db.execute<{ n: number }>(sql`
    SELECT count(*)::int AS n FROM pg_constraint
    WHERE contype = 'f' AND confrelid IN ('public.organizations'::regclass, 'public.contacts'::regclass, 'public.users'::regclass)
      AND array_length(conkey, 1) > 1`)
  assert.equal(Number(rijen[0]!.n), 0)
})

test('bedrijven samenvoegen: voorvertoning, verhuizen, aanvullen en niets overschrijven', { skip: zonderDb && 'geen DATABASE_URL' }, async () => {
  const { db, schema, sv, eq, and } = await modules()
  const staff = await maakStaff()
  const door = { id: staff.id, role: 'staff' }

  const blijft = await maakOrg({ website: 'https://blijft.nl', phone: null, customerNumber: `K-${t}-1`, notes: 'Blijft staan' })
  const gaatOp = await maakOrg({ website: 'https://ander.nl', phone: '045 123', city: 'Hulsberg', customerNumber: `K-${t}-2`, moneybirdContactId: `mb-${t}`, notes: 'Van het andere' })

  const [vastA] = await db.insert(schema.contacts).values({ organizationId: blijft.id, name: 'Vaste A', isPrimary: true }).returning()
  const [vastB] = await db.insert(schema.contacts).values({ organizationId: gaatOp.id, name: 'Vaste B', email: 'b@ander.nl', isPrimary: true }).returning()
  await db.insert(schema.contacts).values({ organizationId: gaatOp.id, name: 'Tweede B' })
  const [klantB] = await db.insert(schema.users).values({ email: `sv-b-${t}@ander.nl`, role: 'client', organizationId: gaatOp.id }).returning()
  gebruikers.push(klantB!.id)
  await db.insert(schema.competitors).values([
    { organizationId: blijft.id, name: 'Concurrent X' },
    { organizationId: gaatOp.id, name: 'concurrent x ' },
    { organizationId: gaatOp.id, name: 'Concurrent Y' },
  ])
  await db.insert(schema.analyticsConnections).values([
    { organizationId: blijft.id, source: 'ga4', externalId: 'ga-blijft' },
    { organizationId: gaatOp.id, source: 'ga4', externalId: 'ga-ander' },
    { organizationId: gaatOp.id, source: 'ahrefs', externalId: 'ahrefs-ander' },
  ])
  const [stage] = await db.select().from(schema.pipelineStages).limit(1)
  const [deal] = await db.insert(schema.deals).values({ organizationId: gaatOp.id, stageId: stage!.id, title: 'Deal B', contactId: vastB!.id }).returning()
  await db.insert(schema.wallets).values({ organizationId: gaatOp.id, name: 'Lege wallet' })

  // Een collega die nergens bij hoort, blijft onaangeroerd.
  const voor = await db.select().from(schema.users).where(eq(schema.users.id, staff.id))

  /* --- Voorvertoning: niets verandert --- */
  const proef = await sv.voorvertoning('bedrijf', blijft.id, gaatOp.id, door)
  assert.deepEqual(proef.geweigerd, [])
  const telling = (wat: string) => proef.verhuist.find((x) => x.wat === wat)?.aantal
  assert.equal(telling('Contactpersonen'), 2)
  assert.equal(telling('Klantaccounts'), 1)
  assert.equal(telling('Deals'), 1)
  assert.equal(telling('Concurrenten'), 1)
  assert.equal(telling('Koppelingen (Analytics, Ads, Search Console)'), 1)
  assert.deepEqual(proef.achtergebleven.find((x) => x.wat.startsWith('Koppelingen')), { wat: 'Koppelingen (Analytics, Ads, Search Console)', aantal: 1 })
  assert.deepEqual(proef.achtergebleven.find((x) => x.wat === 'Concurrenten'), { wat: 'Concurrenten', aantal: 1 })
  assert.ok(proef.aangevuld.some((x) => x.veld === 'Telefoon' && x.waarde === '045 123'))
  assert.ok(proef.aangevuld.some((x) => x.veld === 'Moneybird-contact'))
  assert.ok(proef.verschillen.some((x) => x.veld === 'Website' && x.blijft === 'https://blijft.nl' && x.gaatOp === 'https://ander.nl'))
  assert.ok(proef.verschillen.some((x) => x.veld === 'Klantnummer'))
  assert.ok(proef.opmerkingen.some((x) => x.includes('Vaste B')))
  const [nogB] = await db.select().from(schema.deals).where(eq(schema.deals.id, deal!.id))
  assert.equal(nogB!.organizationId, gaatOp.id, 'de voorvertoning verandert niets')
  const [nogOrg] = await db.select().from(schema.organizations).where(eq(schema.organizations.id, gaatOp.id))
  assert.equal(nogOrg!.samengevoegdIn, null)

  /* --- Echt samenvoegen --- */
  const v = await sv.voegSamen('bedrijf', blijft.id, gaatOp.id, door)
  assert.deepEqual(v.verhuist, proef.verhuist, 'de voorvertoning klopt met wat er gebeurt')

  const [a] = await db.select().from(schema.organizations).where(eq(schema.organizations.id, blijft.id))
  const [b] = await db.select().from(schema.organizations).where(eq(schema.organizations.id, gaatOp.id))
  assert.equal(a!.website, 'https://blijft.nl', 'gevuld blijft gevuld')
  assert.equal(a!.notes, 'Blijft staan')
  assert.equal(a!.customerNumber, `K-${t}-1`)
  assert.equal(a!.phone, '045 123', 'leeg wordt aangevuld')
  assert.equal(a!.city, 'Hulsberg')
  assert.equal(a!.moneybirdContactId, `mb-${t}`)
  assert.equal(b!.samengevoegdIn, a!.id)
  assert.notEqual(b!.archivedAt, null)
  assert.equal(b!.moneybirdContactId, null, 'een unieke sleutel verhuist')
  assert.equal(b!.customerNumber, `K-${t}-2`, 'een botsend klantnummer blijft bij het opgegane bedrijf bewaard')
  assert.equal(b!.website, 'https://ander.nl', 'het opgegane bedrijf houdt zijn gegevens')

  const contactenA = await db.select().from(schema.contacts).where(eq(schema.contacts.organizationId, blijft.id))
  assert.equal(contactenA.length, 3)
  assert.equal(contactenA.filter((c) => c.isPrimary).map((c) => c.id).join(), vastA!.id, 'één vaste contactpersoon')
  const [k] = await db.select().from(schema.users).where(eq(schema.users.id, klantB!.id))
  assert.equal(k!.organizationId, blijft.id)
  assert.equal(k!.role, 'client')
  const [d] = await db.select().from(schema.deals).where(eq(schema.deals.id, deal!.id))
  assert.equal(d!.organizationId, blijft.id)
  assert.equal(d!.contactId, vastB!.id)
  const concA = await db.select().from(schema.competitors).where(eq(schema.competitors.organizationId, blijft.id))
  assert.deepEqual(concA.map((c) => c.name).sort(), ['Concurrent X', 'Concurrent Y'])
  const koppA = await db.select().from(schema.analyticsConnections).where(eq(schema.analyticsConnections.organizationId, blijft.id))
  assert.deepEqual(koppA.map((x) => `${x.source}:${x.externalId}`).sort(), ['ahrefs:ahrefs-ander', 'ga4:ga-blijft'], 'het blijvende wint')
  const koppB = await db.select().from(schema.analyticsConnections).where(eq(schema.analyticsConnections.organizationId, gaatOp.id))
  assert.deepEqual(koppB.map((x) => x.externalId), ['ga-ander'], 'het andere is niet weggegooid')

  const log = await db.select().from(schema.activities).where(and(eq(schema.activities.organizationId, blijft.id), eq(schema.activities.userId, staff.id)))
  assert.equal(log.length, 1)
  assert.match(log[0]!.subject, /is samengevoegd met/)
  assert.match(log[0]!.body ?? '', /Aangevuld: Telefoon: 045 123/)

  const na = await db.select().from(schema.users).where(eq(schema.users.id, staff.id))
  assert.deepEqual(na, voor, 'een collega wordt niet geraakt')

  // Twee keer kan niet.
  await assert.rejects(sv.voegSamen('bedrijf', blijft.id, gaatOp.id, door), /al samengevoegd/)
  // Een opgegaan bedrijf staat niet meer tussen de keuzes en is geen dubbel meer.
  const keuzes = await sv.keuzes('bedrijf', null)
  assert.equal(keuzes.some((x) => x.id === gaatOp.id), false)
})

test('wat niet veilig kan, wordt geweigerd en verandert niets', { skip: zonderDb && 'geen DATABASE_URL' }, async () => {
  const { db, schema, sv, eq } = await modules()
  const staff = await maakStaff()
  const door = { id: staff.id, role: 'staff' }

  const a = await maakOrg({ moneybirdContactId: `mb-a-${t}` })
  const b = await maakOrg({ moneybirdContactId: `mb-b-${t}`, phone: '06' })
  await db.insert(schema.contacts).values({ organizationId: b.id, name: 'Blijft bij B' })
  const proef = await sv.voorvertoning('bedrijf', a.id, b.id, door)
  assert.match(proef.geweigerd.join(' '), /ander contact in Moneybird/)
  assert.deepEqual(proef.verhuist, [], 'bij een weigering wordt niets geprobeerd')
  await assert.rejects(sv.voegSamen('bedrijf', a.id, b.id, door), /Moneybird/)
  const [naA] = await db.select().from(schema.organizations).where(eq(schema.organizations.id, a.id))
  assert.equal(naA!.phone, null)
  const cB = await db.select().from(schema.contacts).where(eq(schema.contacts.organizationId, b.id))
  assert.equal(cB.length, 1)

  // Dezelfde factuurnummers.
  const c = await maakOrg({})
  const d = await maakOrg({})
  await db.insert(schema.invoices).values([
    { organizationId: c.id, number: `F-${t}`, amountExclVatCents: 100, issuedOn: new Date() },
    { organizationId: d.id, number: `F-${t}`, amountExclVatCents: 200, issuedOn: new Date() },
  ])
  await assert.rejects(sv.voegSamen('bedrijf', c.id, d.id, door), /factuur met hetzelfde nummer/)

  // Een klant mag niet samenvoegen.
  await assert.rejects(sv.voorvertoning('bedrijf', c.id, d.id, { id: staff.id, role: 'client' }), /Alleen het team/)
})

test('contactpersonen en accounts alleen binnen hetzelfde bedrijf, collega’s nooit', { skip: zonderDb && 'geen DATABASE_URL' }, async () => {
  const { db, schema, sv, eq } = await modules()
  const staff = await maakStaff()
  const collega = await maakStaff()
  const door = { id: staff.id, role: 'staff' }
  const o = await maakOrg({})
  const ander = await maakOrg({})

  /* --- Contactpersonen --- */
  const [c1] = await db.insert(schema.contacts).values({ organizationId: o.id, name: 'Jan Jansen', jobTitle: 'Eigenaar' }).returning()
  const [c2] = await db.insert(schema.contacts).values({ organizationId: o.id, name: 'jan jansen', jobTitle: 'Directeur', email: 'jan@o.nl', isPrimary: true, birthDay: 2, birthMonth: 3 }).returning()
  const [c3] = await db.insert(schema.contacts).values({ organizationId: ander.id, name: 'Jan Jansen' }).returning()
  const dubbel = await sv.dubbeleContacten(o.id)
  assert.equal(dubbel.length, 1)

  const weg = await sv.voorvertoning('contact', c1!.id, c3!.id, door)
  assert.match(weg.geweigerd.join(' '), /binnen hetzelfde bedrijf/)

  await sv.voegSamen('contact', c1!.id, c2!.id, door)
  const [n1] = await db.select().from(schema.contacts).where(eq(schema.contacts.id, c1!.id))
  const [n2] = await db.select().from(schema.contacts).where(eq(schema.contacts.id, c2!.id))
  assert.equal(n1!.jobTitle, 'Eigenaar', 'gevuld blijft')
  assert.equal(n1!.email, 'jan@o.nl', 'leeg wordt aangevuld')
  assert.equal(n1!.birthDay, 2)
  assert.equal(n1!.isPrimary, true, 'de rol van vaste contactpersoon gaat mee')
  assert.equal(n2!.isPrimary, false)
  assert.equal(n2!.active, false)
  assert.equal(n2!.samengevoegdIn, c1!.id)
  assert.equal(n2!.email, 'jan@o.nl', 'het opgegane contact blijft bewaard')

  /* --- Accounts --- */
  const [u1] = await db.insert(schema.users).values({ email: `sv-u1-${t}@o.nl`, role: 'client', organizationId: o.id }).returning()
  const [u2] = await db.insert(schema.users).values({ email: `sv-u2-${t}@o.nl`, role: 'client', organizationId: o.id, name: 'Jan', phone: '06 1' }).returning()
  const [u3] = await db.insert(schema.users).values({ email: `sv-u3-${t}@ander.nl`, role: 'client', organizationId: ander.id }).returning()
  gebruikers.push(u1!.id, u2!.id, u3!.id)
  await db.update(schema.contacts).set({ userId: u2!.id }).where(eq(schema.contacts.id, c1!.id))

  await assert.rejects(sv.voorvertoning('account', u1!.id, collega.id, door), /collega’s worden nooit samengevoegd/)
  await assert.rejects(sv.voegSamen('account', collega.id, u1!.id, door), /collega’s worden nooit samengevoegd/)
  const [colNa] = await db.select().from(schema.users).where(eq(schema.users.id, collega.id))
  assert.equal(colNa!.samengevoegdIn, null)
  assert.equal(colNa!.disabledAt, null)

  const anderBedrijf = await sv.voorvertoning('account', u1!.id, u3!.id, door)
  assert.match(anderBedrijf.geweigerd.join(' '), /binnen hetzelfde bedrijf/)

  await sv.voegSamen('account', u1!.id, u2!.id, door)
  const [a1] = await db.select().from(schema.users).where(eq(schema.users.id, u1!.id))
  const [a2] = await db.select().from(schema.users).where(eq(schema.users.id, u2!.id))
  assert.equal(a1!.name, 'Jan')
  assert.equal(a1!.phone, '06 1')
  assert.equal(a1!.disabledAt, null)
  assert.equal(a2!.samengevoegdIn, u1!.id)
  assert.notEqual(a2!.disabledAt, null, 'het opgegane account kan niet meer inloggen')
  assert.equal(a2!.email, `sv-u2-${t}@o.nl`, 'en blijft bewaard')
  const [cNa] = await db.select().from(schema.contacts).where(eq(schema.contacts.id, c1!.id))
  assert.equal(cNa!.userId, u1!.id, 'de contactpersoon wijst nu naar het blijvende account')
})
