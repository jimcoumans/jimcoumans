import { z } from 'zod'
import type { WebsiteSpellingFout } from '@/db/schema'
import { NalezenFout, ZONDER_ONDERDEEL, normaliseerPad, type ReviewStatus } from './nalezen-regels'

/* -------------------------------------------------------------------------
   Kwaliteit van jamesrobinson.nl: de regels, los van netwerk en database.

   De website rekent per inhoudspagina een score uit. Hier staat hoe we het
   antwoord van de site lezen, wat er bij het ophalen in de database komt,
   de stand bovenaan het scherm, de filters, en alles rond de spellingcontrole
   met LanguageTool: tekst opknippen, uitzonderingen voor merk- en vaktermen,
   en het antwoord van LanguageTool omzetten in wat we bewaren.
   ------------------------------------------------------------------------- */

/* ------------------------- Het antwoord van de site ------------------------- */

const getal = z.number()

/**
 * Wat de site per pagina geeft. Alleen pad en score zijn verplicht; de rest
 * lezen we als het er is, zodat een nieuw veld op de site niets breekt. Het
 * hele object gaat ongewijzigd mee naar de database (kolom data).
 */
const paginaSchema = z
  .object({
    pad: z.string(),
    score: getal,
    soort: z.string().nullish(),
    aftrek: z.array(z.object({ reden: z.string(), punten: getal })).nullish(),
    woorden: getal.nullish(),
    zinnen: getal.nullish(),
    leesbaarheid: getal.nullish(),
    langeZinnen: getal.nullish(),
    interneLinks: getal.nullish(),
    vragen: getal.nullish(),
    praktijk: z.boolean().nullish(),
    overlap: z.object({ score: getal, met: z.string().nullish() }).nullish(),
    taal: z.array(z.object({ regel: z.string(), fragment: z.string().nullish() })).nullish(),
  })
  .passthrough()

const kwaliteitSchema = z.object({
  ok: z.literal(true),
  berekend: z.string().nullish(),
  paginas: z.array(z.unknown()),
})

/** De score en de gegevens van één pagina, zoals wij ze lezen. */
export type KwaliteitData = {
  pad: string
  soort: string | null
  score: number
  aftrek: { reden: string; punten: number }[]
  woorden: number | null
  zinnen: number | null
  leesbaarheid: number | null
  langeZinnen: number | null
  interneLinks: number | null
  vragen: number | null
  praktijk: boolean | null
  overlap: { score: number; met: string | null } | null
  taal: { regel: string; fragment: string | null }[]
}

export type KwaliteitMeting = { pad: string; score: number; data: Record<string, unknown> }

/**
 * Leest het antwoord van GET /api/kwaliteit.
 *
 * Een pagina die we niet begrijpen of met een ongeldig pad, slaan we over en
 * tellen we. De score wordt een heel getal tussen 0 en 100. Het moment van
 * meten is `berekend` van de site; ontbreekt dat of klopt het niet, dan nu.
 */
export function leesKwaliteitAntwoord(json: unknown, nu = new Date()): { berekend: Date; metingen: KwaliteitMeting[]; overgeslagen: string[] } {
  const r = kwaliteitSchema.safeParse(json)
  if (!r.success) throw new NalezenFout('De website gaf een kwaliteitsoverzicht dat we niet begrijpen. Er is niets gewijzigd.')
  const b = r.data.berekend ? new Date(r.data.berekend) : null
  const berekend = b && !Number.isNaN(b.getTime()) ? b : nu
  const gezien = new Set<string>()
  const metingen: KwaliteitMeting[] = []
  const overgeslagen: string[] = []
  for (const ruw of r.data.paginas) {
    const p = paginaSchema.safeParse(ruw)
    const pad = p.success ? normaliseerPad(p.data.pad) : null
    if (!p.success || !pad) {
      const naam = (ruw as { pad?: unknown } | null)?.pad
      overgeslagen.push(typeof naam === 'string' ? naam : '(zonder pad)')
      continue
    }
    if (gezien.has(pad)) continue
    gezien.add(pad)
    const score = Math.min(100, Math.max(0, Math.round(p.data.score)))
    metingen.push({ pad, score, data: { ...p.data, pad, score } })
  }
  return { berekend, metingen, overgeslagen }
}

/**
 * Welke metingen er in de database komen: alleen voor paden die al in
 * website_pages staan (een pagina komt er via Pagina's ophalen). De rest
 * tellen we als onbekend.
 */
