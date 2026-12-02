import { RELATIES, leesImport, type ImportFout, type ImportItem, type Relatie } from './contentmodel'
import { veldenVan, type Paginasoort } from './velden'

/* -------------------------------------------------------------------------
   De sync van de site naar het portaal (contract van 3 december 2026): de
   regels zonder database. Wat de site stuurt lezen, per item beslissen wat
   er gebeurt, zien of een mens een concept open heeft, en het verschil per
   veld tussen de goedgekeurde versie en het chatconcept.

   Wat via de chat in de code van de site komt, landt hier als concept met
   een oranje markering. Nooit goedkeuren, archiveren, verwijderen of een
   concept van een mens overschrijven.
   ------------------------------------------------------------------------- */

export type ExportItem = ImportItem & { hash: string }
export type SiteExport = { versie: string | null; items: ExportItem[]; fouten: ImportFout[] }

const HASH = /^[a-f0-9]{64}$/

/**
 * Het antwoord van GET /api/export-portaal lezen: { versie, items }. Elk item
 * is een ImportItem met een hash (sha256, hex). Een kapot item gaat niet mee,
 * met de reden erbij; de rest wel.
 */
export function leesExport(ruw: unknown): SiteExport {
  if (!ruw || typeof ruw !== 'object' || !Array.isArray((ruw as { items?: unknown }).items)) {
    return { versie: null, items: [], fouten: [{ plek: 'export', reden: 'Het antwoord van de site heeft geen lijst items.' }] }
  }
  const o = ruw as { versie?: unknown; items: unknown[] }
  const versie = typeof o.versie === 'string' && o.versie.trim() ? o.versie.trim().slice(0, 200) : null
  const items: ExportItem[] = [], fouten: ImportFout[] = []
  o.items.forEach((x, i) => {
    const r = leesImport([x], `item #${i + 1}`)
    fouten.push(...r.fouten)
    const item = r.items[0]
    if (!item) return
    const hash = typeof (x as { hash?: unknown }).hash === 'string' ? (x as { hash: string }).hash.trim().toLowerCase() : ''
    if (!HASH.test(hash)) return fouten.push({ plek: `${item.soort} ${item.slug}`, reden: 'Geen geldige hash (sha256, hex).' })
    items.push({ ...item, hash })
  })
  return { versie, items, fouten }
}

/* -------------------------------- Plan -------------------------------- */

export type BestaandItem = { id: string; soort: string; slug: string; workflowStatus: string; syncHash: string | null }
export type SyncActie = 'nieuw' | 'ongewijzigd' | 'eerste' | 'gewijzigd' | 'overslaan'
/**
 * `import`: alleen bij 'nieuw'. De eerste kennismaking met deze soort; het
 * item komt binnen als import, zonder oranje markering.
 */
export type SyncStap = { item: ExportItem; actie: SyncActie; bestaand?: BestaandItem; reden?: string; import?: boolean }

/**
 * De soorten die de sync al kent: er is een nl-item van die soort met een
 * sync-hash, ook als het gearchiveerd is. Een hash zet alleen de sync, dus
 * dit is precies "de sync heeft deze soort al eens gezien". Een item dat een
 * mens met de hand maakte of dat uit de handmatige import komt, telt pas mee
 * zodra een sync het heeft gezien.
 */
export function bekendeSoorten(bestaand: Pick<BestaandItem, 'soort' | 'syncHash'>[]): Set<string> {
  return new Set(bestaand.filter((b) => b.syncHash).map((b) => b.soort))
}

/**
 * Per item wat de sync doet:
 * - (soort, slug) bestaat niet: nieuw concept uit de chat, met de markering.
 *   Behalve bij de eerste kennismaking met de soort (de sync kent hem nog
 *   niet, zie bekendeSoorten): dan is het de import, zonder markering;
 * - bestaat zonder opgeslagen hash (uit de handmatige import): alleen de hash
 *   opslaan, anders wordt bij de eerste sync alles oranje;
 * - zelfde hash als de vorige keer: niets;
 * - andere hash: een nieuw chatconcept;
 * - alleen gearchiveerd: overslaan, want archiveren beslist een mens.
 */
