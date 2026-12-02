/**
 * Het contentmodel van fase 0 tegen een echte database. Wat vast moet liggen:
 * - de openbare API geeft precies de vorm van het contract, per soort en taal;
 * - akkoord: de eigenaar voor zijn eigen item, een beheerder voor alles,
 *   een andere medewerker niet;
 * - talen: een vertaling start als kopie van de nl-versie, heeft een eigen
 *   akkoord en wordt verouderd als nl opnieuw wordt goedgekeurd;
 * - Nalezen: een goedgekeurde nl-versie met een pad telt als akkoord;
 * - import: nooit overschrijven, idempotent, klanten alleen koppelen;
 * - het logo van een klant is alleen openbaar met toestemming.
 *
 * Zonder DATABASE_URL slaat dit bestand zichzelf over; de regels zelf staan
 * zonder database getest in contentmodel.test.ts.
 */
import { test, after } from 'node:test'
import assert from 'node:assert/strict'

const zonderDb = !process.env.DATABASE_URL
const skip = zonderDb && 'geen DATABASE_URL'
const t = Date.now()

async function modules() {
  const [{ db, client }, schema, content, publiek, importen, nalezen, orm, route, logo] = await Promise.all([
    import('../../db'),
    import('../../db/schema'),
    import('../marketing/content'),
    import('../publiek/content'),
    import('../marketing/import'),
    import('../marketing/nalezen'),
    import('drizzle-orm'),
    import('../../app/api/publiek/content/route'),
    import('../../app/api/publiek/afbeelding/[id]/route'),
  ])
  return { db, client, schema, content, publiek, importen, nalezen, orm, route, logo }
}

const items: string[] = [], gebruikers: string[] = [], klanten: string[] = [], assets: string[] = []
after(async () => {
  if (zonderDb) return
  const { db, client, schema, orm } = await modules()
  const { inArray, isNotNull, and } = orm
  // Ook wat de import maakte: alles met de slugs van deze test.
  const geimporteerd = await db.select({ id: schema.marketingContentItems.id }).from(schema.marketingContentItems).where(orm.like(schema.marketingContentItems.slug, `%-${t}`))
  const alle = [...new Set([...items, ...geimporteerd.map((r) => r.id)])]
  if (alle.length) {
    await db.delete(schema.marketingContentItems).where(and(inArray(schema.marketingContentItems.id, alle), isNotNull(schema.marketingContentItems.translationOfId)))
    await db.delete(schema.marketingContentItems).where(inArray(schema.marketingContentItems.id, alle))
  }
  if (klanten.length) await db.delete(schema.marketingClients).where(inArray(schema.marketingClients.id, klanten))
  if (assets.length) await db.delete(schema.marketingAssets).where(inArray(schema.marketingAssets.id, assets))
  if (gebruikers.length) await db.delete(schema.users).where(inArray(schema.users.id, gebruikers))
  await client.end()
})

type U = { id: string; role: string }
let admin: U, specialist: U, collega: U
let toolId = '', mailSpecialist = ''
const pad = `/tools/test-${t}`

test('voorbereiding', { skip }, async () => {
  const { db, schema } = await modules()
  mailSpecialist = `specialist-${t}@jr.test`
  const [a] = await db.insert(schema.users).values({ email: `cm-admin-${t}@jr.test`, name: 'Jim Coumans', role: 'admin' }).returning()
  const [s] = await db.insert(schema.users).values({ email: mailSpecialist, name: 'Jim Kikken', role: 'staff' }).returning()
  const [c] = await db.insert(schema.users).values({ email: `cm-collega-${t}@jr.test`, name: 'Collega', role: 'staff' }).returning()
  gebruikers.push(a!.id, s!.id, c!.id)
  admin = { id: a!.id, role: 'admin' }
  specialist = { id: s!.id, role: 'staff' }
  collega = { id: c!.id, role: 'staff' }
})

