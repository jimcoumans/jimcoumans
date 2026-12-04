/* -------------------------------------------------------------------------
   Welk bedrijf in het CRM hoort bij een Moneybird-contact?

   De naam is het zwakste signaal: in Moneybird staat de naam op de factuur
   (Bergske Event, Movere), in het CRM de naam waaronder we het bedrijf
   kennen. Daarom koppelt het portaal alleen zelf op harde gegevens:

   - zeker:   hetzelfde klantnummer of hetzelfde KvK-nummer, bij precies één
              bedrijf, zonder tegenstrijdig KvK-nummer. Dit koppelt vanzelf.
   - voorstel: een zwakker signaal (e-mailadres van een contactpersoon,
              e-maildomein gelijk aan de website, postcode met een naam die
              erop lijkt, of alleen een naam die erop lijkt). Het team
              bevestigt of wijst af.
   - geen:    het team kiest zelf: koppelen, een nieuw bedrijf, of negeren.
   ------------------------------------------------------------------------- */

export type KoppelContact = {
  factuurnaam: string
  klantnummer: string | null
  kvk: string | null
  email: string | null
  postcode: string | null
}

export type KoppelBedrijf = {
  id: string
  naam: string
  klantnummer: string | null
  kvk: string | null
  website: string | null
  email: string | null
  factuurEmail: string | null
  postcode: string | null
  /** E-mailadressen van de contactpersonen. */
  contactEmails: string[]
}

export type Uitkomst =
  | { soort: 'zeker'; organizationId: string; reden: string }
  | { soort: 'voorstel'; organizationId: string; reden: string }
  | { soort: 'geen' }

/** Domeinen van gratis mailboxen zeggen niets over het bedrijf. */
const ALGEMEEN = new Set([
  'gmail.com', 'googlemail.com', 'hotmail.com', 'hotmail.nl', 'outlook.com', 'outlook.nl', 'live.com', 'live.nl',
  'msn.com', 'icloud.com', 'me.com', 'mac.com', 'yahoo.com', 'yahoo.nl', 'ziggo.nl', 'kpnmail.nl', 'kpnplanet.nl',
  'planet.nl', 'home.nl', 'xs4all.nl', 'hetnet.nl', 'telfort.nl', 'chello.nl', 'upcmail.nl', 'gmx.com', 'gmx.net',
  'proton.me', 'protonmail.com', 'skynet.be', 'telenet.be', 'web.de', 't-online.de',
])

export function kvkNummer(waarde: string | null | undefined): string | null {
  const cijfers = (waarde ?? '').replace(/\D/g, '')
  return cijfers.length === 8 ? cijfers : null
}

export function klantnummer(waarde: string | null | undefined): string | null {
  const n = (waarde ?? '').trim().replace(/^0+(?=\d)/, '')
  return n === '' ? null : n.toLowerCase()
}

export function postcode(waarde: string | null | undefined): string | null {
  const p = (waarde ?? '').replace(/\s+/g, '').toUpperCase()
  return p === '' ? null : p
}