export function planSync(items: ExportItem[], bestaand: BestaandItem[]): SyncStap[] {
  const perSleutel = new Map<string, BestaandItem[]>()
  for (const b of bestaand) {
    const k = `${b.soort}|${b.slug}`
    perSleutel.set(k, [...(perSleutel.get(k) ?? []), b])
  }
  // Vóór deze run: wat in deze run binnenkomt, maakt een soort pas bij de volgende run bekend.
  const bekend = bekendeSoorten(bestaand)
  const gezien = new Set<string>()
  return items.map((item) => {
    const k = `${item.soort}|${item.slug}`
    if (gezien.has(k)) return { item, actie: 'overslaan', reden: 'Staat twee keer in de export van de site.' }
    gezien.add(k)
    const kandidaten = perSleutel.get(k) ?? []
    if (!kandidaten.length) return bekend.has(item.soort) ? { item, actie: 'nieuw' } : { item, actie: 'nieuw', import: true }
    const actief = kandidaten.find((b) => b.workflowStatus !== 'archived')
    if (!actief) return { item, actie: 'overslaan', bestaand: kandidaten[0], reden: 'Gearchiveerd in het portaal; de sync haalt het niet terug.' }
    if (!actief.syncHash) return { item, actie: 'eerste', bestaand: actief }
    if (actief.syncHash === item.hash) return { item, actie: 'ongewijzigd', bestaand: actief }
    return { item, actie: 'gewijzigd', bestaand: actief }
  })
}

/* ------------------------- Herstel eerste sync ------------------------- */

/**
 * Een nl-item zoals het herstel het bekijkt. `aangemaakt` in microseconden:
 * alles wat één sync-run aanmaakte, heeft precies dezelfde tijd (de start
 * van zijn transactie). `eersteRevisie` is de oudste revisie van het item.
 */
export type HerstelItem = {
  id: string
  soort: string
  aangemaakt: number
  heeftHash: boolean
  chatRevisionId: string | null
  eersteRevisie: { id: string; origin: string } | null
}
export type HerstelStap = { id: string; soort: string; revisieId: string; markeringWeg: boolean }

/**
 * Herstel voor de sync die al draaide voordat de eerste kennismaking als
 * import telde: welke items kwamen als "uit de chat" binnen terwijl hun
 * soort voor de sync nog leeg was?
 *
 * Een item telt als het door een sync-run is aangemaakt (zijn oudste revisie
 * heeft herkomst 'chat'; alleen de sync maakt zo een item) en er vóór die run
 * geen enkel item van zijn soort was dat de sync al had gezien (met een
 * sync-hash). Dat is dezelfde regel als bekendeSoorten, achteraf. Bij twijfel
 * niet: een geïmporteerd item dat pas in die run zijn hash kreeg, telt als
 * "al gezien", zodat echte chatwijzigingen hun markering houden.
 *
 * De markering gaat alleen weg als die nog naar die eerste revisie wijst;
 * kwam er daarna een echte wijziging uit de chat, dan blijft hij staan.
 */
export function planHerstel(items: HerstelItem[]): HerstelStap[] {
  // Per soort het oudste item dat de sync heeft gezien.
  const eerstGezien = new Map<string, number>()
  for (const j of items) if (j.heeftHash && j.aangemaakt < (eerstGezien.get(j.soort) ?? Infinity)) eerstGezien.set(j.soort, j.aangemaakt)
  const uit: HerstelStap[] = []
  for (const i of items) {
    if (i.eersteRevisie?.origin !== 'chat') continue
    if ((eerstGezien.get(i.soort) ?? Infinity) < i.aangemaakt) continue
    uit.push({ id: i.id, soort: i.soort, revisieId: i.eersteRevisie.id, markeringWeg: i.chatRevisionId === i.eersteRevisie.id })
  }
  return uit
}

/* ------------------------------ Snapshots ------------------------------ */

export type SnapshotVeld = { sleutel: string; modus?: string; eigen?: string | null; effectief?: string | null; herkomst?: string }
export type Snapshot = {
  titel?: string
  pad?: string | null
  velden?: SnapshotVeld[]
  relaties?: Partial<Record<Relatie | 'klanten', string[]>>
  koppelingen?: { clientIds?: string[] }
}

const schoon = (s: string | null | undefined) => String(s ?? '').replace(/\r\n/g, '\n').trim()

/** De eigen waarde per veld uit een snapshot. */
export function waardenUitSnapshot(s: Snapshot | null | undefined): Map<string, string> {
  return new Map((s?.velden ?? []).map((v) => [v.sleutel, schoon(v.eigen)]))
}

