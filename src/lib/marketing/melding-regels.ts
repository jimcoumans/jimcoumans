/* -------------------------------------------------------------------------
   De melding onder het hoofdmenu van jamesrobinson.nl: de regels, los van
   de database.

   Alles hier is een gewone functie zonder netwerk of database, zodat het te
   testen is zonder iets te draaien: wat een geldige soort is, wat een
   geldige melding is, hoe lang een tekst mag zijn, en wat de website te zien
   krijgt.
   ------------------------------------------------------------------------- */

export class MeldingFout extends Error {}

export const KLEUREN = ['blauw', 'rood', 'oranje', 'paars', 'groen', 'zwart'] as const
export type Kleur = (typeof KLEUREN)[number]

export const KLEUR_NAAM: Record<Kleur, string> = {
  blauw: 'Blauw',
  rood: 'Rood',
  oranje: 'Oranje',
  paars: 'Paars',
  groen: 'Groen',
  zwart: 'Zwart',
}

export function isKleur(s: unknown): s is Kleur {
  return typeof s === 'string' && (KLEUREN as readonly string[]).includes(s)
}

/** Met een label moet de tekst op één regel passen. */
export const MAX_MET_LABEL = 45
/** Zonder label mag de tekst langer zijn. */
export const MAX_ZONDER_LABEL = 120
/** Zo lang mag een label zijn, van een soort of een eigen label. */
export const MAX_LABEL = 20
/** Zo lang mag een link zijn. */
export const MAX_HREF = 500

/** De hoogste grens die een soort mag hebben: 45 met label, 120 zonder. */
export function grensVoorSoort(label: string | null): number {
  return label ? MAX_MET_LABEL : MAX_ZONDER_LABEL
}

/**
 * Het aantal tekens zoals een mens ze telt (en Postgres met length()): een
 * emoji of een letter met accent is één teken, niet twee.
 */
export function telTekens(s: string): number {
  return [...s].length
}

/** Een tekst op één regel: regeleinden en dubbele spaties worden één spatie. */
function eenRegel(s: unknown): string {
  return String(s ?? '').replace(/\s+/g, ' ').trim()
}

function leesLabel(s: unknown, wat: string): string | null {
  const label = eenRegel(s)
  if (!label) return null
  if (telTekens(label) > MAX_LABEL) throw new MeldingFout(`${wat} is te lang (hooguit ${MAX_LABEL} tekens).`)
  return label
}

/* --------------------------------- Soorten --------------------------------- */

export type SoortInvoer = { naam: string; label: string | null; kleur: Kleur; maxTekens: number }

/**
 * Leest een soort uit het formulier. Zonder max aantal tekens krijgt hij de
 * hoogste grens die past: 45 met label, 120 zonder. Een hogere grens dan dat
 * weigeren we, ook als het formulier hem stuurt.
 */
export function leesSoort(invoer: { naam?: unknown; label?: unknown; kleur?: unknown; maxTekens?: unknown }): SoortInvoer {
  const naam = eenRegel(invoer.naam)
  if (!naam) throw new MeldingFout('Geef de soort een naam.')
  if (telTekens(naam) > 40) throw new MeldingFout('De naam is te lang (hooguit 40 tekens).')
  const label = leesLabel(invoer.label, 'Het label')
  if (!isKleur(invoer.kleur)) throw new MeldingFout(`Kies een kleur: ${KLEUREN.join(', ')}.`)
  const grens = grensVoorSoort(label)
  const ruw = String(invoer.maxTekens ?? '').trim()
  const maxTekens = ruw === '' ? grens : Number(ruw)
  if (!Number.isInteger(maxTekens) || maxTekens < 1) throw new MeldingFout('Het maximaal aantal tekens is een heel getal van 1 of meer.')
  if (maxTekens > grens) {
    throw new MeldingFout(
      label
        ? `Met een label moet de tekst op één regel passen: hooguit ${MAX_MET_LABEL} tekens.`
        : `Zonder label mag een melding hooguit ${MAX_ZONDER_LABEL} tekens hebben.`,
    )
  }
  return { naam, label, kleur: invoer.kleur, maxTekens }
}

/** De vaste naam voor de website, gemaakt van de naam: "Event 2027" wordt "event-2027". */
export function maakSleutel(naam: string): string {
  const s = naam
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '')
  if (!s) throw new MeldingFout('Gebruik in de naam minstens één letter of cijfer.')
  return s
}

/**
 * Als een soort strenger wordt (lager maximum, of er komt een label bij),
 * mogen de meldingen van die soort er niet ineens buiten vallen. Dan
 * weigeren we de wijziging en zeggen we welke melding te lang is.
 */
export function controleerMeldingenBijSoort(soort: Pick<SoortInvoer, 'maxTekens'>, meldingen: { tekst: string }[]): void {
  const te = meldingen.find((m) => telTekens(m.tekst) > soort.maxTekens)
  if (te) {
    throw new MeldingFout(
      `De melding "${te.tekst}" heeft ${telTekens(te.tekst)} tekens en past dan niet meer (hooguit ${soort.maxTekens}). Maak die eerst korter.`,
    )
  }
}

/* -------------------------------- Meldingen -------------------------------- */

