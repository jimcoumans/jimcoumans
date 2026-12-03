/* -------------------------------------------------------------------------
   James Robinson Intelligence: de regels, los van de database.

   Een aanmelding via de website wordt meteen een Intelligence-klant: het
   bedrijf, de concurrenten, een meetset voor AI-vindbaarheid en toegang tot
   het portaal. Wat hier staat is rekenwerk en tekst zonder netwerk of
   database, zodat het zonder iets te draaien te testen is: concurrenten uit
   vrije tekst halen, een naam uit een domein maken, wie wel en geen
   portaaltoegang krijgt, en de teksten van de mails en de bronnen.
   ------------------------------------------------------------------------- */

export const INTELLIGENCE_STATUSSEN = ['aangevraagd', 'actief', 'gestopt'] as const
export type IntelligenceStatus = (typeof INTELLIGENCE_STATUSSEN)[number]

export const INTELLIGENCE_STATUS_NAAM: Record<IntelligenceStatus, string> = {
  aangevraagd: 'Aangevraagd',
  actief: 'Actief',
  gestopt: 'Gestopt',
}

export function isIntelligenceStatus(s: unknown): s is IntelligenceStatus {
  return typeof s === 'string' && (INTELLIGENCE_STATUSSEN as readonly string[]).includes(s)
}

/** Hoe lang de inloglink in de uitnodiging werkt: drie dagen. Een gewone inloglink werkt een kwartier. */
export const UITNODIGING_GELDIG_MINUTEN = 3 * 24 * 60

/** Hooguit één uitnodiging per mailadres binnen deze tijd. */
export const UITNODIGING_INTERVAL_MS = 24 * 60 * 60 * 1000

/** Meer concurrenten dan dit nemen we niet over; zo veel vergelijkt niemand. */
export const MAX_CONCURRENTEN = 30
const MAX_NAAM = 120

/* ------------------------------ Concurrenten ------------------------------ */

/**
 * Haalt concurrenten uit wat iemand op de site invulde: één per regel, of
 * met komma's of puntkomma's ertussen. Opsommingstekens en nummers vooraan
 * gaan eraf, dubbele namen (zonder op hoofdletters te letten) tellen één
 * keer, en een lijst van tekst (meerkeuze) mag ook.
 */
export function splitsConcurrenten(waarde: unknown): string[] {
  const delen: string[] = []
  if (typeof waarde === 'string') delen.push(...waarde.split(/[\r\n,;]+/))
  else if (Array.isArray(waarde)) for (const x of waarde) if (typeof x === 'string') delen.push(...x.split(/[\r\n,;]+/))

  const gezien = new Set<string>()
  const uit: string[] = []
  for (const deel of delen) {
    const naam = deel
      .replace(/^\s*(?:[-–•*·>]+|\d{1,2}[.)])\s*/, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, MAX_NAAM)
      .trim()
    if (!naam || !/[\p{L}\p{N}]/u.test(naam)) continue
    const sleutel = naam.toLowerCase()
    if (gezien.has(sleutel)) continue
    gezien.add(sleutel)
    uit.push(naam)
    if (uit.length >= MAX_CONCURRENTEN) break
  }
  return uit
}

/* ------------------------------ Het bedrijf ------------------------------ */

/** Tweede niveaus waar het eigenlijke domein nog voor staat, zoals in voorbeeld.co.uk. */
const TWEEDE_NIVEAU = new Set(['co', 'com', 'org', 'net', 'ac', 'gov', 'edu'])

/** Een leesbare naam uit een domein: bakkerij-jansen.nl wordt Bakkerij Jansen. */
export function naamUitDomein(domein: string | null | undefined): string | null {
  if (!domein) return null
  const labels = domein.toLowerCase().replace(/^www\./, '').split('.').filter(Boolean)
  if (labels.length < 2) return null
  let i = labels.length - 2
  if (labels.length >= 3 && TWEEDE_NIVEAU.has(labels[i]!)) i--
  const kern = labels[i]!.replace(/[-_]+/g, ' ').trim()
  if (!kern) return null
  return kern.replace(/(^|\s)(\p{L})/gu, (_, spatie: string, letter: string) => spatie + letter.toUpperCase())
}

