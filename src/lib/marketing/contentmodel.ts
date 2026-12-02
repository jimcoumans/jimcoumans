import { VELDEN, type Paginasoort, type Veld } from './velden'

/* -------------------------------------------------------------------------
   Het contentmodel van fase 0 (akkoord Jim, 2 december 2026): de regels
   zonder database. Talen, soorten zoals de site ze noemt, veldwaarden
   (tekst, lijst, objecten), wat "verouderd" is, en het lezen en plannen van
   een importbestand. Dezelfde typen staan aan de kant van de site in
   src/lib/inhoud-typen.ts.
   ------------------------------------------------------------------------- */

export type Taal = 'nl' | 'li' | 'de' | 'en'
export const TALEN: Taal[] = ['nl', 'li', 'de', 'en']
export const VERTAALTALEN: Taal[] = ['li', 'de', 'en']
export const TAAL_NAAM: Record<Taal, string> = { nl: 'Nederlands', li: 'Limburgs', de: 'Duits', en: 'Engels' }
export const isTaal = (t: unknown): t is Taal => typeof t === 'string' && (TALEN as string[]).includes(t)

/** De soorten zoals de site en het contract ze noemen. */
export type Soort =
  | 'pagina'
  | 'dienst'
  | 'microdienst'
  | 'kennisbank'
  | 'branche'
  | 'tool'
  | 'case'
  | 'klant'
  | 'teamlid'
  | 'event'
  | 'accreditatie'
  | 'partner'
  | 'nieuws'
  | 'faq'
  | 'review'
export const SOORTEN: Soort[] = ['pagina', 'dienst', 'microdienst', 'kennisbank', 'branche', 'tool', 'case', 'klant', 'teamlid', 'event', 'accreditatie', 'partner', 'nieuws', 'faq', 'review']
export const isSoort = (s: unknown): s is Soort => typeof s === 'string' && (SOORTEN as string[]).includes(s)

/** De waarde van content_kind in de database. page en insight zijn van het eerste model. */
export type ContentKind = Soort | 'page' | 'insight'

/** Het eerste model telt mee onder de soort die het dichtst bij ligt. */
export function soortVoorSite(kind: ContentKind): Soort {
  if (kind === 'page') return 'pagina'
  if (kind === 'insight') return 'kennisbank'
  return kind
}

/** Welke database-soorten bij een soort van de site horen (voor het filter van de API). */
export function kindsVoorSoort(soort: Soort): ContentKind[] {
  if (soort === 'pagina') return ['pagina', 'page']
  if (soort === 'kennisbank') return ['kennisbank', 'insight']
  return [soort]
}

/**
 * Soorten zonder eigen pagina: een goedgekeurde FAQ of review maakt het pad
 * waar hij op staat nog niet nagelezen. De rest telt in Nalezen als akkoord.
 */
const ZONDER_EIGEN_PAGINA: ContentKind[] = ['faq', 'review', 'event', 'klant', 'partner', 'page', 'insight']
export const heeftEigenPagina = (kind: ContentKind) => !ZONDER_EIGEN_PAGINA.includes(kind)

/** Bewijs: alleen met toestemming van elke gekoppelde klant naar buiten. */
const BEWIJS: ContentKind[] = ['case', 'review', 'faq', 'insight', 'klant']
export const isBewijs = (kind: ContentKind) => BEWIJS.includes(kind)

/* ------------------------------- Paden ------------------------------- */

/**
 * Een pad op de site: begint met een slash, geen spaties. Een anker mag
 * (events staan als /events#slug op één pagina). Geen slash aan het eind,
 * behalve "/" zelf.
 */
export function normaliseerContentPad(invoer: unknown): string | null {
  if (typeof invoer !== 'string') return null
  const p = invoer.trim()
  if (!/^\/[^\s?]*$/.test(p)) return null
  const [pad, anker] = p.split('#', 2) as [string, string | undefined]
  const schoon = pad.length > 1 ? pad.replace(/\/+$/, '') : pad
  if (!schoon || schoon.includes('//')) return null
  return anker !== undefined ? `${schoon || '/'}#${anker}` : schoon || '/'
}

/** Een hele pagina (geen anker): alleen die telt in Nalezen. */
export const isHelePagina = (pad: string) => !pad.includes('#')

/* ----------------------------- Veldwaarden ----------------------------- */

export type Veldwaarde = string | string[] | Record<string, string | string[]>[]

/** Leeg is: niets, alleen spaties, of een lege lijst. */
export function isLeegOpgeslagen(s: string | null | undefined): boolean {
  const t = String(s ?? '').trim()
  return !t || t === '[]'
}

const naarTekst = (x: unknown): string | null => {
  if (x === null || x === undefined) return null
  if (typeof x === 'string') return x
  if (typeof x === 'number') return String(x)
  if (typeof x === 'boolean') return x ? 'ja' : 'nee'
  return null
}