export function planKwaliteit(
  paginas: { id: string; path: string }[],
  metingen: KwaliteitMeting[],
  berekend: Date,
): { regels: { pageId: string; score: number; data: Record<string, unknown>; measuredAt: Date }[]; onbekend: string[] } {
  const opPad = new Map(paginas.map((p) => [p.path, p.id]))
  const regels: { pageId: string; score: number; data: Record<string, unknown>; measuredAt: Date }[] = []
  const onbekend: string[] = []
  for (const m of metingen) {
    const id = opPad.get(m.pad)
    if (!id) onbekend.push(m.pad)
    else regels.push({ pageId: id, score: m.score, data: m.data, measuredAt: berekend })
  }
  return { regels, onbekend }
}

/** Maakt van wat er in de database staat weer een nette KwaliteitData. Oude of vreemde velden worden leeg. */
export function leesData(data: unknown): KwaliteitData | null {
  const p = paginaSchema.safeParse(data)
  if (!p.success) return null
  const d = p.data
  return {
    pad: d.pad,
    soort: d.soort ?? null,
    score: d.score,
    aftrek: d.aftrek ?? [],
    woorden: d.woorden ?? null,
    zinnen: d.zinnen ?? null,
    leesbaarheid: d.leesbaarheid ?? null,
    langeZinnen: d.langeZinnen ?? null,
    interneLinks: d.interneLinks ?? null,
    vragen: d.vragen ?? null,
    praktijk: d.praktijk ?? null,
    overlap: d.overlap ? { score: d.overlap.score, met: d.overlap.met ?? null } : null,
    taal: (d.taal ?? []).map((t) => ({ regel: t.regel, fragment: t.fragment ?? null })),
  }
}

/* --------------------------- Stand en filters --------------------------- */

/** Groen vanaf 80, oranje van 60 tot en met 79, rood onder 60. */
export function scoreKleur(score: number): 'goed' | 'matig' | 'zwak' {
  if (score >= 80) return 'goed'
  if (score >= 60) return 'matig'
  return 'zwak'
}

export type KwaliteitRij = {
  id: string
  path: string
  title: string
  kind: string | null
  section: string | null
  status: ReviewStatus
  removedAt: Date | null
  score: number | null
  data: KwaliteitData | null
  /** Aantal spellingfouten bij de laatste controle; null als hij nog niet is gecontroleerd. */
  spelling: number | null
}

export type KwaliteitStand = {
  perOnderdeel: { onderdeel: string; paginas: number; gemiddelde: number }[]
  gemiddelde: number | null
  metScore: number
  onder60: number
  zonderPraktijk: number
  metTaalfouten: number
  metSpellingfouten: number
  nietGecontroleerd: number
}

/** De cijfers bovenaan: alleen pagina's die nog op de site staan en een score hebben. */
export function telKwaliteit(rijen: KwaliteitRij[]): KwaliteitStand {
  const per = new Map<string, { som: number; n: number }>()
  const stand: KwaliteitStand = { perOnderdeel: [], gemiddelde: null, metScore: 0, onder60: 0, zonderPraktijk: 0, metTaalfouten: 0, metSpellingfouten: 0, nietGecontroleerd: 0 }
  let som = 0
  for (const r of rijen) {
    if (r.removedAt || r.score === null) continue
    stand.metScore++
    som += r.score
    const k = r.section ?? ZONDER_ONDERDEEL
    const t = per.get(k) ?? { som: 0, n: 0 }
    t.som += r.score
    t.n++
    per.set(k, t)
    if (r.score < 60) stand.onder60++
    if (r.data?.praktijk === false) stand.zonderPraktijk++
    if (r.data && r.data.taal.length > 0) stand.metTaalfouten++
    if (r.spelling === null) stand.nietGecontroleerd++
    else if (r.spelling > 0) stand.metSpellingfouten++
  }
  stand.gemiddelde = stand.metScore ? Math.round(som / stand.metScore) : null
  stand.perOnderdeel = [...per.entries()]
    .map(([onderdeel, t]) => ({ onderdeel, paginas: t.n, gemiddelde: Math.round(t.som / t.n) }))
    .sort((a, b) => a.onderdeel.localeCompare(b.onderdeel, 'nl'))
  return stand
}

export const SORTERINGEN = {
  laagste: 'Laagste score eerst',
  hoogste: 'Hoogste score eerst',
  spelling: 'Meeste spellingfouten',
  pad: 'Pad',
} as const
export type Sortering = keyof typeof SORTERINGEN

export type KwaliteitFilters = { onderdeel?: string; soort?: string; status?: string; spelling?: boolean; q?: string; sorteer?: string }