/** Een website zoals we hem bij het bedrijf zetten: met https:// ervoor als dat ontbrak. Geen domein: null. */
export function websiteUrl(website: string | null | undefined): string | null {
  if (!website) return null
  const t = website.trim()
  if (!t || /\s/.test(t)) return null
  const met = /^https?:\/\//i.test(t) ? t : `https://${t}`
  try {
    const url = new URL(met)
    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(url.hostname)) return null
    return met.slice(0, 300)
  } catch {
    return null
  }
}

/** Zoveel andere namen nemen we hooguit mee: genoeg voor afkortingen en oude namen, te weinig om de meting te vervuilen. */
export const MAX_NAAMVARIANTEN = 10

/**
 * Hoe het bedrijf in een AI-antwoord kan heten: de naam, het domein en de
 * andere namen die de klant opgaf ("Noemen klanten je soms anders?"),
 * gescheiden door regels, komma's of puntkomma's. Zonder dubbelingen.
 */
export function merknamenVoor(naam: string | null | undefined, domein: string | null | undefined, varianten?: unknown): string[] {
  const extra = typeof varianten === 'string' ? varianten.split(/[\n,;]+/).slice(0, MAX_NAAMVARIANTEN) : []
  const uit: string[] = []
  for (const x of [naam, domein, ...extra]) {
    const t = x?.trim().replace(/\s+/g, ' ').slice(0, 100)
    if (t && t.length >= 2 && !t.includes('@') && !uit.some((u) => u.toLowerCase() === t.toLowerCase())) uit.push(t)
  }
  return uit
}

/* ------------------------------ Portaaltoegang ------------------------------ */

/**
 * Of een afgeronde aanvraag vanzelf een uitnodiging stuurt. Standaard wel;
 * INTELLIGENCE_AUTO_UITNODIGEN=uit (of 0, false, nee, off) zet het uit. Dan
 * verstuurt het team de uitnodiging met de knop bij de aanvraag.
 */
export function autoUitnodigen(waarde: string | undefined = process.env.INTELLIGENCE_AUTO_UITNODIGEN): boolean {
  const t = (waarde ?? '').trim().toLowerCase()
  return !['0', 'false', 'nee', 'uit', 'off', 'no'].includes(t)
}

export type BestaandeGebruiker = { role: string; organizationId: string | null; disabledAt: Date | null }

export type GebruikerBesluit =
  | { actie: 'nieuw' }
  | { actie: 'hergebruik' }
  | { actie: 'koppel' }
  | { actie: 'niet'; waarschuwing: string }

/**
 * Wat we doen met het mailadres van de aanvraag:
 * - nog geen account: een klantaccount bij dit bedrijf;
 * - al een klant van dit bedrijf: dat account;
 * - een klantaccount zonder bedrijf: aan dit bedrijf hangen;
 * - een collega, een klant van een ander bedrijf of een geblokkeerd account:
 *   niets aanpassen en geen uitnodiging, alleen het team waarschuwen.
 */
export function besluitGebruiker(bestaand: BestaandeGebruiker | null, organizationId: string): GebruikerBesluit {
  if (!bestaand) return { actie: 'nieuw' }
  if (bestaand.role === 'staff' || bestaand.role === 'admin') {
    return { actie: 'niet', waarschuwing: 'Dit mailadres hoort bij een collega. Het account is niet aangepast en er is geen uitnodiging verstuurd.' }
  }
  if (bestaand.disabledAt) {
    return { actie: 'niet', waarschuwing: 'Dit mailadres heeft een geblokkeerd account. Het is niet aangepast en er is geen uitnodiging verstuurd.' }
  }
  if (bestaand.organizationId && bestaand.organizationId !== organizationId) {
    return { actie: 'niet', waarschuwing: 'Dit mailadres heeft al toegang tot het portaal van een ander bedrijf. Het account is niet verplaatst en er is geen uitnodiging verstuurd.' }
  }
  return bestaand.organizationId ? { actie: 'hergebruik' } : { actie: 'koppel' }
}

/** De eerste naam van iemand, voor de aanhef. Geen naam: null. */
export function voornaamVan(naam: string | null | undefined): string | null {
  const eerste = naam?.trim().split(/\s+/)[0]
  return eerste && /\p{L}/u.test(eerste) && !eerste.includes('@') ? eerste.slice(0, 40) : null
}

export type UitnodigingInhoud = { voornaam: string | null; loginUrl: string; loginPagina: string; geldigDagen: number }