function naarObject(x: unknown): Record<string, string | string[]> | null {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return null
  const uit: Record<string, string | string[]> = {}
  for (const [k, v] of Object.entries(x as Record<string, unknown>)) {
    if (Array.isArray(v)) uit[k] = v.map(naarTekst).filter((s): s is string => s !== null)
    else {
      const s = naarTekst(v)
      if (s !== null) uit[k] = s
    }
  }
  return uit
}

/**
 * Elke waarde die binnenkomt (uit een importbestand of de API-vorm) als
 * Veldwaarde: getallen en ja/nee worden tekst, een los object een lijst met
 * één object. Wat niet past, geeft undefined.
 */
export function alsVeldwaarde(x: unknown): Veldwaarde | undefined {
  const s = naarTekst(x)
  if (s !== null) return s
  if (Array.isArray(x)) {
    if (x.every((v) => naarTekst(v) !== null)) return x.map((v) => naarTekst(v)!)
    const obj = x.map(naarObject)
    if (obj.every((v): v is Record<string, string | string[]> => v !== null)) return obj
    return undefined
  }
  const o = naarObject(x)
  return o ? [o] : undefined
}

export class VeldwaardeFout extends Error {}

/**
 * Van invoer naar wat in marketing_content_blocks.value staat. Tekst blijft
 * tekst; lijsten en objecten worden JSON. Uit het formulier komt een lijst
 * als één item per regel en objecten als JSON.
 */
export function naarOpslag(veld: Pick<Veld, 'vorm' | 'label'>, invoer: unknown): string {
  const vorm = veld.vorm ?? 'tekst'
  if (typeof invoer === 'string') {
    const t = invoer.replace(/\r\n/g, '\n').trim()
    if (vorm === 'tekst' || !t) return t
    if (t.startsWith('[') || t.startsWith('{')) {
      let ruw: unknown
      try {
        ruw = JSON.parse(t)
      } catch {
        throw new VeldwaardeFout(`${veld.label}: dit is geen geldige JSON.`)
      }
      return naarOpslag(veld, ruw)
    }
    if (vorm === 'lijst') return JSON.stringify(t.split('\n').map((r) => r.trim()).filter(Boolean))
    throw new VeldwaardeFout(`${veld.label}: schrijf dit als een JSON-lijst, bijvoorbeeld [{"vraag": "…", "antwoord": "…"}].`)
  }
  const w = alsVeldwaarde(invoer)
  if (w === undefined) throw new VeldwaardeFout(`${veld.label}: deze waarde past niet.`)
  if (typeof w === 'string') return vorm === 'tekst' ? w.trim() : naarOpslag(veld, w)
  if (vorm === 'tekst') throw new VeldwaardeFout(`${veld.label}: hier hoort tekst, geen lijst.`)
  return w.length ? JSON.stringify(w) : ''
}

/** Van wat in de database staat naar de Veldwaarde voor de site. */
export function uitOpslag(veld: Pick<Veld, 'vorm'> | undefined, s: string): Veldwaarde {
  const vorm = veld?.vorm ?? 'tekst'
  if (vorm === 'tekst') return s
  try {
    const w = alsVeldwaarde(JSON.parse(s))
    if (w !== undefined) return typeof w === 'string' ? [w] : w
  } catch {
    /* oude tekst in een lijstveld: één per regel */
  }
  return s.split('\n').map((r) => r.trim()).filter(Boolean)
}

/** Hoe een opgeslagen waarde in de editor staat: een lijst per regel, objecten als nette JSON. */
export function voorEditor(veld: Pick<Veld, 'vorm'>, s: string): string {
  if (!s || (veld.vorm ?? 'tekst') === 'tekst') return s
  const w = uitOpslag(veld, s)
  if (veld.vorm === 'lijst' && Array.isArray(w) && (w as unknown[]).every((x) => typeof x === 'string')) return (w as string[]).join('\n')
  return JSON.stringify(w, null, 2)
}

export const veldVan = (soort: Paginasoort, sleutel: string) => VELDEN[soort].find((v) => v.sleutel === sleutel)

/* ------------------------------ Verouderd ------------------------------ */

/**
 * Een vertaling is verouderd als hij gebaseerd is op een andere nl-versie
 * dan de huidige goedgekeurde. Nederlands zelf is nooit verouderd; zonder
 * goedgekeurde nl-versie is er niets om tegen af te zetten.
 */
export function isVerouderd(taal: Taal, bronVersie: string | null, huidigeNl: string | null): boolean {
  if (taal === 'nl' || !huidigeNl) return false
  return bronVersie !== huidigeNl
}

/* -------------------------------- Import -------------------------------- */

export const RELATIES = ['diensten', 'branches', 'tools', 'teamleden', 'cases'] as const
export type Relatie = (typeof RELATIES)[number]

/** Welke soorten een relatie kan raken. */
export const RELATIE_SOORTEN: Record<Relatie, ContentKind[]> = {
  diensten: ['dienst', 'microdienst'],
  branches: ['branche'],
  tools: ['tool'],
  teamleden: ['teamlid'],
  cases: ['case'],
}

