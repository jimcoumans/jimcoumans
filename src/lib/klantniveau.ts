/* -------------------------------------------------------------------------
   Klantniveau en korting: de regels, zonder database.

   Naar het voorbeeld van print.com. Hoe meer een klant in een jaar bij ons
   besteedt, hoe hoger het niveau in het jaar erna. Besluiten van Jim Coumans,
   december 2026:

     Black Label   instap                         0%
     Brons         vanaf € 10.000 per jaar        2%
     Zilver        vanaf € 25.000 per jaar        5%
     Goud          vanaf € 75.000 per jaar        8%
     Blue          vanaf € 1 miljoen in totaal   14%  (blijft voor altijd)

   - Wat telt: alles wat aan James Robinson gefactureerd is, behalve
     doorbelast advertentiebudget (grootboek Adspend in Moneybird).
   - De korting geldt alleen op eigen werk (diensten met "krijgt niveaukorting").
   - Automatische incasso: 1% extra, bovenop elk niveau.
   - Een handmatige prijsafspraak gaat boven alles: vaste korting of vast
     uurtarief, en dan niets erbovenop, ook geen incassokorting.
   ------------------------------------------------------------------------- */

export type Niveau = 'black_label' | 'brons' | 'zilver' | 'goud' | 'blue'

export type NiveauInstelling = {
  niveau: Niveau
  naam: string
  /** Vanaf deze jaaromzet in centen (Blue: vanaf deze totale omzet). */
  vanafCents: number
  /** Korting op eigen werk, in honderdsten van een procent (200 = 2%). */
  kortingHonderdsten: number
  /** Wat de klant op dit niveau extra krijgt. */
  voordelen?: string[]
}

/** De volgorde van laag naar hoog. Vast: de namen en bedragen zijn in te stellen, de rangorde niet. */
export const VOLGORDE: readonly Niveau[] = ['black_label', 'brons', 'zilver', 'goud', 'blue']

/**
 * De standaard. In productie komen de niveaus uit de tabel
 * klant_niveau_instellingen (Beheer → Klantniveaus); dit is wat de migratie
 * daar neerzet en waar de regels op terugvallen.
 */
export const NIVEAUS: readonly NiveauInstelling[] = [
  { niveau: 'black_label', naam: 'Black Label', vanafCents: 0, kortingHonderdsten: 0 },
  { niveau: 'brons', naam: 'Brons', vanafCents: 1_000_000, kortingHonderdsten: 200 },
  { niveau: 'zilver', naam: 'Zilver', vanafCents: 2_500_000, kortingHonderdsten: 500 },
  { niveau: 'goud', naam: 'Goud', vanafCents: 7_500_000, kortingHonderdsten: 800 },
  { niveau: 'blue', naam: 'Blue', vanafCents: 100_000_000, kortingHonderdsten: 1400 },
]

export const INCASSO_HONDERDSTEN = 100

export function niveauInfo(niveau: Niveau, niveaus: readonly NiveauInstelling[] = NIVEAUS): NiveauInstelling {
  return niveaus.find((n) => n.niveau === niveau) ?? NIVEAUS.find((n) => n.niveau === niveau)!
}

/** In de vaste volgorde, ook als de database ze anders teruggeeft. */
export function opVolgorde(niveaus: readonly NiveauInstelling[]): NiveauInstelling[] {
  return VOLGORDE.map((n) => niveauInfo(n, niveaus))
}

/**
 * Het niveau voor een jaar, uit de omzet van het jaar ervoor en de totale
 * omzet tot en met dat jaar. Blue gaat op het totaal; de rest op het jaar.
 */
export function niveauVoor(
  jaarOmzetCents: number,
  totaalOmzetCents: number,
  niveaus: readonly NiveauInstelling[] = NIVEAUS,
): Niveau {
  if (totaalOmzetCents >= niveauInfo('blue', niveaus).vanafCents) return 'blue'
  let uit: Niveau = 'black_label'
  for (const n of opVolgorde(niveaus)) {
    if (n.niveau === 'blue') continue
    if (jaarOmzetCents >= n.vanafCents) uit = n.niveau
  }
  return uit
}

/** Hoeveel er nog nodig is voor het volgende niveau, voor de voortgangsbalk. */
export function volgendNiveau(
  jaarOmzetCents: number,
  totaalOmzetCents: number,
  niveaus: readonly NiveauInstelling[] = NIVEAUS,
): { niveau: Niveau; nogCents: number } | null {
  const nu = niveauVoor(jaarOmzetCents, totaalOmzetCents, niveaus)
  if (nu === 'blue') return null
  if (nu === 'goud') return { niveau: 'blue', nogCents: niveauInfo('blue', niveaus).vanafCents - totaalOmzetCents }
  const volgend = niveauInfo(VOLGORDE[VOLGORDE.indexOf(nu) + 1]!, niveaus)
  return { niveau: volgend.niveau, nogCents: volgend.vanafCents - jaarOmzetCents }
}

/**
 * De voortgangsbalk, zoals bij print.com: waar de klant dit jaar staat op
 * de lijn van Black Label tot Goud. Blue staat er niet op: dat gaat over
 * alle jaren samen, niet over één jaar.
 */