/** De uitnodiging aan de contactpersoon, als platte tekst. De HTML-versie staat in mail.ts. */
export function uitnodigingTekst(u: UitnodigingInhoud): { onderwerp: string; aanhef: string; alineas: string[]; geldig: string; tekst: string } {
  const aanhef = u.voornaam ? `Hoi ${u.voornaam},` : 'Hoi,'
  const alineas = [
    'Je aanmelding voor James Robinson Intelligence is binnen. Dank je wel.',
    'Hieronder vind je je toegang tot ons portaal. Daar zie je je rapportage zodra de eerste meting klaar is, en welke bronnen we nog kunnen koppelen, zoals Google Analytics en Search Console.',
    'Binnen één werkdag nemen we contact met je op.',
  ]
  const geldig = `De link werkt ${u.geldigDagen} dagen en één keer. Verlopen? Vraag op ${u.loginPagina} een nieuwe link aan met dit mailadres.`
  const tekst = [aanhef, '', alineas[0]!, '', alineas[1]!, '', 'Naar het portaal:', u.loginUrl, '', geldig, '', alineas[2]!].join('\n')
  return { onderwerp: 'Je toegang tot het portaal van James Robinson', aanhef, alineas, geldig, tekst }
}

/* ------------------------------ Voor het team ------------------------------ */

export type UitnodigingStatus =
  | { status: 'verstuurd' }
  | { status: 'uit' }
  | { status: 'al_verstuurd'; op: Date }
  | { status: 'geen_account' }
  | { status: 'mislukt'; reden: string }

export type KoppelUitslag = {
  organisatie: { id: string; naam: string; slug: string; nieuw: boolean }
  concurrenten: { nieuw: string[]; totaal: number }
  meetsetId: string
  gebruiker: 'nieuw' | 'bestaand' | 'gekoppeld' | 'niet'
  waarschuwingen: string[]
}

/** Wat een uitnodiging deed, in één zin voor het team. */
export function uitnodigingZin(u: UitnodigingStatus): string {
  switch (u.status) {
    case 'verstuurd':
      return 'Uitnodiging met inloglink verstuurd.'
    case 'uit':
      return 'Automatisch uitnodigen staat uit. Verstuur de toegang met de knop bij de aanvraag.'
    case 'al_verstuurd':
      return `Er ging in de afgelopen 24 uur al een uitnodiging naar dit adres (${u.op.toLocaleString('nl-NL', { timeZone: 'Europe/Amsterdam', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}).`
    case 'geen_account':
      return 'Geen uitnodiging: dit adres heeft geen klantaccount bij dit bedrijf.'
    case 'mislukt':
      return `Uitnodiging niet verstuurd: ${u.reden}`
  }
}

/** De regels die bij een Intelligence-aanvraag in de mail aan het team komen. */
export function teamRegels(k: KoppelUitslag | null, uitnodiging: UitnodigingStatus | null, appUrl: string | null, fout: string | null = null): string[] {
  if (!k) {
    return [
      'Intelligence',
      `Koppelen is niet gelukt${fout ? `: ${fout}` : '.'} Gebruik de knop Stuur portaaltoegang bij de aanvraag om het opnieuw te proberen.`,
    ]
  }
  return [
    'Intelligence',
    `Bedrijf: ${k.organisatie.naam} (${k.organisatie.nieuw ? 'nieuw aangemaakt' : 'bestond al'})${appUrl ? ` ${appUrl}/beheer/klanten/${k.organisatie.slug}` : ''}`,
    `Concurrenten: ${k.concurrenten.totaal}${k.concurrenten.nieuw.length ? ` (nieuw: ${k.concurrenten.nieuw.join(', ')})` : ''}`,
    `AI-vindbaarheid: meetset klaar${appUrl ? ` ${appUrl}/beheer/ai-vindbaarheid/${k.meetsetId}` : ''}`,
    `Portaal: ${{ nieuw: 'klantaccount aangemaakt', bestaand: 'had al een klantaccount', gekoppeld: 'bestaand account aan het bedrijf gekoppeld', niet: 'geen klantaccount' }[k.gebruiker]}`,
    ...(uitnodiging ? [uitnodigingZin(uitnodiging)] : []),
    ...k.waarschuwingen.map((w) => `Let op: ${w}`),
  ]
}

/* ------------------------------ Bronnen ------------------------------ */

/** De bronnen die een klant ziet. Ahrefs niet: dat is ons eigen gereedschap. */
export const KLANT_BRONNEN = ['ga4', 'search_console', 'google_business', 'google_ads', 'meta_ads', 'linkedin_ads', 'tiktok_ads'] as const
export type KlantBron = (typeof KLANT_BRONNEN)[number]

