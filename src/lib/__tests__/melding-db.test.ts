/**
 * De melding van jamesrobinson.nl tegen een echte database: de drie
 * standaardsoorten uit de migratie, een melding binnen de grens van zijn
 * soort, hooguit één aan, een soort die niet strenger mag worden dan zijn
 * meldingen, en de openbare route met sleutel en precies de afgesproken vorm.
 *
 * Zonder DATABASE_URL slaat dit bestand zichzelf over; de regels zelf staan
 * zonder database getest in melding.test.ts.
 */
import { test, after } from 'node:test'
import assert from 'node:assert/strict'

const zonderDb = !process.env.DATABASE_URL
const t = Date.now()

async function modules() {
  const [{ db, client }, schema, melding, route, { eq, inArray }] = await Promise.all([
    import('../../db'),
    import('../../db/schema'),
    import('../marketing/melding'),
    import('../../app/api/publiek/website-melding/route'),
    import('drizzle-orm'),
  ])
  return { db, client, schema, melding, route, eq, inArray }
}

const gebruikers: string[] = []
const meldingen: string[] = []
const soorten: string[] = []
after(async () => {
  if (zonderDb) return
  const { db, client, schema, inArray } = await modules()
  if (meldingen.length) await db.delete(schema.websiteMeldingen).where(inArray(schema.websiteMeldingen.id, meldingen))
  if (soorten.length) await db.delete(schema.websiteMeldingSoorten).where(inArray(schema.websiteMeldingSoorten.id, soorten))
  if (gebruikers.length) await db.delete(schema.users).where(inArray(schema.users.id, gebruikers))
  await client.end()
})

test('soorten, meldingen, één aan en de openbare route', { skip: zonderDb && 'geen DATABASE_URL' }, async () => {
  const { db, schema, melding, route, eq } = await modules()
  const [s] = await db.insert(schema.users).values({ email: `melding-staff-${t}@jr.test`, role: 'staff' }).returning()
  gebruikers.push(s!.id)
  const staff = { id: s!.id, role: 'staff' }

  // De drie standaardsoorten uit de migratie.
  const lijst = await melding.lijstSoorten()
  const op = (sleutel: string) => lijst.find((x) => x.sleutel === sleutel)!
  assert.deepEqual({ ...op('commercieel'), id: '' }, { id: '', sleutel: 'commercieel', naam: 'Commercieel', label: 'Nieuw', kleur: 'blauw', maxTekens: 45 })
  assert.deepEqual({ ...op('alert'), id: '' }, { id: '', sleutel: 'alert', naam: 'Alert', label: 'Let op', kleur: 'rood', maxTekens: 45 })
  assert.deepEqual({ ...op('melding'), id: '' }, { id: '', sleutel: 'melding', naam: 'Melding', label: null, kleur: 'zwart', maxTekens: 120 })

  // Een klant mag niets.
  await assert.rejects(melding.bewaarMelding(null, { soortId: op('alert').id, tekst: 'x', aan: false }, { id: 'x', role: 'client' }), /Alleen het team/)

  // Te lang voor de soort: geweigerd op de server.
  await assert.rejects(melding.bewaarMelding(null, { soortId: op('commercieel').id, tekst: 'a'.repeat(46), aan: false }, staff), /hooguit 45/)

  // De database dwingt het ook af, los van de code.
  await assert.rejects(db.insert(schema.websiteMeldingSoorten).values({ sleutel: `te-lang-${t}`, naam: 'x', label: 'Nieuw', kleur: 'blauw', maxTekens: 46 }))

  const a = await melding.bewaarMelding(null, { soortId: op('commercieel').id, tekst: `Intelligence ${t}`, href: '/intelligence', label: 'Event', aan: true }, staff)
  const b = await melding.bewaarMelding(null, { soortId: op('melding').id, tekst: `Wij zijn ${t} dicht`, aan: false }, staff)
  meldingen.push(a, b)

  const vraag = (sleutel?: string) => route.GET(new Request('http://x/api/publiek/website-melding', sleutel ? { headers: { authorization: `Bearer ${sleutel}` } } : {}))
  const oud = process.env.PUBLIEK_API_TOKEN
  process.env.PUBLIEK_API_TOKEN = 'melding-geheim-1234'
  try {
    assert.equal((await vraag()).status, 401)
    assert.equal((await vraag('fout')).status, 401)
    const res = await vraag('melding-geheim-1234')
    assert.equal(res.status, 200)
    assert.equal(res.headers.get('cache-control'), 'no-store')
    assert.deepEqual(await res.json(), {
      melding: { soort: 'commercieel', label: 'Event', kleur: 'blauw', tekst: `Intelligence ${t}`, href: '/intelligence', maxTekens: 45 },
    })

    // B aanzetten zet A uit: hooguit één aan.
    assert.equal(await melding.zetMelding(b, true, staff), true)
    assert.equal(await melding.zetMelding(b, true, staff), false, 'niets veranderd')
    const aan = await db.select().from(schema.websiteMeldingen).where(eq(schema.websiteMeldingen.aan, true))
    assert.deepEqual(aan.map((m) => m.id), [b])
    assert.deepEqual((await (await vraag('melding-geheim-1234')).json()).melding, { soort: 'melding', label: null, kleur: 'zwart', tekst: `Wij zijn ${t} dicht`, href: null, maxTekens: 120 })

    // Een tweede melding die aan staat, weigert de database.
    await assert.rejects(db.update(schema.websiteMeldingen).set({ aan: true }).where(eq(schema.websiteMeldingen.id, a)))

    // Buiten de tijden: null.
    await melding.bewaarMelding(b, { soortId: op('melding').id, tekst: `Wij zijn ${t} dicht`, tonenVanaf: new Date(Date.now() + 864e5), aan: true }, staff)
    assert.deepEqual(await (await vraag('melding-geheim-1234')).json(), { melding: null })

    // Uit: null.
    await melding.zetMelding(b, false, staff)
    assert.deepEqual(await (await vraag('melding-geheim-1234')).json(), { melding: null })
  } finally {
    if (oud === undefined) delete process.env.PUBLIEK_API_TOKEN
    else process.env.PUBLIEK_API_TOKEN = oud
  }

  // Een eigen soort; strenger maken dan zijn meldingen mag niet.
  await melding.bewaarSoort(null, { naam: `Event ${t}`, label: '', kleur: 'paars', maxTekens: '' }, staff)
  const eigen = (await melding.lijstSoorten()).find((x) => x.sleutel === `event-${t}`)!
  soorten.push(eigen.id)
  assert.equal(eigen.maxTekens, 120)
  const c = await melding.bewaarMelding(null, { soortId: eigen.id, tekst: 'a'.repeat(80), aan: false }, staff)
  meldingen.push(c)
  await assert.rejects(melding.bewaarSoort(eigen.id, { naam: `Event ${t}`, label: 'Event', kleur: 'paars', maxTekens: '' }, staff), /80 tekens/)
  await assert.rejects(melding.bewaarSoort(eigen.id, { naam: `Event ${t}`, label: '', kleur: 'geel', maxTekens: '' }, staff), /kleur/)
  await melding.verwijderMelding(c, staff)
  await melding.bewaarSoort(eigen.id, { naam: `Event ${t}`, label: 'Event', kleur: 'paars', maxTekens: '' }, staff)
  assert.equal((await melding.lijstSoorten()).find((x) => x.id === eigen.id)!.maxTekens, 45)
})
