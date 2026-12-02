import { z } from 'zod'

/* -------------------------------------------------------------------------
   Nalezen van jamesrobinson.nl: de regels, los van de database.

   Alles hier is een gewone functie zonder netwerk of database, zodat het te
   testen is zonder iets te draaien: hoe een pad eruit moet zien, wat de
   website als antwoord mag sturen, wat er bij het ophalen verandert, de stand
   per onderdeel, de filters, en wat er als akkoord naar de site gaat.
   ------------------------------------------------------------------------- */

export class NalezenFout extends Error {}

export const REVIEW_STATUSSEN = ['te_lezen', 'gelezen', 'aanpassen', 'akkoord'] as const
export type ReviewStatus = (typeof REVIEW_STATUSSEN)[number]

export const STATUS_NAAM: Record<ReviewStatus, string> = {
  te_lezen: 'Te lezen',
  gelezen: 'Gelezen',
  aanpassen: 'Aanpassen',
  akkoord: 'Akkoord',
}

export function isReviewStatus(s: unknown): s is ReviewStatus {
  return typeof s === 'string' && (REVIEW_STATUSSEN as readonly string[]).includes(s)
}

/* --------------------------------- Paden --------------------------------- */

/**
 * Een pad begint met een slash, heeft geen lege stukken, geen spaties, geen
 * ? of #, en eindigt niet op een slash, behalve "/" zelf. Dezelfde regel
 * staat als check in de database (website_page_path_format).
 */