/** Waarmee een klant ons toegang geeft. Staat het adres niet in Netlify, dan zie je [in te vullen]. */
export type ToegangGegevens = { email: string; metaBusinessId: string }

export const IN_TE_VULLEN = '[in te vullen]'

export function toegangGegevens(env: Record<string, string | undefined> = process.env): ToegangGegevens {
  return {
    email: env.INTELLIGENCE_TOEGANG_EMAIL?.trim() || IN_TE_VULLEN,
    metaBusinessId: env.INTELLIGENCE_META_BUSINESS_ID?.trim() || IN_TE_VULLEN,
  }
}

export type BronUitleg = { bron: KlantBron; naam: string; levert: string; hoe: string }

/** Per bron in klantentaal: wat hij oplevert en hoe je ons toegang geeft. */
export function bronUitleg(t: ToegangGegevens): BronUitleg[] {
  return [
    {
      bron: 'ga4',
      naam: 'Google Analytics 4',
      levert: 'Hoeveel mensen je website bezoeken, waar ze vandaan komen en wat ze doen, zoals een aanvraag of boeking.',
      hoe: `Ga in Google Analytics naar Beheer, Toegangsbeheer voor property. Klik op het plusteken en voeg ${t.email} toe met de rol Lezer.`,
    },
    {
      bron: 'search_console',
      naam: 'Google Search Console',
      levert: 'Op welke zoekwoorden je in Google gevonden wordt, en hoe vaak mensen dan doorklikken.',
      hoe: `Ga in Search Console naar Instellingen, Gebruikers en rechten. Klik op Gebruiker toevoegen en voeg ${t.email} toe met beperkte rechten.`,
    },
    {
      bron: 'google_business',
      naam: 'Google Bedrijfsprofiel',
      levert: 'Hoe vaak je verschijnt in Google Maps en Zoeken, en hoeveel mensen bellen of een route plannen.',
      hoe: `Open je Bedrijfsprofiel in Google en kies Bedrijfsprofielinstellingen, Personen en toegang. Nodig ${t.email} uit als beheerder.`,
    },
    {
      bron: 'google_ads',
      naam: 'Google Ads',
      levert: 'Wat je advertenties in Google kosten en wat ze opleveren.',
      hoe: 'We sturen je een koppelverzoek vanuit ons beheeraccount. Dat accepteer je in Google Ads onder Beheer, Toegang en beveiliging, tabblad Beheerders.',
    },
    {
      bron: 'meta_ads',
      naam: 'Meta (Facebook en Instagram)',
      levert: 'Wat je advertenties op Facebook en Instagram kosten en wat ze opleveren.',
      hoe: `Ga in Meta Bedrijfsbeheer naar Instellingen, Advertentieaccounts. Kies Partners toewijzen, vul ons bedrijfs-ID ${t.metaBusinessId} in en geef toegang om prestaties te bekijken.`,
    },
    {
      bron: 'linkedin_ads',
      naam: 'LinkedIn',
      levert: 'Wat je advertenties op LinkedIn kosten en wat ze opleveren.',
      hoe: 'In Campaign Manager geef je ons de rol Viewer op je advertentieaccount. Vraag hulp bij koppelen, dan sturen we je de naam van ons account.',
    },
    {
      bron: 'tiktok_ads',
      naam: 'TikTok',
      levert: 'Wat je advertenties op TikTok kosten en wat ze opleveren.',
      hoe: 'Koppelen gaat via een verzoek vanuit ons TikTok-account. Vraag hulp bij koppelen, dan sturen we het verzoek.',
    },
  ]
}

/** De mail aan het team als een klant om hulp vraagt bij het koppelen. */
export function hulpMail(h: { bedrijf: string; email: string; bron: string | null; appUrl: string | null; slug: string }): { onderwerp: string; tekst: string } {
  return {
    onderwerp: `Hulp bij koppelen: ${h.bedrijf}`,
    tekst: [
      `${h.email} van ${h.bedrijf} vraagt hulp bij het koppelen van ${h.bron ?? 'een bron'}.`,
      '',
      'Neem contact op en help met de toegang. Zet de koppeling daarna in het portaal bij Performance.',
      ...(h.appUrl ? ['', `In het portaal: ${h.appUrl}/beheer/klanten/${h.slug}?tab=performance`] : []),
    ].join('\n'),
  }
}
