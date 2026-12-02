/* -------------------------------------------------------------------------
   Velddefinities per soort content. Eén centrale lijst: een pagina krijgt
   geen willekeurige eigen velden. Per veld ligt vast:
   - verplicht: moet gevuld (of bewust verborgen, waar dat mag) voor goedkeuring;
   - overnemen: een branchevariant mag de tekst van de algemene bron overnemen;
   - uniek: bij een indexeerbare variant moet het eigen tekst zijn, anders is
     het een kopie van de algemene pagina en heeft de URL geen bestaansrecht;
   - verbergen: mag bewust leeg blijven.

   De Performance Engine en de pakketconfiguratie zijn geen velden: die komen
   uit de centrale registers en kunnen per pagina niet worden overschreven.
   ------------------------------------------------------------------------- */

/** De soorten van het contentmodel (fase 0): dezelfde sleutels als de site. */
export type NieuweSoort = 'pagina' | 'dienst' | 'microdienst' | 'kennisbank' | 'branche' | 'tool' | 'klant' | 'teamlid' | 'event' | 'accreditatie' | 'partner' | 'nieuws'
export const NIEUWE_SOORTEN: NieuweSoort[] = ['pagina', 'dienst', 'microdienst', 'kennisbank', 'branche', 'tool', 'klant', 'teamlid', 'event', 'accreditatie', 'partner', 'nieuws']

export type Paginasoort = 'algemeen' | 'variant' | 'hub' | 'case' | 'review' | 'faq' | 'insight' | NieuweSoort

/**
 * De vorm van een veldwaarde, gelijk aan het contract met de site:
 * tekst (string), lijst (string[]) of objecten (Record<string, string | string[]>[]).
 * Lijsten en objecten staan als JSON in de database.
 */
export type Vorm = 'tekst' | 'lijst' | 'objecten'

export type Veld = {
  sleutel: string
  label: string
  uitleg?: string
  regels?: number
  verplicht?: boolean
  /** Alleen voor varianten: tekst van de algemene bron overnemen. */
  overnemen?: boolean
  /** Alleen voor varianten: moet eigen tekst zijn voor goedkeuring. */
  uniek?: boolean
  verbergen?: boolean
  groep: 'hero' | 'inhoud' | 'cta' | 'seo' | 'beeld' | 'bewijs'
  /** Standaard tekst. */
  vorm?: Vorm
  /** Bij objecten: de sleutels per object, als hulp in de editor. */
  sleutels?: string[]
}

const HERO: Veld[] = [
  { sleutel: 'hero_eyebrow', label: 'Eyebrow', groep: 'hero', overnemen: true, verbergen: true },
  { sleutel: 'hero_headline', label: 'Headline', groep: 'hero', verplicht: true, overnemen: true, uniek: true },
  { sleutel: 'hero_subheadline', label: 'Subheadline', groep: 'hero', overnemen: true, uniek: true, verbergen: true },
]
const SEO: Veld[] = [
  { sleutel: 'seo_title', label: 'SEO-titel', groep: 'seo', verplicht: true, uniek: true },
  { sleutel: 'seo_description', label: 'Metabeschrijving', groep: 'seo', verplicht: true, uniek: true, regels: 2 },
  { sleutel: 'indexeerbaar', label: 'Indexeerbaar', uitleg: 'Ja of nee. Een niet-indexeerbare variant hoeft geen unieke metadata.', groep: 'seo' },
]
const BEELD: Veld[] = [
  { sleutel: 'beeldbriefing', label: 'Beeldbriefing', groep: 'beeld', overnemen: true, verbergen: true, regels: 3 },
]