test('akkoord: de eigenaar of een beheerder, niet een andere medewerker', { skip }, async () => {
  const { db, schema, content, orm } = await modules()
  const it = await content.maakContent({ kind: 'tool', title: `Leadinfo ${t}`, slug: `leadinfo-${t}`, path: `${pad}/`, ownerId: specialist.id }, specialist)
  items.push(it.id)
  toolId = it.id
  assert.equal(it.path, pad, 'het pad is genormaliseerd')
  assert.equal(it.language, 'nl')
  await assert.rejects(content.maakContent({ kind: 'tool', title: 'Zonder slug', path: '/tools/x' }, specialist), /slug/)
  await content.bewaarVelden(it.id, {
    naam: { value: 'Leadinfo' },
    kort: { value: 'Zien welke bedrijven je site bezoeken.' },
    watHetIs: { value: 'Een tool voor B2B.' },
    voorWie: { value: 'B2B\nZakelijke dienstverleners' },
    faq: { value: JSON.stringify([{ vraag: 'Op wiens naam?', antwoord: 'Op jouw naam.' }]) },
  }, specialist)
  await assert.rejects(content.bewaarVelden(it.id, { faq: { value: 'geen json' } }, specialist), /JSON/)

  // Een klant met toestemming en logo, en een zonder toestemming.
  const [logo] = await db.insert(schema.marketingAssets).values({ storageReference: 'https://voorbeeld.test/logo.png', rightsStatus: 'granted' }).returning()
  const [logoNee] = await db.insert(schema.marketingAssets).values({ storageReference: 'https://voorbeeld.test/geheim.png' }).returning()
  assets.push(logo!.id, logoNee!.id)
  const [met] = await db.insert(schema.marketingClients).values({ name: `Klant Met ${t}`, publicPermissionStatus: 'granted', logoAssetId: logo!.id }).returning()
  const [zonder] = await db.insert(schema.marketingClients).values({ name: `Klant Zonder ${t}`, logoAssetId: logoNee!.id }).returning()
  klanten.push(met!.id, zonder!.id)
  await content.zetKoppelingen(it.id, { subjectIds: [], industryIds: [], clientIds: [met!.id, zonder!.id] }, specialist)

  await content.dienIn(it.id, specialist)
  await assert.rejects(content.keurGoed(it.id, collega), /eigenaar/)
  await assert.rejects(content.stuurTerug(it.id, collega, 'Nee'), /eigenaar/)
  await content.keurGoed(it.id, specialist, 'Klopt')
  const [na] = await db.select().from(schema.marketingContentItems).where(orm.eq(schema.marketingContentItems.id, it.id))
  assert.equal(na!.workflowStatus, 'approved')
  assert.equal(content.magAkkoord(admin, { ownerId: null }), true, 'een beheerder mag alles')
  assert.equal(content.magAkkoord(collega, { ownerId: specialist.id }), false)
  assert.equal(content.magAkkoord({ id: 'x', role: 'client' }, { ownerId: 'x' }), false, 'een klant nooit')
})

test('de API geeft precies de vorm van het contract', { skip }, async () => {
  const { publiek } = await modules()
  const lijst = await publiek.goedgekeurdeContent({ soort: 'tool' })
  const c = lijst.find((x) => x.id === toolId)
  assert.ok(c, 'de goedgekeurde tool staat erin')
  assert.deepEqual(Object.keys(c!).sort(), [
    'branche', 'branches', 'bronVersie', 'goedgekeurdDoor', 'goedgekeurdOp', 'id', 'onderwerp', 'onderwerpen', 'pad', 'relaties', 'slug', 'soort', 'taal', 'talen', 'titel', 'velden', 'verouderd',
  ])
  assert.equal(c!.soort, 'tool')
  assert.equal(c!.slug, `leadinfo-${t}`)
  assert.equal(c!.pad, pad)
  assert.equal(c!.taal, 'nl')
  assert.deepEqual(c!.talen, ['nl'])
  assert.equal(c!.bronVersie, null)
  assert.equal(c!.verouderd, false)
  assert.equal(c!.goedgekeurdDoor, 'Jim Kikken')
  assert.ok(!Number.isNaN(Date.parse(c!.goedgekeurdOp)))
  assert.deepEqual(c!.velden.voorWie, ['B2B', 'Zakelijke dienstverleners'])
  assert.deepEqual(c!.velden.faq, [{ vraag: 'Op wiens naam?', antwoord: 'Op jouw naam.' }])
  assert.equal(c!.velden.naam, 'Leadinfo')
  assert.ok(!('nodig' in c!.velden), 'lege velden gaan niet mee')
  assert.deepEqual(Object.keys(c!.relaties).sort(), ['branches', 'cases', 'diensten', 'klanten', 'teamleden', 'tools'])
  assert.equal(c!.relaties.klanten.length, 1, 'alleen de klant met toestemming')
  assert.equal(c!.relaties.klanten[0]!.naam, `Klant Met ${t}`)
  assert.equal(c!.relaties.klanten[0]!.slug, `klant-met-${t}`)
  assert.match(c!.relaties.klanten[0]!.logo!, /\/api\/publiek\/afbeelding\/[0-9a-f-]{36}$/)
  assert.ok(!(await publiek.goedgekeurdeContent({ soort: 'dienst' })).some((x) => x.id === toolId), 'soortfilter')
  assert.ok(!(await publiek.goedgekeurdeContent({ soort: 'tool', taal: 'de' })).some((x) => x.id === toolId), 'taalfilter')
})