/**
 * Filtert en sorteert de lijst. Alleen pagina's met een score die nog op de
 * site staan (hubs hebben geen score). Standaard de laagste score eerst; bij
 * gelijke score op pad, zodat de volgorde vast is.
 */
export function filterKwaliteit<T extends KwaliteitRij>(rijen: T[], f: KwaliteitFilters): T[] {
  const q = f.q?.trim().toLowerCase()
  const lijst = rijen.filter((r) => {
    if (r.removedAt || r.score === null) return false
    if (f.onderdeel && (r.section ?? ZONDER_ONDERDEEL) !== f.onderdeel) return false
    if (f.soort && (r.data?.soort ?? r.kind) !== f.soort) return false
    if (f.status && r.status !== f.status) return false
    if (f.spelling && !(r.spelling && r.spelling > 0)) return false
    if (q && !r.title.toLowerCase().includes(q) && !r.path.toLowerCase().includes(q)) return false
    return true
  })
  const opPad = (a: T, b: T) => a.path.localeCompare(b.path)
  const sorteer: Sortering = f.sorteer && f.sorteer in SORTERINGEN ? (f.sorteer as Sortering) : 'laagste'
  const vergelijk: Record<Sortering, (a: T, b: T) => number> = {
    laagste: (a, b) => a.score! - b.score! || opPad(a, b),
    hoogste: (a, b) => b.score! - a.score! || opPad(a, b),
    spelling: (a, b) => (b.spelling ?? -1) - (a.spelling ?? -1) || a.score! - b.score! || opPad(a, b),
    pad: opPad,
  }
  return lijst.sort(vergelijk[sorteer])
}

/* ------------------------------- Spelling ------------------------------- */

/**
 * Merk- en vaktermen die LanguageTool niet kent en dus als fout aanwijst.
 * Een fout die helemaal binnen een van deze termen valt, telt niet mee.
 * Hoofdletters maken niet uit. Een term van meer woorden mag ook: dan telt
 * het alleen als de hele term er staat.
 *
 * Erbij zetten: gewoon een regel toevoegen. Houd hem op volgorde.
 */
export const UITZONDERINGEN: readonly string[] = [
  'Ahrefs',
  'B2B',
  'B2C',
  'ChatGPT',
  'ClickUp',
  'CRO',
  'CTR',
  'Engine',
  'GA4',
  'GEO',
  'Google Ads',
  'Hulsberg',
  'James Robinson',
  'KPI',
  'KPI’s',
  'LinkedIn',
  'Looker Studio',
  'Meta Ads',
  'Moneybird',
  'Performance Engine',
  'Perplexity',
  'ROAS',
  'SEA',
  'SEO',
  'TikTok',
  'WordPress',
]