const PAD = /^\/([^/\s?#]+(\/[^/\s?#]+)*)?$/

export function isGeldigPad(pad: string): boolean {
  return PAD.test(pad)
}

/**
 * Maakt een pad netjes waar dat zonder twijfel kan (spaties eromheen, een
 * slash aan het eind), en geeft null als het geen pad is. Een volledige URL
 * of iets zonder slash vooraan raden we niet: dat is een fout van de site.
 */
export function normaliseerPad(invoer: string): string | null {
  const t = invoer.trim()
  if (!t.startsWith('/')) return null
  const pad = t.replace(/\/+$/, '') || '/'
  return isGeldigPad(pad) ? pad : null
}

/* ------------------------- Het antwoord van de site ------------------------- */

export type SitePagina = { pad: string; titel: string; soort: string | null; onderdeel: string | null }

const tekstOfNull = z
  .string()
  .nullish()
  .transform((s) => (s && s.trim() ? s.trim() : null))

const antwoordSchema = z.object({
  ok: z.literal(true),
  paginas: z.array(
    z.object({
      pad: z.string(),
      titel: tekstOfNull,
      soort: tekstOfNull,
      onderdeel: tekstOfNull,
    }),
  ),
})

/**
 * Leest het antwoord van GET /api/paginas op de website.
 *
 * Een pagina met een ongeldig pad slaan we over en tellen we, zodat dat
 * zichtbaar is in plaats van dat de hele lijst afketst. Komt een pad twee
 * keer voor, dan telt de eerste. Een pagina zonder titel krijgt het pad als
 * titel: liever een lelijke regel dan een pagina die niet nagelezen wordt.
 */
export function leesPaginasAntwoord(json: unknown): { paginas: SitePagina[]; overgeslagen: string[] } {
  const r = antwoordSchema.safeParse(json)
  if (!r.success) throw new NalezenFout('De website gaf een antwoord dat we niet begrijpen. Er is niets gewijzigd.')
  const gezien = new Set<string>()
  const paginas: SitePagina[] = []
  const overgeslagen: string[] = []
  for (const p of r.data.paginas) {
    const pad = normaliseerPad(p.pad)
    if (!pad) {
      overgeslagen.push(p.pad)
      continue
    }
    if (gezien.has(pad)) continue
    gezien.add(pad)
    paginas.push({ pad, titel: p.titel ?? pad, soort: p.soort, onderdeel: p.onderdeel })
  }
  return { paginas, overgeslagen }
}

/* ------------------------------- Ophalen ------------------------------- */

export type BestaandePagina = { id: string; path: string; removedAt: Date | null }

export type SyncPlan = {
  /** Alles wat de site meldde: nieuw of bijgewerkt. Status en notities zitten er bewust niet in. */
  gemeld: { path: string; title: string; kind: string | null; section: string | null; lastSeenAt: Date; removedAt: null }[]
  nieuw: string[]
  /** Stond als verwijderd, en is er weer. */
  terug: string[]
  /** Bestaat bij ons, maar de site meldt hem niet meer: krijgt removed_at. */
  weg: { id: string; path: string }[]
}

/**
 * Wat er verandert als de site deze pagina's meldt.
 *
 * - Een nieuw pad komt erbij (de database geeft hem status te_lezen).
 * - Een bestaand pad krijgt de titel, soort en het onderdeel van de site, een
 *   nieuwe last_seen_at, en removed_at gaat eraf.
 * - Een pad dat ontbreekt krijgt removed_at. Was hij al weg, dan blijft de
 *   oorspronkelijke datum staan.
 * - Status en notities raakt het ophalen nooit.
 *
 * Een lege lijst weigeren we: dat is vrijwel zeker een storing aan de kant
 * van de site, en anders zou alles in één klap als verwijderd gelden.
 */
export function planSync(bestaand: BestaandePagina[], gemeld: SitePagina[], nu: Date): SyncPlan {
  if (gemeld.length === 0) throw new NalezenFout('De website meldde geen enkele pagina. Er is niets gewijzigd; probeer het later opnieuw.')
  const opPad = new Map(bestaand.map((b) => [b.path, b]))
  const gemeldePaden = new Set(gemeld.map((g) => g.pad))
  const plan: SyncPlan = { gemeld: [], nieuw: [], terug: [], weg: [] }
  for (const g of gemeld) {
    const b = opPad.get(g.pad)
    if (!b) plan.nieuw.push(g.pad)
    else if (b.removedAt) plan.terug.push(g.pad)
    plan.gemeld.push({ path: g.pad, title: g.titel, kind: g.soort, section: g.onderdeel, lastSeenAt: nu, removedAt: null })
  }
  for (const b of bestaand) {
    if (!gemeldePaden.has(b.path) && !b.removedAt) plan.weg.push({ id: b.id, path: b.path })
  }
  return plan
}

/* ---------------------------- Status wijzigen ---------------------------- */

/**
 * De velden die bij een status horen. Akkoord legt vast wie en wanneer; elke
 * andere status wist dat. Blijft de status akkoord, dan blijft het oorspronkelijke
 * akkoord staan (bijvoorbeeld als alleen de notitie verandert).
 */
export function statusVelden(
  huidig: { status: ReviewStatus; approvedBy: string | null; approvedAt: Date | null },
  nieuw: ReviewStatus,
  door: string,
  nu: Date,
): { status: ReviewStatus; approvedBy: string | null; approvedAt: Date | null } {
  if (nieuw !== 'akkoord') return { status: nieuw, approvedBy: null, approvedAt: null }
  if (huidig.status === 'akkoord' && huidig.approvedAt) return { status: 'akkoord', approvedBy: huidig.approvedBy, approvedAt: huidig.approvedAt }
  return { status: 'akkoord', approvedBy: door, approvedAt: nu }
}

/** Akkoord geven of weer intrekken is aan een beheerder; de rest mag elke medewerker. */
export function vraagtBeoordelaar(van: ReviewStatus, naar: ReviewStatus): boolean {
  return van !== naar && (van === 'akkoord' || naar === 'akkoord')
}

/* --------------------------- Stand en filters --------------------------- */

export type NalezenRij = {
  id: string
  path: string
  title: string
  kind: string | null
  section: string | null
  status: ReviewStatus
  notes: string | null
  removedAt: Date | null
}

export type Telling = { onderdeel: string; totaal: number } & Record<ReviewStatus, number>

export const ZONDER_ONDERDEEL = 'Zonder onderdeel'

/** Per onderdeel hoeveel pagina's er zijn en in welke status, plus het totaal. Verwijderde pagina's tellen niet mee. */
export function telStand(rijen: Pick<NalezenRij, 'section' | 'status' | 'removedAt'>[]): { perOnderdeel: Telling[]; totaal: Telling } {
  const leeg = (onderdeel: string): Telling => ({ onderdeel, totaal: 0, te_lezen: 0, gelezen: 0, aanpassen: 0, akkoord: 0 })
  const per = new Map<string, Telling>()
  const totaal = leeg('Totaal')
  for (const r of rijen) {
    if (r.removedAt) continue
    const k = r.section ?? ZONDER_ONDERDEEL
    const t = per.get(k) ?? leeg(k)
    t.totaal++
    t[r.status]++
    totaal.totaal++
    totaal[r.status]++
    per.set(k, t)
  }
  return { perOnderdeel: [...per.values()].sort((a, b) => a.onderdeel.localeCompare(b.onderdeel, 'nl')), totaal }
}

export type NalezenFilters = { onderdeel?: string; soort?: string; status?: string; q?: string; verwijderd?: boolean }

/**
 * Filtert de lijst. Zonder `verwijderd` staan alleen pagina's die nog op de
 * site staan erin; met `verwijderd` juist alleen de verwijderde.
 */
export function filterPaginas<T extends NalezenRij>(rijen: T[], f: NalezenFilters): T[] {
  const q = f.q?.trim().toLowerCase()
  return rijen.filter((r) => {
    if (f.verwijderd ? !r.removedAt : r.removedAt) return false
    if (f.onderdeel && (r.section ?? ZONDER_ONDERDEEL) !== f.onderdeel) return false
    if (f.soort && r.kind !== f.soort) return false
    if (f.status && r.status !== f.status) return false
    if (q && !r.title.toLowerCase().includes(q) && !r.path.toLowerCase().includes(q)) return false
    return true
  })
}

/* ------------------------- Wat de site te zien krijgt ------------------------- */

export type AkkoordPagina = { pad: string; door: string | null; op: string }

/**
 * Alle pagina's met akkoord die nog op de site staan, voor
 * GET /api/publiek/website-akkoord. Alleen pad, wie en wanneer: notities zijn
 * intern en gaan nooit mee.
 */
export function naarAkkoordLijst(
  rijen: { path: string; status: ReviewStatus; approvedAt: Date | null; removedAt: Date | null; door: string | null }[],
): AkkoordPagina[] {
  return rijen
    .filter((r) => r.status === 'akkoord' && !r.removedAt && r.approvedAt)
    .map((r) => ({ pad: r.path, door: r.door, op: r.approvedAt!.toISOString() }))
    .sort((a, b) => a.pad.localeCompare(b.pad))
}

/**
 * Akkoord uit Nalezen en uit de contentmodule samen, één regel per pad. Het
 * akkoord uit Nalezen gaat voor; uit de content alleen hele paden (zonder #).
 */
export function voegAkkoordSamen(uitNalezen: AkkoordPagina[], uitContent: AkkoordPagina[]): AkkoordPagina[] {
  const per = new Map(uitNalezen.map((a) => [a.pad, a]))
  for (const c of uitContent) if (!c.pad.includes('#') && !per.has(c.pad)) per.set(c.pad, { pad: c.pad, door: c.door, op: c.op })
  return [...per.values()].sort((a, b) => a.pad.localeCompare(b.pad))
}

/** De link naar de pagina op de site, of null als WEBSITE_URL niet is ingesteld. */
export function siteLink(basis: string | undefined, pad: string): string | null {
  const b = basis?.trim().replace(/\/+$/, '')
  if (!b) return null
  return `${b}${pad === '/' ? '/' : pad}`
}

/* ------------------------------- Uit de praktijk ------------------------------- */

export type PraktijkPagina = { pad: string; tekst: string; door: string | null; op: string | null }

/** Zo lang mag een praktijkvoorbeeld zijn. */
export const MAX_PRAKTIJK = 5000

/**
 * Voor GET /api/publiek/website-praktijk: alle pagina's met een niet-lege
 * praktijktekst die nog op de site staan. `door` is de naam, nooit het
 * mailadres; de notities gaan nooit mee.
 */
export function naarPraktijkLijst(
  rijen: { path: string; practiceText: string | null; practiceUpdatedAt: Date | null; removedAt: Date | null; door: string | null }[],
): PraktijkPagina[] {
  return rijen
    .filter((r) => !r.removedAt && r.practiceText && r.practiceText.trim())
    .map((r) => ({
      pad: r.path,
      tekst: r.practiceText!.trim(),
      door: r.door && !r.door.includes('@') ? r.door : null,
      op: r.practiceUpdatedAt ? r.practiceUpdatedAt.toISOString() : null,
    }))
    .sort((a, b) => a.pad.localeCompare(b.pad))
}