test('de route: sleutel, filters en een fout bij een onbekende soort of taal', { skip }, async () => {
  const { route } = await modules()
  const oud = process.env.PUBLIEK_API_TOKEN
  process.env.PUBLIEK_API_TOKEN = 'cm-geheim-1234'
  const vraag = (q: string, sleutel = 'cm-geheim-1234') => route.GET(new Request(`http://x/api/publiek/content${q}`, { headers: { authorization: `Bearer ${sleutel}` } }))
  try {
    assert.equal((await vraag('', 'fout')).status, 401)
    assert.equal((await vraag('?soort=onzin')).status, 400)
    assert.equal((await vraag('?taal=fr')).status, 400)
    const ok = await vraag('?soort=tool&taal=nl')
    assert.equal(ok.status, 200)
    const data = (await ok.json()) as { content: { id: string }[] }
    assert.ok(data.content.some((x) => x.id === toolId))
  } finally {
    if (oud === undefined) delete process.env.PUBLIEK_API_TOKEN
    else process.env.PUBLIEK_API_TOKEN = oud
  }
})

test('talen: een vertaling met eigen akkoord, verouderd na een nieuwe nl-versie', { skip }, async () => {
  const { db, schema, content, publiek, orm } = await modules()
  const [nl0] = await db.select().from(schema.marketingContentItems).where(orm.eq(schema.marketingContentItems.id, toolId))
  const de = await content.maakVertaling(toolId, 'de', collega)
  items.push(de.id)
  await assert.rejects(content.maakVertaling(toolId, 'de', collega), /bestaat al/)
  await assert.rejects(content.maakVertaling(de.id, 'en', collega), /Nederlandse/)
  assert.equal(de.language, 'de')
  assert.equal(de.translationOfId, toolId)
  assert.equal(de.sourceRevisionId, nl0!.approvedRevisionId)
  assert.equal(de.workflowStatus, 'draft')
  const d = await content.haalContent(de.id)
  assert.equal(d!.velden.find((v) => v.veld.sleutel === 'naam')!.eigen, 'Leadinfo', 'de inhoud is gekopieerd als startpunt')
  await content.bewaarVelden(de.id, { kort: { value: 'Sehen, welche Unternehmen deine Website besuchen.' } }, collega)
  await content.dienIn(de.id, collega)
  await content.keurGoed(de.id, collega) // eigenaar van de vertaling

  let duits = (await publiek.goedgekeurdeContent({ soort: 'tool', taal: 'de' })).find((x) => x.id === toolId)
  assert.ok(duits, 'de vertaling heeft het id van de nl-versie')
  assert.equal(duits!.taal, 'de')
  assert.equal(duits!.pad, pad, 'het nl-pad: de site zet /de ervoor')
  assert.equal(duits!.bronVersie, nl0!.approvedRevisionId)
  assert.equal(duits!.verouderd, false)
  assert.deepEqual(duits!.talen, ['nl', 'de'])
  assert.equal(duits!.velden.kort, 'Sehen, welche Unternehmen deine Website besuchen.')
  const nlApi = (await publiek.goedgekeurdeContent({ soort: 'tool' })).find((x) => x.id === toolId)
  assert.deepEqual(nlApi!.talen, ['nl', 'de'])

  // nl gewijzigd en opnieuw goedgekeurd: de vertaling is verouderd, maar blijft staan.
  await content.bewaarVelden(toolId, { kort: { value: 'Nieuwe korte tekst.' } }, specialist)
  await content.dienIn(toolId, specialist)
  await content.keurGoed(toolId, admin)
  duits = (await publiek.goedgekeurdeContent({ soort: 'tool', taal: 'de' })).find((x) => x.id === toolId)
  assert.equal(duits!.verouderd, true)
  const rij = (await content.alleContent()).find((r) => r.item.id === de.id)!
  assert.equal(rij.verouderd, true)
  assert.equal(rij.taal, 'de')
  assert.ok(content.filterContent([rij], { taal: 'de', verouderd: 'ja' }).length === 1)
  assert.ok(content.filterContent([rij], { taal: 'nl' }).length === 0)

  // Op de huidige nl-versie gezet: weer een concept; tot het akkoord blijft de oude versie live, verouderd.
  await content.baseerOpHuidigeNl(de.id, collega)
  const na = await content.haalContent(de.id)
  assert.equal(na!.item.workflowStatus, 'draft')
  assert.equal(na!.verouderd, false)
  duits = (await publiek.goedgekeurdeContent({ soort: 'tool', taal: 'de' })).find((x) => x.id === toolId)
  assert.equal(duits!.verouderd, true, 'de goedgekeurde versie zelf is nog op de oude nl-versie gebaseerd')
})