const ALGEMEEN: Veld[] = [
  ...HERO,
  { sleutel: 'introductie', label: 'Introductie', groep: 'inhoud', verplicht: true, overnemen: true, uniek: true, regels: 4 },
  { sleutel: 'definitie', label: 'Definitie en uitleg', groep: 'inhoud', verplicht: true, overnemen: true, regels: 5 },
  { sleutel: 'uitdagingen', label: 'Uitdagingen', groep: 'inhoud', overnemen: true, uniek: true, verbergen: true, regels: 5 },
  { sleutel: 'toepassingen', label: 'Toepassingen en voorbeelden', groep: 'inhoud', overnemen: true, uniek: true, verbergen: true, regels: 5 },
  { sleutel: 'werkwijze', label: 'Werkwijze', groep: 'inhoud', overnemen: true, verbergen: true, regels: 5 },
  { sleutel: 'kpis', label: "KPI's en meetwijze", groep: 'inhoud', overnemen: true, verbergen: true, regels: 4 },
  { sleutel: 'cta', label: 'Call to action', groep: 'cta', verplicht: true, overnemen: true, regels: 2 },
  ...SEO,
  ...BEELD,
]

const HUB: Veld[] = [
  ...HERO.map((v) => ({ ...v, overnemen: false })),
  { sleutel: 'introductie', label: 'Brancheintro', groep: 'inhoud', verplicht: true, regels: 4 },
  { sleutel: 'uitdagingen', label: 'Sectorspecifieke uitdagingen', groep: 'inhoud', verplicht: true, regels: 5 },
  { sleutel: 'doelen', label: 'Relevante doelen', groep: 'inhoud', verbergen: true, regels: 4 },
  { sleutel: 'cta', label: 'Call to action', groep: 'cta', verplicht: true, regels: 2 },
  ...SEO,
  ...BEELD.map((v) => ({ ...v, overnemen: false })),
]

/* Velden van het contentmodel. Hulpjes: t = tekst, l = lijst, o = objecten. */
type Extra = Partial<Omit<Veld, 'sleutel' | 'label'>>
const t = (sleutel: string, label: string, extra: Extra = {}): Veld => ({ sleutel, label, groep: 'inhoud', ...extra })
const l = (sleutel: string, label: string, extra: Extra = {}): Veld => ({ sleutel, label, groep: 'inhoud', vorm: 'lijst', uitleg: 'Eén per regel.', regels: 4, ...extra })
const o = (sleutel: string, label: string, sleutels: string[], extra: Extra = {}): Veld => ({
  sleutel,
  label,
  groep: 'inhoud',
  vorm: 'objecten',
  sleutels,
  uitleg: `Een lijst in JSON, per item: ${sleutels.join(', ')}.`,
  regels: 8,
  ...extra,
})
const V = { verplicht: true } as const
const FAQ_LIJST = o('faq', 'Veelgestelde vragen', ['vraag', 'antwoord'])
const STAPPEN = o('watWeDoen', 'Wat we doen', ['naam', 'tekst'])

