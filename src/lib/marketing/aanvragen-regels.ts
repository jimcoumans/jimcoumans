import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'

/* -------------------------------------------------------------------------
   Aanvragen vanaf jamesrobinson.nl: de regels, los van de database.

   Alles hier is een gewone functie zonder netwerk of database, zodat het te
   testen is zonder iets te draaien: wat de site mag sturen, hoe antwoorden
   worden samengevoegd, de sleutel waarmee een aanvraag aangevuld mag worden,
   wanneer een aanvraag wordt hergebruikt, wat er in de mails staat, en welke
   gegevens er naar het CRM gaan.
   ------------------------------------------------------------------------- */

export class AanvraagFout extends Error {}
/** Te veel nieuwe aanvragen in een uur: een kapot script of een spamgolf. */
export class TeDrukFout extends AanvraagFout {}

export const AANVRAAG_SOORTEN = ['past_het', 'intelligence', 'podcast', 'productsheet'] as const
export type AanvraagSoort = (typeof AANVRAAG_SOORTEN)[number]

export const SOORT_NAAM: Record<AanvraagSoort, string> = {
  past_het: 'Past het bij ons?',
  intelligence: 'Intelligence',
  podcast: 'Podcast-wachtlijst',
  productsheet: 'Productsheet',
}

export const AANVRAAG_STATUSSEN = ['nieuw', 'in_behandeling', 'afgehandeld', 'geen_match'] as const
export type AanvraagStatus = (typeof AANVRAAG_STATUSSEN)[number]

export const AANVRAAG_STATUS_NAAM: Record<AanvraagStatus, string> = {
  nieuw: 'Nieuw',
  in_behandeling: 'In behandeling',
  afgehandeld: 'Afgehandeld',
  geen_match: 'Geen match',
}

export function isAanvraagSoort(s: unknown): s is AanvraagSoort {
  return typeof s === 'string' && (AANVRAAG_SOORTEN as readonly string[]).includes(s)
}

export function isAanvraagStatus(s: unknown): s is AanvraagStatus {
  return typeof s === 'string' && (AANVRAAG_STATUSSEN as readonly string[]).includes(s)
}

/** Het lokvakje, net als bij de sollicitatie. Een mens laat het leeg; een bot vult alles. */
export const LOKVELD = 'website'

/** Meer nieuwe aanvragen dan dit per uur is geen drukte maar een script. */
export const MAX_PER_UUR = 60

/** De antwoorden van één aanvraag samen, als JSON: hooguit 20 KB. */
export const MAX_ANTWOORDEN_BYTES = 20 * 1024
/** Eén tekstwaarde: hooguit 2000 tekens. */
export const MAX_TEKST = 2000
/** Zoveel vragen kan een aanvraag hebben; een sleutel is hooguit zo lang. */
export const MAX_VRAGEN = 100
export const MAX_SLEUTELNAAM = 80
/** De hoogste stap die we aannemen. Dezelfde grens staat als check in de database. */
export const MAX_STAP = 1000

/** Binnen deze tijd gaat een nieuwe start met hetzelfde mailadres verder op de open aanvraag. */
export const HERGEBRUIK_MS = 24 * 60 * 60 * 1000

/* ------------------------------ Kleine hulpjes ------------------------------ */