test('Nalezen: een goedgekeurde nl-versie met een eigen pagina telt als akkoord', { skip }, async () => {
  const { content, nalezen } = await modules()
  const ev = await content.maakContent({ kind: 'event', title: `Event ${t}`, slug: `event-${t}`, path: `/events#event-${t}` }, admin)
  const faq = await content.maakContent({ kind: 'faq', title: `Vraag ${t}`, slug: `faq-${t}`, path: `/faq-${t}` }, admin)
  items.push(ev.id, faq.id)
  await content.bewaarVelden(ev.id, { datum: { value: '2026-12-24' } }, admin)
  await content.bewaarVelden(faq.id, { vraag: { value: 'V?' }, antwoord: { value: 'A.' } }, admin)
  for (const id of [ev.id, faq.id]) {
    await content.dienIn(id, admin)
    await content.keurGoed(id, admin)
  }
  const lijst = await nalezen.akkoordVoorSite()
  const tool = lijst.find((a) => a.pad === pad)
  assert.ok(tool, 'de goedgekeurde tool staat in de akkoordlijst')
  assert.deepEqual(Object.keys(tool!).sort(), ['door', 'op', 'pad'])
  assert.equal(tool!.door, 'Jim Coumans', 'de laatste akkoord gaf de beheerder')
  assert.ok(!lijst.some((a) => a.pad.includes('#')), 'geen ankers')
  assert.ok(!lijst.some((a) => a.pad === `/faq-${t}`), 'een FAQ is geen eigen pagina')
  // Een vertaling telt niet mee: alleen nl.
  assert.ok(!lijst.some((a) => a.pad.startsWith('/de/')))
})