const PAGINA: Veld[] = [
  t('titel', 'Titel (SEO)'),
  t('beschrijving', 'Beschrijving (meta)', { regels: 2 }),
  t('label', 'Label'),
  t('kop', 'Kop', V),
  t('intro', 'Intro', { regels: 3 }),
  o('secties', 'Secties', ['kop', 'tekst', 'lijst', 'nodig']),
  t('registerId', 'Register-id', { groep: 'seo' }),
]
const DIENST: Veld[] = [
  t('naam', 'Naam'),
  t('titel', 'Titel (SEO)'),
  t('beschrijving', 'Beschrijving (meta)', { regels: 2 }),
  t('groep', 'Groep in de Engine'),
  t('kop', 'Kop', V),
  t('intro', 'Intro', { ...V, regels: 3 }),
  t('watHetIs', 'Wat het is', { regels: 5 }),
  l('wanneer', 'Wanneer'),
  STAPPEN,
  l('waaropMeten', 'Waarop we meten'),
  t('inDeEngine', 'In de Engine', { regels: 3 }),
  l('doelen', 'Doelen'),
  l('kennisbank', 'Kennisbank'),
  FAQ_LIJST,
  t('registerId', 'Register-id', { groep: 'seo' }),
]
const MICRODIENST: Veld[] = [
  t('naam', 'Naam'),
  t('titel', 'Titel (SEO)'),
  t('beschrijving', 'Beschrijving (meta)', { regels: 2 }),
  t('groep', 'Groep in de Engine'),
  t('dienst', 'Dienst'),
  t('kop', 'Kop', V),
  t('intro', 'Intro', { ...V, regels: 3 }),
  t('watHetIs', 'Wat het is', { regels: 5 }),
  l('wanneer', 'Wanneer'),
  STAPPEN,
  l('watJeKrijgt', 'Wat je krijgt'),
  l('kennisbank', 'Kennisbank'),
  FAQ_LIJST,
  t('registerId', 'Register-id', { groep: 'seo' }),
]
const KENNISBANK: Veld[] = [
  t('titel', 'Titel (SEO)'),
  t('onderwerp', 'Onderwerp'),
  t('definitie', 'Definitie', { ...V, regels: 3 }),
  t('overzicht', 'Overzicht', { regels: 6 }),
  t('waarom', 'Waarom het ertoe doet', { regels: 4 }),
  l('voorbeelden', 'Voorbeelden'),
  l('tips', 'Tips'),
  t('conclusie', 'Conclusie', { regels: 3 }),
  l('synoniemen', 'Synoniemen'),
  l('verwant', 'Verwante begrippen'),
  o('links', 'Links', ['tekst', 'href']),
  t('registerId', 'Register-id', { groep: 'seo' }),
]
const BRANCHE: Veld[] = [
  t('naam', 'Naam'),
  t('titel', 'Titel (SEO)'),
  t('beschrijving', 'Beschrijving (meta)', { regels: 2 }),
  t('kop', 'Kop', V),
  t('intro', 'Intro', { ...V, regels: 3 }),
  t('watErSpeelt', 'Wat er speelt', { regels: 5 }),
  l('uitdagingen', 'Uitdagingen'),
  l('doelen', 'Doelen'),
  o('aanpak', 'Aanpak', ['naam', 'tekst']),
  t('regels', 'Regels en wetgeving', { regels: 3 }),
  l('voorbeelden', 'Voorbeelden'),
  l('diensten', 'Diensten'),
  l('kennisbank', 'Kennisbank'),
  FAQ_LIJST,
  t('registerId', 'Register-id', { groep: 'seo' }),
]
const TOOL: Veld[] = [
  t('naam', 'Naam', V),
  t('categorie', 'Categorie'),
  t('groep', 'Groep in de Engine'),
  t('dienst', 'Dienst (pad)'),
  t('kort', 'Kort: wat het is', { ...V, regels: 2 }),
  t('kop', 'Kop'),
  t('watHetIs', 'Wat het is', { ...V, regels: 5 }),
  l('voorWie', 'Voor wie'),
  STAPPEN,
  l('kennisbank', 'Kennisbank'),
  FAQ_LIJST,
  l('nodig', 'Nog nodig'),
  t('domein', 'Domein'),
]
const TEAMLID: Veld[] = [
  t('naam', 'Naam', V),
  t('functie', 'Functie'),
  t('intro', 'Intro', { regels: 3 }),
  t('email', 'E-mail'),
  t('telefoon', 'Telefoon (internationaal)'),
  t('telefoonLeesbaar', 'Telefoon (leesbaar)'),
  t('foto', 'Foto', { groep: 'beeld' }),
  t('fotoGroot', 'Grote foto', { groep: 'beeld' }),
  t('sinds', 'Sinds (jaar)'),
  t('studie', 'Studie'),
  l('badges', 'Badges'),
  o('rooster', 'Rooster', ['1', '2', '3', '4', '5']),
]
const EVENT: Veld[] = [
  t('titel', 'Titel'),
  t('soort', 'Soort event'),
  t('datum', 'Datum', { ...V, uitleg: 'JJJJ-MM-DD.' }),
  t('tot', 'Tot (datum)'),
  t('van', 'Van (tijd)'),
  t('totTijd', 'Tot (tijd)'),
  t('plek', 'Plek'),
  t('plaats', 'Plaats'),
  t('tekst', 'Tekst', { regels: 4 }),
]
const ACCREDITATIE: Veld[] = [
  t('naam', 'Naam', V),
  t('uitgever', 'Uitgever'),
  t('kort', 'Kort', { regels: 2 }),
  t('wat', 'Wat het is', { ...V, regels: 4 }),
  t('voorJou', 'Wat het voor jou betekent', { regels: 3 }),
  l('feiten', 'Feiten'),
  o('bron', 'Bron', ['naam', 'href']),
  o('logo', 'Logo', ['src', 'breedte', 'hoogte'], { groep: 'beeld' }),
  t('monogram', 'Monogram'),
  o('vragen', 'Vragen', ['vraag', 'antwoord']),
  l('nodig', 'Nog nodig'),
]
const PARTNER: Veld[] = [t('naam', 'Naam', V), t('wat', 'Wat ze doen', { regels: 2 }), t('href', 'Website')]
const KLANT: Veld[] = [
  t('naam', 'Naam', V),
  t('beschrijving', 'Beschrijving', { regels: 3 }),
  t('bestand', 'Logo (bestand)', { groep: 'beeld' }),
  t('breedte', 'Breedte logo', { groep: 'beeld' }),
  t('hoogte', 'Hoogte logo', { groep: 'beeld' }),
]
const NIEUWS: Veld[] = [
  t('titel', 'Titel'),
  t('datum', 'Datum', V),
  t('gewijzigd', 'Gewijzigd'),
  o('categorie', 'Categorie', ['naam', 'slug']),
  t('samenvatting', 'Samenvatting', { regels: 3 }),
  t('afbeelding', 'Afbeelding', { groep: 'beeld' }),
  t('html', 'Tekst (HTML)', { ...V, regels: 12 }),
  t('oudPad', 'Oud pad'),
]