/** Een link is een pad op de site (/intelligence) of een volledige URL met http(s). Leeg: geen link. */
export function leesHref(s: unknown): string | null {
  const href = String(s ?? '').trim()
  if (!href) return null
  if (href.length > MAX_HREF) throw new MeldingFout(`De link is te lang (hooguit ${MAX_HREF} tekens).`)
  if (/\s/.test(href)) throw new MeldingFout('Een link heeft geen spaties.')
  if (href.startsWith('/')) {
    if (href.startsWith('//')) throw new MeldingFout('Een pad begint met één slash, bijvoorbeeld /intelligence.')
    return href
  }
  let url: URL
  try {
    url = new URL(href)
  } catch {
    throw new MeldingFout('Vul een pad in zoals /intelligence, of een volledige link die met https:// begint.')
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new MeldingFout('Een link begint met https:// of http://.')
  return href
}

export type MeldingSoort = { id: string; sleutel: string; naam: string; label: string | null; kleur: Kleur; maxTekens: number }

export type MeldingInvoer = {
  label: string | null
  tekst: string
  href: string | null
  tonenVanaf: Date | null
  tonenTot: Date | null
}

/**
 * Leest een melding uit het formulier, met de soort die erbij hoort. De
 * tekst komt op één regel en mag niet langer zijn dan de soort toestaat. Een
 * eigen label kan alleen bij een soort die een label heeft.
 */
export function leesMelding(
  invoer: { label?: unknown; tekst?: unknown; href?: unknown; tonenVanaf?: Date | null; tonenTot?: Date | null },
  soort: Pick<MeldingSoort, 'label' | 'maxTekens'>,
): MeldingInvoer {
  const tekst = eenRegel(invoer.tekst)
  if (!tekst) throw new MeldingFout('Schrijf de tekst van de melding.')
  const lengte = telTekens(tekst)
  if (lengte > soort.maxTekens) throw new MeldingFout(`De tekst is te lang: ${lengte} tekens, hooguit ${soort.maxTekens} bij deze soort.`)
  const label = leesLabel(invoer.label, 'Het eigen label')
  if (label && !soort.label) throw new MeldingFout('Deze soort heeft geen label, dus ook geen eigen label. Laat het leeg of kies een andere soort.')
  const tonenVanaf = invoer.tonenVanaf ?? null
  const tonenTot = invoer.tonenTot ?? null
  if (tonenVanaf && tonenTot && tonenTot <= tonenVanaf) throw new MeldingFout('Tonen tot moet na tonen vanaf liggen.')
  return { label, tekst, href: leesHref(invoer.href), tonenVanaf, tonenTot }
}

/* ---------------------------- Wat de site krijgt ---------------------------- */

export type PubliekeMelding = {
  soort: string
  label: string | null
  kleur: Kleur
  tekst: string
  href: string | null
  maxTekens: number
}

type MeldingRij = { aan: boolean; label: string | null; tekst: string; href: string | null; tonenVanaf: Date | null; tonenTot: Date | null }

/** Staat de melding nu op de site: aan, en binnen de tijden als die er zijn. */
export function isZichtbaar(m: Pick<MeldingRij, 'aan' | 'tonenVanaf' | 'tonenTot'>, nu: Date): boolean {
  if (!m.aan) return false
  if (m.tonenVanaf && nu < m.tonenVanaf) return false
  if (m.tonenTot && nu >= m.tonenTot) return false
  return true
}

/**
 * Voor GET /api/publiek/website-melding: de melding die nu aan staat, of
 * null. Het label is al opgelost: het eigen label, anders dat van de soort,
 * anders null. Een soort zonder label geeft nooit een label.
 */
export function naarPubliekeMelding(rijen: { melding: MeldingRij; soort: Omit<MeldingSoort, 'id' | 'naam'> }[], nu: Date): PubliekeMelding | null {
  const r = rijen.find((x) => isZichtbaar(x.melding, nu))
  if (!r) return null
  const { melding: m, soort: s } = r
  return {
    soort: s.sleutel,
    label: s.label ? (m.label ?? s.label) : null,
    kleur: s.kleur,
    tekst: m.tekst,
    href: m.href,
    maxTekens: s.maxTekens,
  }
}

/* ------------------------------ Tijd in Amsterdam ------------------------------ */

const AMSTERDAM = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Europe/Amsterdam',
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
})

function delen(d: Date): Record<string, string> {
  return Object.fromEntries(AMSTERDAM.formatToParts(d).map((p) => [p.type, p.value]))
}

/** Hoeveel minuten Amsterdam op dat moment voor loopt op UTC (60 of 120). */
function verschilMinuten(d: Date): number {
  const p = delen(d)
  const alsUtc = Date.UTC(+p.year!, +p.month! - 1, +p.day!, +p.hour!, +p.minute!, +p.second!)
  return Math.round((alsUtc - Math.floor(d.getTime() / 1000) * 1000) / 60000)
}

/**
 * Een tijd uit een datum-tijdveld ("2026-12-01T09:00"), bedoeld als
 * Nederlandse tijd. Leeg geeft null; iets wat geen tijd is een fout.
 */
export function vanAmsterdamseTijd(s: unknown): Date | null {
  const t = String(s ?? '').trim()
  if (!t) return null
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(t)
  if (!m) throw new MeldingFout('Vul een datum en tijd in.')
  const alsUtc = Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!)
  let d = new Date(alsUtc - verschilMinuten(new Date(alsUtc)) * 60000)
  // Rond de wissel van zomer- naar wintertijd klopt de eerste schatting soms niet.
  d = new Date(alsUtc - verschilMinuten(d) * 60000)
  if (Number.isNaN(d.getTime())) throw new MeldingFout('Vul een datum en tijd in.')
  return d
}

/** Het omgekeerde, voor de beginwaarde van een datum-tijdveld. */
export function naarAmsterdamseTijd(d: Date | null): string {
  if (!d) return ''
  const p = delen(d)
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`
}