test('import: nooit overschrijven, idempotent, klanten alleen koppelen', { skip }, async () => {
  const { db, schema, importen, orm } = await modules()
  const [voorKlanten] = await db.select({ n: orm.sql<number>`count(*)::int` }).from(schema.marketingClients)
  const bestand = {
    naam: 'tool.json',
    tekst: JSON.stringify([
      { soort: 'tool', slug: `leadinfo-${t}`, pad: '/tools/anders', titel: 'Overschreven?', velden: { naam: 'Fout' } },
      { soort: 'dienst', slug: `tooling-${t}`, pad: `/expertise/versnellers/tooling-${t}`, titel: 'Tooling', velden: { kop: 'Kop', intro: 'Intro', faq: [{ vraag: 'V', antwoord: 'A' }] }, relaties: { tools: [`leadinfo-${t}`], teamleden: ['bestaat-niet'] }, eigenaar: mailSpecialist },
      { soort: 'case', slug: `case-${t}`, pad: `/cases/case-${t}`, titel: 'Case', velden: { aanpak: 'Aanpak', cijfers: [{ waarde: '4x', label: 'meer' }], uitgelicht: 'ja' }, relaties: { klanten: [`klant met ${t}`, 'Onbekende Klant BV'], diensten: [`/expertise/versnellers/tooling-${t}`] } },
    ]),
  }
  await assert.rejects(importen.bekijkImport([bestand], specialist), /beheerder/)
  await assert.rejects(importen.voerImportUit([bestand], specialist), /beheerder/)

  const v = await importen.bekijkImport([bestand], admin)
  assert.equal(v.nieuw, 2)
  assert.equal(v.overgeslagen, 1)
  assert.match(v.redenen[0]!.reden, /bestaat al/i)
  assert.equal(v.eigenaren.gevonden, 1)
  assert.deepEqual(v.klanten.onbekend, ['Onbekende Klant BV'])
  assert.equal((await db.select().from(schema.marketingContentItems).where(orm.eq(schema.marketingContentItems.slug, `tooling-${t}`))).length, 0, 'bekijken schrijft niets')

  const r = await importen.voerImportUit([bestand], admin, 'in_review')
  assert.equal(r.ingevoegd, 2)
  const [tool] = await db.select().from(schema.marketingContentItems).where(orm.eq(schema.marketingContentItems.id, toolId))
  assert.equal(tool!.title, `Leadinfo ${t}`, 'het bestaande item is niet aangeraakt')
  assert.equal(tool!.path, pad)
  const [dienst] = await db.select().from(schema.marketingContentItems).where(orm.eq(schema.marketingContentItems.slug, `tooling-${t}`))
  assert.equal(dienst!.workflowStatus, 'in_review')
  assert.equal(dienst!.approvedRevisionId, null, 'nooit automatisch goedgekeurd')
  assert.equal(dienst!.ownerId, specialist.id)
  assert.equal(dienst!.language, 'nl')
  const blokken = await db.select().from(schema.marketingContentBlocks).where(orm.eq(schema.marketingContentBlocks.contentItemId, dienst!.id))
  assert.equal(JSON.parse(blokken.find((b) => b.fieldKey === 'faq')!.value!)[0].vraag, 'V')
  const rel = await db.select().from(schema.marketingContentRelations).where(orm.eq(schema.marketingContentRelations.contentItemId, dienst!.id))
  assert.equal(rel.find((x) => x.relation === 'tools')!.targetItemId, toolId, 'gekoppeld aan het bestaande item')
  assert.equal(rel.find((x) => x.relation === 'teamleden')!.targetItemId, null, 'geen doel: bewaard, niet gekoppeld')
  const [cs] = await db.select().from(schema.marketingContentItems).where(orm.eq(schema.marketingContentItems.slug, `case-${t}`))
  const cl = await db.select().from(schema.marketingContentClientLinks).where(orm.eq(schema.marketingContentClientLinks.contentItemId, cs!.id))
  assert.deepEqual(cl.map((x) => x.clientId), [klanten[0]], 'alleen de bestaande klant, op naam')
  const csRel = await db.select().from(schema.marketingContentRelations).where(orm.eq(schema.marketingContentRelations.contentItemId, cs!.id))
  assert.equal(csRel[0]!.targetItemId, dienst!.id, 'een relatie binnen dezelfde import wordt ook gekoppeld')
  const [naKlanten] = await db.select({ n: orm.sql<number>`count(*)::int` }).from(schema.marketingClients)
  assert.equal(naKlanten!.n, voorKlanten!.n, 'nooit een klant aangemaakt')

  const tweede = await importen.voerImportUit([bestand], admin)
  assert.equal(tweede.ingevoegd, 0, 'een tweede keer doet niets')
  assert.equal(tweede.overgeslagen, 3)
  const [dienstNa] = await db.select().from(schema.marketingContentItems).where(orm.eq(schema.marketingContentItems.slug, `tooling-${t}`))
  assert.equal(dienstNa!.workflowStatus, 'in_review', 'en verandert niets aan wat er staat')

  // Een kapot bestand: de rest gaat gewoon niet mis, en het kapotte staat in de redenen.
  const kapot = await importen.bekijkImport([{ naam: 'kapot.json', tekst: '{niet' }], admin)
  assert.equal(kapot.nieuw, 0)
  assert.match(kapot.redenen[0]!.reden, /JSON/)
})

test('het logo van een klant is alleen openbaar met toestemming', { skip }, async () => {
  const { logo } = await modules()
  const vraag = (id: string) => logo.GET(new Request(`http://x/api/publiek/afbeelding/${id}`), { params: Promise.resolve({ id }) })
  const ja = await vraag(assets[0]!)
  assert.equal(ja.status, 302)
  assert.equal(ja.headers.get('location'), 'https://voorbeeld.test/logo.png')
  assert.match(ja.headers.get('cache-control') ?? '', /public/)
  assert.equal((await vraag(assets[1]!)).status, 404, 'klant zonder toestemming')
  assert.equal((await vraag('geen-id')).status, 404)
})