/** Een e-mailadres dat er tenminste uitziet als een e-mailadres. Dezelfde regel staat als check in de database. */
export function lijktOpEmail(waarde: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(waarde) && waarde.length <= 254
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/* ---------------------------- Starten (POST) ---------------------------- */

export type AanvraagStart = {
  soort: AanvraagSoort
  email: string
  bron: string | null
  utm: Record<string, string> | null
  /** Het lokvakje was gevuld: doen alsof, niets opslaan. */
  lijktBot: boolean
}

/** Het pad op de site waar iemand begon. Geen pad (bijvoorbeeld een hele URL): we bewaren het niet. */
export function leesBron(waarde: unknown): string | null {
  if (typeof waarde !== 'string') return null
  const t = waarde.trim()
  if (!t.startsWith('/') || t.startsWith('//') || /\s/.test(t)) return null
  return t.slice(0, 500)
}

/**
 * De utm-gegevens: alleen tekstwaarden, hooguit 20 sleutels van hooguit 50
 * tekens en waarden van hooguit 300 tekens. Leeg of geen object: null.
 */
export function leesUtm(waarde: unknown): Record<string, string> | null {
  if (!isObject(waarde)) return null
  const uit: Record<string, string> = {}
  for (const [k, v] of Object.entries(waarde)) {
    if (Object.keys(uit).length >= 20) break
    const sleutel = k.trim().slice(0, 50)
    if (!sleutel || typeof v !== 'string' || !v.trim()) continue
    uit[sleutel] = v.trim().slice(0, 300)
  }
  return Object.keys(uit).length ? uit : null
}

/** Leest de body van POST /api/aanvraag. Gooit een AanvraagFout bij iets wat we niet aannemen. */
export function leesStart(json: unknown): AanvraagStart {
  if (!isObject(json)) throw new AanvraagFout('De aanvraag is geen object.')
  const lok = json[LOKVELD]
  const lijktBot = typeof lok === 'string' ? lok.trim() !== '' : lok !== undefined && lok !== null && lok !== false
  if (!isAanvraagSoort(json.soort)) throw new AanvraagFout(`Onbekende soort. Kies uit: ${AANVRAAG_SOORTEN.join(', ')}.`)
  const email = typeof json.email === 'string' ? json.email.trim().toLowerCase() : ''
  if (!lijktOpEmail(email)) throw new AanvraagFout('Het e-mailadres klopt niet.')
  return { soort: json.soort, email, bron: leesBron(json.bron), utm: leesUtm(json.utm), lijktBot }
}

/* ---------------------------- Aanvullen (PATCH) ---------------------------- */

export type AntwoordWaarde = string | number | boolean | null | (string | number)[]
export type Antwoorden = Record<string, AntwoordWaarde>

export type AanvraagAanvulling = {
  id: string
  sleutel: string
  antwoorden: Antwoorden
  stap: number
  afgerond: boolean
}

/** Hoeveel bytes de antwoorden als JSON zijn. */
export function antwoordenGrootte(a: Record<string, unknown>): number {
  return Buffer.byteLength(JSON.stringify(a), 'utf8')
}

/**
 * Controleert de antwoorden van de site. Sleutels zijn vrij (de site bepaalt
 * de vragen), waarden zijn tekst, getal, ja/nee, leeg, of een lijst met tekst
 * of getallen (voor meerkeuze). Geen geneste objecten: die kan niemand in
 * het portaal lezen.
 */
export function leesAntwoorden(waarde: unknown): Antwoorden {
  if (waarde === undefined || waarde === null) return {}
  if (!isObject(waarde)) throw new AanvraagFout('De antwoorden moeten een object zijn.')
  const sleutels = Object.keys(waarde)
  if (sleutels.length > MAX_VRAGEN) throw new AanvraagFout(`Te veel antwoorden (hooguit ${MAX_VRAGEN}).`)
  const uit: Antwoorden = {}
  for (const sleutel of sleutels) {
    const k = sleutel.trim()
    if (!k || k.length > MAX_SLEUTELNAAM) throw new AanvraagFout(`Een vraag heeft een lege of te lange naam (hooguit ${MAX_SLEUTELNAAM} tekens).`)
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') throw new AanvraagFout(`Ongeldige vraagnaam: ${k}.`)
    const v = waarde[sleutel]
    if (v === null || typeof v === 'boolean') uit[k] = v
    else if (typeof v === 'number') {
      if (!Number.isFinite(v)) throw new AanvraagFout(`Het antwoord op ${k} is geen geldig getal.`)
      uit[k] = v
    } else if (typeof v === 'string') {
      if (v.length > MAX_TEKST) throw new AanvraagFout(`Het antwoord op ${k} is te lang (hooguit ${MAX_TEKST} tekens).`)
      uit[k] = v.trim()
    } else if (Array.isArray(v)) {
      if (v.length > 50) throw new AanvraagFout(`Het antwoord op ${k} heeft te veel keuzes.`)
      const lijst: (string | number)[] = []
      for (const x of v) {
        if (typeof x === 'string') {
          if (x.length > MAX_TEKST) throw new AanvraagFout(`Een keuze bij ${k} is te lang (hooguit ${MAX_TEKST} tekens).`)
          lijst.push(x.trim())
        } else if (typeof x === 'number' && Number.isFinite(x)) lijst.push(x)
        else throw new AanvraagFout(`Het antwoord op ${k} bevat iets anders dan tekst of getallen.`)
      }
      uit[k] = lijst
    } else throw new AanvraagFout(`Het antwoord op ${k} is geen tekst, getal, ja/nee of lijst.`)
  }
  if (antwoordenGrootte(uit) > MAX_ANTWOORDEN_BYTES) throw new AanvraagFout('De antwoorden zijn samen te groot (hooguit 20 KB).')
  return uit
}

/** Leest de body van PATCH /api/aanvraag. */
export function leesAanvulling(json: unknown): AanvraagAanvulling {
  if (!isObject(json)) throw new AanvraagFout('De aanvulling is geen object.')
  const id = typeof json.id === 'string' ? json.id.trim() : ''
  if (!UUID.test(id)) throw new AanvraagFout('Het id van de aanvraag klopt niet.')
  const sleutel = typeof json.sleutel === 'string' ? json.sleutel.trim() : ''
  if (!sleutel || sleutel.length > 200) throw new AanvraagFout('De sleutel ontbreekt.')
  const stap = json.stap
  if (typeof stap !== 'number' || !Number.isInteger(stap) || stap < 0 || stap > MAX_STAP) {
    throw new AanvraagFout(`De stap moet een heel getal zijn van 0 tot en met ${MAX_STAP}.`)
  }
  if (json.afgerond !== undefined && typeof json.afgerond !== 'boolean') throw new AanvraagFout('Afgerond is ja of nee.')
  return { id, sleutel, antwoorden: leesAntwoorden(json.antwoorden), stap, afgerond: json.afgerond === true }
}

export type HuidigeAanvraag = { antwoorden: Record<string, unknown>; stap: number; afgerond: boolean }
export type Samengevoegd = { antwoorden: Record<string, unknown>; stap: number; afgerond: boolean; netAfgerond: boolean }

/**
 * Voegt een aanvulling samen met wat er al stond.
 *
 * - Antwoorden: nieuwe sleutels komen erbij, bestaande worden overschreven,
 *   wat niet meekomt blijft staan. Samen hooguit 20 KB.
 * - Stap: de hoogste die we zagen. Wie terugklikt, kwam toch zo ver.
 * - Afgerond: blijft afgerond. `netAfgerond` zegt of het nu pas gebeurde,
 *   zodat de mail met alle antwoorden maar één keer gaat.
 */
export function voegSamen(huidig: HuidigeAanvraag, aanvulling: Pick<AanvraagAanvulling, 'antwoorden' | 'stap' | 'afgerond'>): Samengevoegd {
  const antwoorden = { ...(isObject(huidig.antwoorden) ? huidig.antwoorden : {}), ...aanvulling.antwoorden }
  if (antwoordenGrootte(antwoorden) > MAX_ANTWOORDEN_BYTES) throw new AanvraagFout('De antwoorden zijn samen te groot (hooguit 20 KB).')
  if (Object.keys(antwoorden).length > MAX_VRAGEN) throw new AanvraagFout(`Te veel antwoorden (hooguit ${MAX_VRAGEN}).`)
  const afgerond = huidig.afgerond || aanvulling.afgerond
  return { antwoorden, stap: Math.max(huidig.stap, aanvulling.stap), afgerond, netAfgerond: afgerond && !huidig.afgerond }
}

/* --------------------------------- De sleutel --------------------------------- */

/** Een nieuwe, willekeurige sleutel: 32 bytes, base64url. */
export function maakSleutel(): string {
  return randomBytes(32).toString('base64url')
}

/** Wat we bewaren: de sha256 van de sleutel, als hex. De sleutel zelf staat nergens. */
export function hashSleutel(sleutel: string): string {
  return createHash('sha256').update(sleutel, 'utf8').digest('hex')
}

/** Of deze sleutel bij deze hash hoort. In vaste tijd. */
export function sleutelKlopt(sleutel: string, hash: string | null | undefined): boolean {
  if (!hash || !sleutel) return false
  const a = Buffer.from(hashSleutel(sleutel), 'hex')
  const b = Buffer.from(hash, 'hex')
  return a.length === b.length && a.length > 0 && timingSafeEqual(a, b)
}

/* ------------------------------- Hergebruiken ------------------------------- */

/**
 * Of een nieuwe start met hetzelfde mailadres verder mag op deze aanvraag in
 * plaats van een nieuwe te maken: dezelfde soort, nog niet afgerond, nog
 * niet opgepakt (status nieuw), en niet ouder dan 24 uur. Zo levert iemand
 * die de pagina herlaadt of later die dag terugkomt geen tweede regel op.
 */
export function magHergebruiken(
  a: { soort: string; email: string; afgerond: boolean; status: string; createdAt: Date },
  start: { soort: string; email: string },
  nu: Date,
): boolean {
  return (
    a.soort === start.soort &&
    a.email.toLowerCase() === start.email.toLowerCase() &&
    !a.afgerond &&
    a.status === 'nieuw' &&
    nu.getTime() - a.createdAt.getTime() < HERGEBRUIK_MS &&
    a.createdAt.getTime() <= nu.getTime()
  )
}

/* ---------------------------------- Mails ---------------------------------- */

/** Een antwoord als leesbare tekst. */
/** Leesbare namen voor de vragen van de site; een onbekende sleutel wordt netjes gemaakt. */
const VRAAG_NAAM: Record<string, string> = {
  naam: 'Naam', bedrijfsnaam: 'Bedrijf', website: 'Website', doelen: 'Wil bereiken', branche: 'Branche',
  plaats: 'Gevestigd in', marketing_nu: 'Nu al bezig met', wie_nu: 'Marketing gedaan door', budget: 'Marketingbudget per maand',
  ambitie: 'Over een jaar', belemmering: 'Wat tegenhoudt', start: 'Wil beginnen', beslisser: 'Beslisser', bron: 'Gevonden via',
  telefoon: 'Telefoon', concurrenten: 'Concurrenten', tool: 'Tool', richting: 'Richting', doel: 'Doel',
  // De intake voor de AI-scan (Intelligence).
  naamvarianten: 'Ook bekend als', aanbod: 'Aanbod (belangrijkste eerst)', doelgroep: 'Werkt vooral voor',
  werkgebied: 'Ook gevonden worden in', onderscheid: 'Onderscheidend',
}
export function vraagNaam(sleutel: string): string {
  if (VRAAG_NAAM[sleutel]) return VRAAG_NAAM[sleutel]
  if (sleutel.endsWith('_anders')) return `${vraagNaam(sleutel.slice(0, -7))} (anders)`
  const t = sleutel.replace(/_/g, ' ')
  return t.charAt(0).toUpperCase() + t.slice(1)
}

export function antwoordTekst(v: unknown): string {
  if (v === null || v === undefined || v === '') return '–'
  if (v === true) return 'ja'
  if (v === false) return 'nee'
  if (Array.isArray(v)) return v.length ? v.map(String).join(', ') : '–'
  if (typeof v === 'object') return JSON.stringify(v)
  return String(v)
}

type MailAanvraag = {
  id: string
  soort: AanvraagSoort
  email: string
  bron: string | null
  utm: Record<string, string> | null
  antwoorden: Record<string, unknown>
  stap: number
}

function bronRegels(a: Pick<MailAanvraag, 'bron' | 'utm'>): string[] {
  const regels = [`Begonnen op: ${a.bron ?? 'onbekend'}`]
  if (a.utm && Object.keys(a.utm).length) regels.push(`Campagne: ${Object.entries(a.utm).map(([k, v]) => `${k}=${v}`).join(', ')}`)
  return regels
}

/** De mail zodra het mailadres binnen is. */
export function mailGestart(a: MailAanvraag, beheerUrl: string | null): { onderwerp: string; tekst: string } {
  return {
    onderwerp: `Nieuwe aanvraag gestart: ${SOORT_NAAM[a.soort]} (${a.email})`,
    tekst: [
      `Er is een nieuwe aanvraag gestart op de website: ${SOORT_NAAM[a.soort]}.`,
      '',
      `Mailadres: ${a.email}`,
      ...bronRegels(a),
      '',
      'De vragen komen nu een voor een. Als de aanvraag af is, krijg je een tweede mail met alle antwoorden. Haakt iemand af, dan heb je in elk geval het mailadres.',
      ...(beheerUrl ? ['', `In het portaal: ${beheerUrl}`] : []),
    ].join('\n'),
  }
}

/** De mail met alle antwoorden, als de aanvraag af is. */
export function mailAfgerond(a: MailAanvraag, beheerUrl: string | null, extra: string[] = []): { onderwerp: string; tekst: string } {
  const gegevens = crmGegevens(a.antwoorden, a.email)
  const naam = gegevens.bedrijf ?? gegevens.naam ?? a.email
  const vragen = Object.entries(a.antwoorden)
  return {
    onderwerp: `Aanvraag afgerond: ${SOORT_NAAM[a.soort]} (${naam})`,
    tekst: [
      `De aanvraag ${SOORT_NAAM[a.soort]} van ${a.email} is afgerond.`,
      '',
      ...(vragen.length ? vragen.map(([k, v]) => `${k}: ${antwoordTekst(v)}`) : ['(geen antwoorden)']),
      '',
      ...bronRegels(a),
      ...(extra.length ? ['', ...extra] : []),
      ...(beheerUrl ? ['', `In het portaal: ${beheerUrl}`] : []),
    ].join('\n'),
  }
}

/* ------------------------------- Naar het CRM ------------------------------- */

export type CrmGegevens = {
  bedrijf: string | null
  website: string | null
  naam: string | null
  telefoon: string | null
  email: string
}

/** Zoekt een antwoord onder meerdere mogelijke namen, zonder op hoofdletters te letten. */
function zoek(antwoorden: Record<string, unknown>, ...namen: string[]): string | null {
  const opNaam = new Map(Object.entries(antwoorden).map(([k, v]) => [k.toLowerCase().replace(/[\s-]/g, '_'), v]))
  for (const n of namen) {
    const v = opNaam.get(n)
    if (typeof v === 'string' && v.trim()) return v.trim().slice(0, 300)
    if (typeof v === 'number') return String(v)
  }
  return null
}

/**
 * De gegevens voor het CRM uit de antwoorden. De site bepaalt de vragen, dus
 * we zoeken onder de gangbare namen. Wat er niet is, blijft leeg; het
 * mailadres is er altijd.
 */
export function crmGegevens(antwoorden: Record<string, unknown>, email: string): CrmGegevens {
  const a = isObject(antwoorden) ? antwoorden : {}
  const voornaam = zoek(a, 'voornaam', 'first_name', 'firstname')
  const achternaam = zoek(a, 'achternaam', 'last_name', 'lastname')
  const samen = [voornaam, achternaam].filter(Boolean).join(' ')
  return {
    bedrijf: zoek(a, 'bedrijfsnaam', 'bedrijf', 'organisatie', 'company', 'company_name', 'bedrijf_naam'),
    website: zoek(a, 'website', 'url', 'site', 'webadres', 'domein', 'website_url'),
    naam: zoek(a, 'naam', 'name', 'volledige_naam', 'contactpersoon') ?? (samen || null),
    telefoon: zoek(a, 'telefoon', 'telefoonnummer', 'phone', 'tel', 'mobiel'),
    email,
  }
}

/** Het domein van een website, om een bestaand bedrijf te herkennen: zonder schema, www en pad. */
export function domeinVan(website: string | null | undefined): string | null {
  if (!website) return null
  const t = website.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '')
  const d = t.split(/[/?#]/)[0] ?? ''
  return /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d) ? d : null
}

/** Een notitie bij de deal: alle antwoorden, zodat sales niet hoeft te zoeken. */
export function dealNotitie(a: { soort: AanvraagSoort; antwoorden: Record<string, unknown>; bron: string | null }): string {
  const vragen = Object.entries(a.antwoorden)
  return [
    `Aanvraag via de website: ${SOORT_NAAM[a.soort]}${a.bron ? ` (begonnen op ${a.bron})` : ''}.`,
    '',
    ...(vragen.length ? vragen.map(([k, v]) => `${k}: ${antwoordTekst(v)}`) : ['(geen antwoorden)']),
  ].join('\n')
}