export function voortgang(
  omzetDitJaarCents: number,
  niveaus: readonly NiveauInstelling[] = NIVEAUS,
): {
  /** Hoe ver de balk gevuld is, 0 tot 100. */
  procent: number
  /** De niveaus op de balk, met hun plek in procenten. */
  stappen: { niveau: Niveau; naam: string; vanafCents: number; plek: number; gehaald: boolean }[]
  /** Het niveau dat de klant volgend jaar krijgt als het zo blijft. */
  opKoersVoor: Niveau
} {
  const opBalk = opVolgorde(niveaus).filter((n) => n.niveau !== 'blue')
  const top = Math.max(1, opBalk[opBalk.length - 1]!.vanafCents)
  // De stappen gelijk verdeeld, zoals print.com: anders zitten Brons en Zilver op een kluitje links.
  const stappen = opBalk.map((n, i) => ({
    niveau: n.niveau,
    naam: n.naam,
    vanafCents: n.vanafCents,
    plek: (i / (opBalk.length - 1)) * 100,
    gehaald: omzetDitJaarCents >= n.vanafCents,
  }))
  let procent = 100
  for (let i = 0; i < stappen.length - 1; i++) {
    const a = stappen[i]!
    const b = stappen[i + 1]!
    if (omzetDitJaarCents < b.vanafCents) {
      const deel = Math.max(0, omzetDitJaarCents - a.vanafCents) / Math.max(1, b.vanafCents - a.vanafCents)
      procent = a.plek + deel * (b.plek - a.plek)
      break
    }
  }
  if (omzetDitJaarCents >= top) procent = 100
  const opKoersVoor = [...stappen].reverse().find((s) => s.gehaald)?.niveau ?? 'black_label'
  return { procent: Math.round(procent * 10) / 10, stappen, opKoersVoor }
}

export type Afspraak =
  | { soort: 'vaste_korting'; kortingHonderdsten: number; reden: string; geldigTot: string | null }
  | { soort: 'vast_uurtarief'; uurtariefCents: number; reden: string; geldigTot: string | null }

/** Of een afspraak op een dag (YYYY-MM-DD) nog geldt. */
export function afspraakGeldig(afspraak: Afspraak | null, dag: string): afspraak is Afspraak {
  return !!afspraak && (afspraak.geldigTot === null || afspraak.geldigTot >= dag)
}

export type Korting = {
  /** Waar de korting vandaan komt. */
  bron: 'niveau' | 'afspraak'
  niveau: Niveau
  /** Korting op eigen werk in honderdsten van een procent. */
  kortingHonderdsten: number
  /** Bij een afspraak met vast uurtarief. */
  uurtariefCents: number | null
  /** Eén zin die uitlegt waar het getal vandaan komt. */
  uitleg: string
}

const procent = (h: number) => `${(h / 100).toLocaleString('nl-NL', { maximumFractionDigits: 2 })}%`

/** De korting die een klant krijgt op een dag. */
export function kortingVoor(klant: {
  niveau: Niveau
  incasso: boolean
  afspraak: Afspraak | null
  dag: string
  niveaus?: readonly NiveauInstelling[]
}): Korting {
  const { niveau, incasso, afspraak, dag, niveaus = NIVEAUS } = klant
  if (afspraakGeldig(afspraak, dag)) {
    const tot = afspraak.geldigTot ? ` tot en met ${afspraak.geldigTot}` : ''
    if (afspraak.soort === 'vaste_korting') {
      return {
        bron: 'afspraak',
        niveau,
        kortingHonderdsten: afspraak.kortingHonderdsten,
        uurtariefCents: null,
        uitleg: `Prijsafspraak: ${procent(afspraak.kortingHonderdsten)} op eigen werk${tot}. Gaat boven het klantniveau.`,
      }
    }
    return {
      bron: 'afspraak',
      niveau,
      kortingHonderdsten: 0,
      uurtariefCents: afspraak.uurtariefCents,
      uitleg: `Prijsafspraak: vast uurtarief${tot}. Gaat boven het klantniveau.`,
    }
  }
  const info = niveauInfo(niveau, niveaus)
  const totaal = info.kortingHonderdsten + (incasso ? INCASSO_HONDERDSTEN : 0)
  return {
    bron: 'niveau',
    niveau,
    kortingHonderdsten: totaal,
    uurtariefCents: null,
    uitleg: incasso
      ? `${info.naam}: ${procent(info.kortingHonderdsten)}, plus 1% voor automatische incasso.`
      : `${info.naam}: ${procent(info.kortingHonderdsten)} op eigen werk.`,
  }
}

/**
 * De prijs per eenheid voor een klant, in centen. Korting alleen op eigen
 * werk; een vast uurtarief alleen op diensten per uur. Afgerond op hele
 * centen, zoals Moneybird rekent.
 */
export function prijsVoorKlant(
  dienst: { unitPriceCents: number; unit: string; statusDiscount: boolean },
  korting: Korting,
): number {
  if (!dienst.statusDiscount) return dienst.unitPriceCents
  if (korting.uurtariefCents !== null) {
    return dienst.unit === 'hour' ? korting.uurtariefCents : dienst.unitPriceCents
  }
  return Math.round((dienst.unitPriceCents * (10_000 - korting.kortingHonderdsten)) / 10_000)
}

/** De kleur van de pas bij een niveau. Wit is voor partners (White) en hoort bij geen klantniveau. */
export function pasKleur(niveau: Niveau): 'blue' | 'zwart' | 'brons' | 'zilver' | 'goud' {
  return niveau === 'black_label' ? 'zwart' : niveau
}