/** Staan in de editor (de blokken) precies de velden van deze snapshot? Leeg en ontbrekend tellen als gelijk. */
export function blokkenGelijk(blokken: { fieldKey: string; value: string | null }[], s: Snapshot | null | undefined): boolean {
  const a = new Map(blokken.map((b) => [b.fieldKey, schoon(b.value)]))
  const b = waardenUitSnapshot(s)
  for (const k of new Set([...a.keys(), ...b.keys()])) if ((a.get(k) ?? '') !== (b.get(k) ?? '')) return false
  return true
}

export type RevisieKort = { kind: string; origin: string; snapshot: unknown }

/**
 * Heeft een mens een concept open? Dan schrijft de sync niet in de editor,
 * maar bewaart hij het chatconcept ernaast als aparte revisie.
 *
 * Open is: het item is niet goedgekeurd en
 * - de nieuwste revisie is een concept of review van een mens, of
 * - de velden in de editor wijken af van de laatste versie die geen
 *   mensenwerk in uitvoering is (goedgekeurd, uit de chat of uit de import).
 * Is er geen enkele zo'n versie, dan heeft een mens het item gemaakt en is
 * het van hem.
 */
export function mensconceptOpen(o: { workflowStatus: string; blokken: { fieldKey: string; value: string | null }[]; revisies: RevisieKort[] }): boolean {
  if (o.workflowStatus === 'approved' || o.workflowStatus === 'archived') return false
  const [nieuwste] = o.revisies
  if (nieuwste && nieuwste.origin === 'mens' && (nieuwste.kind === 'concept' || nieuwste.kind === 'review')) return true
  const basis = o.revisies.find((r) => r.kind === 'approved' || r.origin === 'chat' || r.origin === 'import')
  if (!basis) return true
  return !blokkenGelijk(o.blokken, basis.snapshot as Snapshot)
}

/* ------------------------------- Verschil ------------------------------- */

export type VerschilRegel = { sleutel: string; label: string; oud: string; nieuw: string; gewijzigd: boolean }

const relatieTekst = (s: Snapshot | null | undefined, r: Relatie | 'klanten') => (s?.relaties?.[r] ?? []).join(', ')

/**
 * Per veld de goedgekeurde versie naast het chatconcept, plus titel, pad en
 * relaties. Zonder goedgekeurde versie is alles nieuw.
 */
export function verschil(soort: Paginasoort, oud: Snapshot | null, nieuw: Snapshot): VerschilRegel[] {
  const o = waardenUitSnapshot(oud), n = waardenUitSnapshot(nieuw)
  const regel = (sleutel: string, label: string, a: string, b: string): VerschilRegel => ({ sleutel, label, oud: a, nieuw: b, gewijzigd: a !== b })
  const uit: VerschilRegel[] = [regel('titel', 'Titel', schoon(oud?.titel), schoon(nieuw.titel)), regel('pad', 'Pad', schoon(oud?.pad), schoon(nieuw.pad))]
  const bekend = veldenVan(soort)
  for (const v of bekend) uit.push(regel(v.sleutel, v.label, o.get(v.sleutel) ?? '', n.get(v.sleutel) ?? ''))
  for (const k of new Set([...o.keys(), ...n.keys()])) if (!bekend.some((v) => v.sleutel === k)) uit.push(regel(k, k, o.get(k) ?? '', n.get(k) ?? ''))
  // Relaties staan pas sinds fase 0 in een snapshot: een oude goedgekeurde versie zonder relaties telt niet als verschil.
  if (!oud || oud.relaties) for (const r of [...RELATIES, 'klanten'] as const) uit.push(regel(`relatie:${r}`, `Relatie: ${r}`, relatieTekst(oud, r), relatieTekst(nieuw, r)))
  return uit.filter((r) => r.gewijzigd || r.oud || r.nieuw)
}

/* ------------------------------ Uitslag ------------------------------ */

export type SyncTelling = { nieuw: number; alsImport: number; gewijzigd: number; naast: number; ongewijzigd: number; eerste: number; overgeslagen: number; fouten: number }

export function vatSamen(t: SyncTelling): string {
  const delen = [
    t.alsImport ? `${t.nieuw} nieuw (waarvan ${t.alsImport} als import: de eerste sync van hun soort)` : `${t.nieuw} nieuw`,
    `${t.gewijzigd} gewijzigd`,
    t.naast ? `${t.naast} naast een concept van een mens` : '',
    `${t.ongewijzigd} ongewijzigd`,
    t.eerste ? `${t.eerste} voor het eerst gezien (alleen de hash)` : '',
    t.overgeslagen ? `${t.overgeslagen} overgeslagen` : '',
    t.fouten ? `${t.fouten} met een fout` : '',
  ]
  return delen.filter(Boolean).join(', ')
}
