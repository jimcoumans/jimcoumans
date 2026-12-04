/**
 * De prijzen van de voorstelgenerator komen uit de dienstencatalogus. Deze
 * tests bewaken dat de startlijst, de migratie en generator.html gelijk lopen,
 * en dat een prijs uit de catalogus echt in de generator terechtkomt.
 * Zonder database: dit is alles wat je zonder Postgres kunt controleren.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { runInNewContext } from 'node:vm'
import { GENERATOR_PRODUCTEN, generatorPrijzen, prijzenScript } from '../voorstel/producten'
import { zetIn } from '../voorstel/pagina'

const generator = () => readFile('src/lib/voorstel/generator.html', 'utf8')

/** Alle codes met een vaste prijs zoals ze in generator.html staan. */
function codesInGenerator(html: string): Map<string, number> {
  const uit = new Map<string, number>()
  for (const m of html.matchAll(/code:'([A-Z0-9-]+)'[^{}]*?prijs:(\d+)/g)) uit.set(m[1]!, Number(m[2]))
  return uit
}

test('elke betaalde code uit de generator staat in de startlijst, met dezelfde prijs', async () => {
  const inGenerator = codesInGenerator(await generator())
  const lijst = new Map(GENERATOR_PRODUCTEN.map((p) => [p.code, p.prijs]))
  for (const [code, prijs] of inGenerator) {
    if (prijs === 0) continue // gratis onderdelen horen niet in de catalogus: daar moet een prijs boven nul
    assert.equal(lijst.get(code), prijs, `${code} ontbreekt of heeft een andere prijs`)
  }
  for (const code of lijst.keys()) assert.ok(inGenerator.has(code), `${code} bestaat niet in de generator`)
})

test('de migratie zet precies de startlijst in de catalogus', async () => {
  const sql = await readFile('drizzle/0078_dienst_catalogus.sql', 'utf8')
  for (const p of GENERATOR_PRODUCTEN) {
    assert.ok(sql.includes(`('${p.code}', `), `${p.code} ontbreekt in de migratie`)
    assert.ok(sql.includes(`'${p.eenheid}', ${p.prijs * 100})`), `${p.code}: prijs of eenheid wijkt af`)
  }
  assert.match(sql, /ON CONFLICT \("code"\) DO NOTHING/)
})

test('alleen actieve diensten met een code en een prijs gaan naar de generator', () => {
  assert.deepEqual(
    generatorPrijzen([
      { code: 'SU-BASIS', unitPriceCents: 157_500, active: true },
      { code: 'MP-KANAAL', unitPriceCents: 52_500, active: false },
      { code: null, unitPriceCents: 10_000, active: true },
    ]),
    { 'SU-BASIS': 1575 },
  )
})

test('een code kan niet uit het script breken', () => {
  assert.ok(!prijzenScript({ '</script><script>alert(1)//': 1 }).includes('</script>'))
})

test('de prijzen staan vóór het eigen script van de generator', async () => {
  const html = zetIn(await generator(), { 'SU-BASIS': 1575 })
  const prijzen = html.indexOf('window.JR_PRIJZEN={"SU-BASIS":1575}')
  assert.ok(prijzen > 0 && prijzen < html.indexOf('const CAT = {'))
})

test('een prijs uit de catalogus komt in de generator, ook genest', async () => {
  const html = await generator()
  // Alleen de catalogus draaien, niet de hele pagina.
  const begin = html.indexOf("const E = '")
  const code = html.slice(begin, html.indexOf('const BRANCHES'))
  const window = { JR_PRIJZEN: { 'SU-BASIS': 1575, 'SU-META': 650, 'LOS-LP': 525 } }
  const ctx: Record<string, unknown> = { window }
  runInNewContext(`${code}\nuit = CAT;`, ctx)
  const CAT = ctx.uit as {
    setup: { basis: { prijs: number } }
    kanalen: { setup: { code: string; prijs: number } }[]
    losse: { code: string; prijs: number }[]
    maand: { kanaal: { prijs: number } }
  }
  assert.equal(CAT.setup.basis.prijs, 1575)
  assert.equal(CAT.kanalen.find((k) => k.setup.code === 'SU-META')!.setup.prijs, 650)
  assert.equal(CAT.losse.find((l) => l.code === 'LOS-LP')!.prijs, 525)
  // Niet in de catalogus: de eigen prijs blijft staan.
  assert.equal(CAT.maand.kanaal.prijs, 500)
})