/*
 * Een case: eerst de velden van de site, daarna die van het eerste model
 * (uitdaging, resultaat, inzicht, quote). Alleen de aanpak hebben ze allebei
 * en is verplicht; zo werkt een case uit het eerste model gewoon door.
 */
const CASE: Veld[] = [
  t('klant', 'Klant', { groep: 'bewijs' }),
  t('kop', 'Kop', { groep: 'bewijs' }),
  t('intro', 'Intro', { groep: 'bewijs', regels: 3 }),
  t('vraag', 'De vraag', { groep: 'bewijs', regels: 3 }),
  { sleutel: 'aanpak', label: 'Aanpak', groep: 'bewijs', verplicht: true, regels: 4 },
  t('sector', 'Sector', { groep: 'bewijs' }),
  t('richting', 'Richting', { groep: 'bewijs' }),
  t('doel', 'Doel', { groep: 'bewijs' }),
  o('cijfers', 'Cijfers', ['waarde', 'label'], { groep: 'bewijs', uitleg: 'Alleen echte, controleerbare cijfers. JSON, per item: waarde, label.' }),
  l('diensten', 'Diensten', { groep: 'bewijs' }),
  t('foto', 'Foto', { groep: 'beeld' }),
  t('uitgelicht', 'Uitgelicht', { groep: 'bewijs', uitleg: 'ja of nee.' }),
  { sleutel: 'uitdaging', label: 'Uitdaging', groep: 'bewijs', verbergen: true, regels: 4 },
  { sleutel: 'resultaat', label: 'Resultaat', uitleg: 'Alleen echte, controleerbare cijfers.', groep: 'bewijs', verbergen: true, regels: 4 },
  { sleutel: 'inzicht', label: 'Inzicht', groep: 'bewijs', verbergen: true, regels: 3 },
  { sleutel: 'quote', label: 'Quote van de klant', uitleg: 'Alleen letterlijk en met toestemming.', groep: 'bewijs', verbergen: true, regels: 2 },
]
const REVIEW: Veld[] = [
  { sleutel: 'tekst', label: 'Review', uitleg: 'Letterlijk, met toestemming.', groep: 'bewijs', verplicht: true, regels: 4 },
  { sleutel: 'naam', label: 'Naam en functie', groep: 'bewijs', verplicht: true },
  { sleutel: 'bron', label: 'Bron', uitleg: 'Bijvoorbeeld Google-reviews.', groep: 'bewijs', verbergen: true },
]
const FAQ: Veld[] = [
  { sleutel: 'vraag', label: 'Vraag', groep: 'inhoud', verplicht: true },
  { sleutel: 'antwoord', label: 'Antwoord', groep: 'inhoud', verplicht: true, regels: 4 },
]
const INSIGHT: Veld[] = [
  { sleutel: 'samenvatting', label: 'Samenvatting', groep: 'inhoud', verplicht: true, regels: 3 },
  { sleutel: 'tekst', label: 'Tekst', groep: 'inhoud', verplicht: true, regels: 8 },
  ...SEO,
]