function escape(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Waar in de tekst een uitzondering staat, als [begin, eind). Alleen hele woorden. */
export function uitzonderingBereiken(tekst: string, termen: readonly string[] = UITZONDERINGEN): [number, number][] {
  const bereiken: [number, number][] = []
  for (const term of termen) {
    if (!term.trim()) continue
    const re = new RegExp(`(?<![\\p{L}\\p{N}])${escape(term.trim())}(?![\\p{L}\\p{N}])`, 'giu')
    for (const m of tekst.matchAll(re)) bereiken.push([m.index, m.index + m[0].length])
  }
  return bereiken
}

/** Een fout die helemaal binnen een uitzondering valt, telt niet mee. */
export function valtBinnenUitzondering(begin: number, lengte: number, bereiken: [number, number][]): boolean {
  return bereiken.some(([b, e]) => begin >= b && begin + lengte <= e)
}

/**
 * De grens per verzoek aan LanguageTool. De gratis API neemt hooguit 20 KB
 * per verzoek; we meten de tekst zoals hij verstuurd wordt (form-encoded, dus
 * een é telt zes tekens) en houden ruimte over voor de andere velden.
 */
export const MAX_STUK = 18_000

/** Hoe groot een stuk tekst is als het verstuurd wordt. */
export function verzendGrootte(tekst: string): number {
  return new URLSearchParams({ text: tekst }).toString().length - 'text='.length
}

/**
 * Knipt een tekst in stukken die elk onder MAX_STUK blijven, het liefst
 * tussen alinea's, anders tussen zinnen, anders tussen woorden, en alleen
 * als het echt niet anders kan midden in een woord. Aan elkaar geplakt geven
 * de stukken precies de oorspronkelijke tekst terug, zodat de plaats van een
 * fout klopt als je het begin van het stuk erbij optelt.
 */
export function knipTekst(tekst: string, max = MAX_STUK): { begin: number; tekst: string }[] {
  if (!tekst) return []
  // Splits na elk scheidingsteken, zodat het teken bij het vorige stuk blijft.
  const lagen = [/(?<=\n\s*\n)/, /(?<=[.!?…]\s+)/, /(?<=\s)/]
  const delen = (stuk: string, laag: number): string[] => {
    if (verzendGrootte(stuk) <= max) return [stuk]
    if (laag >= lagen.length) {
      // Geen scheiding meer: op tekens, zonder een surrogaatpaar te breken.
      const uit: string[] = []
      let huidig = ''
      for (const teken of stuk) {
        if (huidig && verzendGrootte(huidig + teken) > max) {
          uit.push(huidig)
          huidig = ''
        }
        huidig += teken
      }
      if (huidig) uit.push(huidig)
      return uit
    }
    return stuk.split(lagen[laag]!).flatMap((d) => delen(d, laag + 1))
  }
  // Kleine delen weer samenvoegen tot stukken die zo groot mogelijk zijn.
  const stukken: { begin: number; tekst: string }[] = []
  let begin = 0
  let huidig = ''
  for (const d of delen(tekst, 0)) {
    if (huidig && verzendGrootte(huidig + d) > max) {
      stukken.push({ begin, tekst: huidig })
      begin += huidig.length
      huidig = ''
    }
    huidig += d
  }
  if (huidig) stukken.push({ begin, tekst: huidig })
  return stukken
}

/** Wat LanguageTool per fout teruggeeft (het deel dat we gebruiken). */
export type LtMatch = {
  message?: string
  shortMessage?: string
  offset: number
  length: number
  replacements?: { value: string }[]
  context?: { text: string; offset: number; length: number }
  rule?: { id?: string; category?: { name?: string } }
}

const ltSchema = z.object({
  matches: z.array(
    z
      .object({
        message: z.string().optional(),
        shortMessage: z.string().optional(),
        offset: z.number().int().nonnegative(),
        length: z.number().int().nonnegative(),
        replacements: z.array(z.object({ value: z.string() }).passthrough()).optional(),
        context: z.object({ text: z.string(), offset: z.number(), length: z.number() }).passthrough().optional(),
        rule: z.object({ id: z.string().optional(), category: z.object({ name: z.string().optional() }).passthrough().optional() }).passthrough().optional(),
      })
      .passthrough(),
  ),
})

/** Leest het antwoord van LanguageTool. Een antwoord zonder matches-lijst is een fout. */
export function leesLtAntwoord(json: unknown): LtMatch[] {
  const r = ltSchema.safeParse(json)
  if (!r.success) throw new NalezenFout('LanguageTool gaf een antwoord dat we niet begrijpen.')
  return r.data.matches
}

/**
 * Zet de fouten van LanguageTool om in wat we bewaren, met de uitzonderingen
 * eruit. `stuk` is het stuk tekst dat naar LanguageTool ging: de plaats van
 * een fout is binnen dat stuk.
 */
export function naarSpellingFouten(stuk: string, matches: LtMatch[], termen: readonly string[] = UITZONDERINGEN): WebsiteSpellingFout[] {
  const bereiken = uitzonderingBereiken(stuk, termen)
  const uit: WebsiteSpellingFout[] = []
  for (const m of matches) {
    if (valtBinnenUitzondering(m.offset, m.length, bereiken)) continue
    const fragment = stuk.slice(m.offset, m.offset + m.length)
    uit.push({
      bericht: m.message || m.shortMessage || 'Mogelijke fout',
      context: m.context
        ? { tekst: m.context.text, begin: m.context.offset, lengte: m.context.length }
        : { tekst: stuk.slice(Math.max(0, m.offset - 40), m.offset + m.length + 40), begin: Math.min(40, m.offset), lengte: m.length },
      fragment,
      voorstellen: (m.replacements ?? []).slice(0, 5).map((r) => r.value),
      regel: m.rule?.id ?? 'ONBEKEND',
      categorie: m.rule?.category?.name ?? null,
    })
  }
  return uit
}

/**
 * Hoe lang we wachten na een verzoek aan LanguageTool. De gratis API staat
 * 20 verzoeken en 75 KB per minuut toe: minstens drie seconden, en langer na
 * een groot stuk. De betaalde API is ruimer.
 */
export function pauzeNa(grootte: number, betaald: boolean): number {
  if (betaald) return 500
  return Math.max(3100, Math.ceil((grootte / 75_000) * 60_000))
}

/** Hooguit zoveel pagina's per klik op "Spelling controleren" voor de selectie. */
export const MAX_SELECTIE = 20