export type ImportItem = {
  soort: Soort
  slug: string
  pad: string
  titel: string
  velden: Record<string, Veldwaarde>
  relaties: Record<Relatie, string[]> & { klanten: string[] }
  eigenaar: string | null
  /** Veldsleutels die deze soort niet kent: niet ingelezen. */
  onbekendeVelden: string[]
}

export type ImportFout = { plek: string; reden: string }

const tekstLijst = (x: unknown): string[] => (Array.isArray(x) ? x.map((v) => (typeof v === 'string' ? v.trim() : typeof v === 'object' && v && 'naam' in v ? String((v as { naam: unknown }).naam).trim() : '')).filter(Boolean) : [])

/**
 * Een importbestand lezen: een JSON-array van ImportItem. Een kapot item gaat
 * niet mee, met de reden erbij; de rest wel.
 */
export function leesImport(ruw: unknown, bron = 'bestand'): { items: ImportItem[]; fouten: ImportFout[] } {
  const items: ImportItem[] = [], fouten: ImportFout[] = []
  if (!Array.isArray(ruw)) return { items, fouten: [{ plek: bron, reden: 'Het bestand is geen lijst (JSON-array) van items.' }] }
  ruw.forEach((x, i) => {
    const plek = `${bron} #${i + 1}`
    if (!x || typeof x !== 'object') return fouten.push({ plek, reden: 'Geen item.' })
    const o = x as Record<string, unknown>
    if (!isSoort(o.soort)) return fouten.push({ plek, reden: `Onbekende soort: ${String(o.soort)}.` })
    const slug = typeof o.slug === 'string' ? o.slug.trim() : ''
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) return fouten.push({ plek, reden: `Ongeldige slug: ${String(o.slug)}.` })
    const pad = normaliseerContentPad(o.pad)
    if (!pad) return fouten.push({ plek: `${plek} (${slug})`, reden: `Ongeldig pad: ${String(o.pad)}.` })
    const titel = typeof o.titel === 'string' ? o.titel.trim() : ''
    if (!titel) return fouten.push({ plek: `${plek} (${slug})`, reden: 'Geen titel.' })
    const soortVelden = VELDEN[o.soort]
    const velden: Record<string, Veldwaarde> = {}
    const onbekendeVelden: string[] = []
    if (o.velden && typeof o.velden === 'object' && !Array.isArray(o.velden)) {
      for (const [k, v] of Object.entries(o.velden as Record<string, unknown>)) {
        const veld = soortVelden.find((f) => f.sleutel === k)
        const w = alsVeldwaarde(v)
        if (!veld || w === undefined) {
          onbekendeVelden.push(k)
          continue
        }
        try {
          naarOpslag(veld, w)
          velden[k] = w
        } catch {
          onbekendeVelden.push(`${k} (vorm past niet)`)
        }
      }
    }
    const r = (o.relaties && typeof o.relaties === 'object' ? o.relaties : {}) as Record<string, unknown>
    const eigenaar = typeof o.eigenaar === 'string' && o.eigenaar.includes('@') ? o.eigenaar.trim().toLowerCase() : null
    items.push({
      soort: o.soort,
      slug,
      pad,
      titel,
      velden,
      relaties: { diensten: tekstLijst(r.diensten), branches: tekstLijst(r.branches), tools: tekstLijst(r.tools), teamleden: tekstLijst(r.teamleden), cases: tekstLijst(r.cases), klanten: tekstLijst(r.klanten) },
      eigenaar,
      onbekendeVelden,
    })
  })
  return { items, fouten }
}

export type ImportStap = { item: ImportItem; actie: 'nieuw' | 'overslaan'; reden?: string }

/**
 * Wat de import gaat doen. Overslaan als (soort, slug) al bestaat, of als
 * het bestand hem twee keer heeft. Nooit overschrijven: een bestaand item
 * blijft precies zoals het is.
 */
export function planImport(items: ImportItem[], bestaand: { soort: string; slug: string }[]): ImportStap[] {
  const al = new Set(bestaand.map((b) => `${b.soort}|${b.slug}`))
  const gezien = new Set<string>()
  return items.map((item) => {
    const k = `${item.soort}|${item.slug}`
    if (al.has(k)) return { item, actie: 'overslaan', reden: 'Bestaat al in het portaal.' }
    if (gezien.has(k)) return { item, actie: 'overslaan', reden: 'Staat twee keer in het bestand.' }
    gezien.add(k)
    return { item, actie: 'nieuw' }
  })
}

/** Een relatie uit de site: een pad (begint met /) of een slug. */
export function zoekDoel(ref: string, kandidaten: { id: string; kind: string; slug: string | null; path: string | null }[], kinds: string[]) {
  const pad = ref.startsWith('/') ? normaliseerContentPad(ref) : null
  return kandidaten.find((k) => kinds.includes(k.kind) && (pad ? k.path === pad : k.slug === ref)) ?? null
}