export const VELDEN: Record<Paginasoort, Veld[]> = {
  algemeen: ALGEMEEN,
  variant: ALGEMEEN,
  hub: HUB,
  case: CASE,
  review: REVIEW,
  faq: FAQ,
  insight: INSIGHT,
  pagina: PAGINA,
  dienst: DIENST,
  microdienst: MICRODIENST,
  kennisbank: KENNISBANK,
  branche: BRANCHE,
  tool: TOOL,
  klant: KLANT,
  teamlid: TEAMLID,
  event: EVENT,
  accreditatie: ACCREDITATIE,
  partner: PARTNER,
  nieuws: NIEUWS,
}

export const SOORT_NAAM: Record<Paginasoort, string> = {
  algemeen: 'Algemene pagina',
  variant: 'Branchevariant',
  hub: 'Branchehub',
  case: 'Case',
  review: 'Review',
  faq: 'FAQ',
  insight: 'Insight',
  pagina: 'Pagina',
  dienst: 'Dienst',
  microdienst: 'Microdienst',
  kennisbank: 'Kennisbank',
  branche: 'Branche',
  tool: 'Tool',
  klant: 'Klant',
  teamlid: 'Teamlid',
  event: 'Event',
  accreditatie: 'Accreditatie',
  partner: 'Partner',
  nieuws: 'Nieuws',
}

/** De paginasoort volgt uit de context; die kies je niet los. */
export function soortVan(item: { contentKind: string; subjectId: string | null; industryId: string | null }): Paginasoort {
  if (item.contentKind !== 'page') return item.contentKind as Paginasoort
  if (item.subjectId && item.industryId) return 'variant'
  if (item.industryId) return 'hub'
  return 'algemeen'
}

export const veldenVan = (soort: Paginasoort) => VELDEN[soort]

/** Wat een veld mag in deze soort: overnemen alleen bij varianten. */
export function toegestaneModi(soort: Paginasoort, veld: Veld): ('override' | 'inherit' | 'hidden')[] {
  const uit: ('override' | 'inherit' | 'hidden')[] = ['override']
  if (soort === 'variant' && veld.overnemen) uit.push('inherit')
  if (veld.verbergen) uit.push('hidden')
  return uit
}

/** Standaard bij een nieuwe variant: overnemen waar dat mag, anders eigen tekst. */
export function standaardModus(soort: Paginasoort, veld: Veld): 'override' | 'inherit' {
  return soort === 'variant' && veld.overnemen && !veld.uniek ? 'inherit' : 'override'
}

export const WORKFLOW_NAAM = { draft: 'Concept', in_review: 'In review', approved: 'Goedgekeurd', archived: 'Gearchiveerd' } as const
export const PUBLICATIE_NAAM = { unpublished: 'Niet gepubliceerd', published: 'Gepubliceerd', withdrawn: 'Teruggetrokken' } as const
export const ONDERWERP_NAAM = { service: 'Dienst', package: 'Pakket', objective: 'Doelstelling', engine: 'Engine', general_page: 'Algemene pagina' } as const
export const GROEP_NAAM = {
  direction: 'Direction',
  core_driver: 'Core drivers',
  fuel: 'Fuel',
  booster: 'Booster',
  optimiser: 'Integrated optimisers',
  intelligence: 'Intelligence',
  infrastructure: 'Infrastructure',
} as const
export const ACTIVATIE_NAAM = { always: 'Altijd', optional: 'Optioneel', off: 'Uit', undecided: 'Nog te bepalen' } as const