export function domein(waarde: string | null | undefined): string | null {
  let d = (waarde ?? '').trim().toLowerCase()
  if (d === '') return null
  if (d.includes('@')) d = d.slice(d.lastIndexOf('@') + 1)
  d = d.replace(/^[a-z]+:\/\//, '').replace(/^www\./, '').split(/[/?#:]/)[0]!
  if (!d.includes('.') || ALGEMEEN.has(d)) return null
  return d
}

function emailadres(waarde: string | null | undefined): string | null {
  const e = (waarde ?? '').trim().toLowerCase()
  return e.includes('@') ? e : null
}

const RECHTSVORM = /(?<![a-z])(b\.?\s?v\.?|n\.?\s?v\.?|v\.?\s?o\.?\s?f\.?|c\.?\s?v\.?|holding|beheer|gmbh|ltd)(?![a-z])/g
const LIDWOORD = new Set(['de', 'het', 'een', 'van', 'en', 'the', 'and', 'der', 'den', 'te', 'op', 'in'])

/** De woorden van een naam die iets zeggen: zonder rechtsvorm, lidwoorden en leestekens. */
export function naamWoorden(naam: string): string[] {
  return naam
    .toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/&/g, ' en ')
    .replace(RECHTSVORM, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter((w) => w.length >= 2 && !LIDWOORD.has(w))
}

/** Woorden die zeggen wat voor zaak het is, niet welke. */
const SOORT_ZAAK = new Set([
  'hotel', 'restaurant', 'brasserie', 'cafe', 'bistro', 'bakkerij', 'slagerij', 'makelaardij', 'makelaars', 'garage',
  'autobedrijf', 'kapsalon', 'fysiotherapie', 'tandarts', 'tandartspraktijk', 'praktijk', 'kantoor', 'groep', 'group',
  'events', 'event', 'media', 'marketing', 'services', 'service', 'advies', 'installatie', 'installatietechniek',
  'bouw', 'bouwbedrijf', 'transport', 'stichting', 'vereniging', 'gemeente', 'camping', 'vakantiepark', 'winkel',
])

/** Lijken twee namen op elkaar? Gelijk na opschonen, of de woorden van de kortste zitten allemaal in de langste. */
export function namenLijken(a: string, b: string): boolean {
  const wa = naamWoorden(a)
  const wb = naamWoorden(b)
  if (wa.length === 0 || wb.length === 0) return false
  if (wa.join(' ') === wb.join(' ')) return true
  const [kort, lang] = wa.length <= wb.length ? [wa, new Set(wb)] : [wb, new Set(wa)]
  // Eén los woord als "hotel" is te weinig: dan moet het een eigen woord zijn, geen soort zaak.
  if (kort.length === 1 && (kort[0]!.length < 5 || SOORT_ZAAK.has(kort[0]!))) return false
  return kort.every((w) => lang.has(w))
}

export function zoekBedrijf(contact: KoppelContact, bedrijven: KoppelBedrijf[], afgewezen: ReadonlySet<string> = new Set()): Uitkomst {
  const kandidaten = bedrijven.filter((b) => !afgewezen.has(b.id))
  const kvk = kvkNummer(contact.kvk)
  const nummer = klantnummer(contact.klantnummer)

  // 1. Hetzelfde klantnummer.
  if (nummer) {
    const opNummer = kandidaten.filter((b) => klantnummer(b.klantnummer) === nummer)
    if (opNummer.length === 1) {
      const b = opNummer[0]!
      const bKvk = kvkNummer(b.kvk)
      if (kvk && bKvk && kvk !== bKvk) {
        return { soort: 'voorstel', organizationId: b.id, reden: 'Klantnummer gelijk, maar het KvK-nummer verschilt' }
      }
      return { soort: 'zeker', organizationId: b.id, reden: 'Klantnummer gelijk' }
    }
  }

  // 2. Hetzelfde KvK-nummer.
  if (kvk) {
    const opKvk = kandidaten.filter((b) => kvkNummer(b.kvk) === kvk)
    if (opKvk.length === 1) return { soort: 'zeker', organizationId: opKvk[0]!.id, reden: 'KvK-nummer gelijk' }
    if (opKvk.length > 1) {
      // Meer vestigingen onder één KvK-nummer: dan de naam laten beslissen, en alleen als voorstel.
      const opNaam = opKvk.find((b) => namenLijken(b.naam, contact.factuurnaam)) ?? opKvk[0]!
      return { soort: 'voorstel', organizationId: opNaam.id, reden: `KvK-nummer gelijk aan ${opKvk.length} bedrijven` }
    }
  }

  const uniek = (lijst: KoppelBedrijf[]) => (new Set(lijst.map((b) => b.id)).size === 1 ? lijst[0]! : null)

  // 3. Het e-mailadres staat bij een contactpersoon van het bedrijf.
  const mail = emailadres(contact.email)
  if (mail) {
    const b = uniek(kandidaten.filter((k) => k.contactEmails.some((e) => emailadres(e) === mail)))
    if (b) return { soort: 'voorstel', organizationId: b.id, reden: 'E-mailadres van een contactpersoon' }
  }

  // 4. Het e-maildomein is het domein van het bedrijf.
  const d = domein(contact.email)
  if (d) {
    const b = uniek(kandidaten.filter((k) => [k.website, k.email, k.factuurEmail].some((w) => domein(w) === d)))
    if (b) return { soort: 'voorstel', organizationId: b.id, reden: `Zelfde domein (${d})` }
  }

  // 5. Dezelfde postcode en een naam die erop lijkt.
  const pc = postcode(contact.postcode)
  if (pc) {
    const b = uniek(kandidaten.filter((k) => postcode(k.postcode) === pc && namenLijken(k.naam, contact.factuurnaam)))
    if (b) return { soort: 'voorstel', organizationId: b.id, reden: 'Zelfde postcode, naam lijkt erop' }
  }

  // 6. Alleen de naam.
  const b = uniek(kandidaten.filter((k) => namenLijken(k.naam, contact.factuurnaam)))
  if (b) return { soort: 'voorstel', organizationId: b.id, reden: 'Naam lijkt erop' }

  return { soort: 'geen' }
}

/** De naam van een Moneybird-contact: de bedrijfsnaam, anders de persoon. */
export function contactNaam(c: { company_name?: string | null; firstname?: string | null; lastname?: string | null }): string {
  return c.company_name?.trim() || [c.firstname?.trim(), c.lastname?.trim()].filter(Boolean).join(' ') || 'Zonder naam'
}
