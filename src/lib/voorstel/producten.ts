/* -------------------------------------------------------------------------
   De producten van de voorstelgenerator in de dienstencatalogus.

   De generator had zijn prijzen in zijn eigen code staan (const CAT in
   generator.html). Nu staan ze in de tabel services, onder Beheer → Diensten,
   en haalt de generator ze daar op. Wie een prijs wijzigt, doet dat dus op
   één plek en ziet hem meteen in elk nieuw voorstel.

   De teksten (wat er bij een onderdeel hoort) blijven in generator.html. Die
   lijst hieronder is alleen het startpunt voor de migratie: welke codes er
   zijn, met de prijs van toen. De test in __tests__/voorstel-producten.test.ts
   bewaakt dat deze lijst, de migratie en de generator gelijk lopen.
   ------------------------------------------------------------------------- */

export type GeneratorProduct = {
  code: string
  naam: string
  groep: 'Set-up' | 'Maandpakket' | 'Losse opdrachten'
  eenheid: 'project' | 'month' | 'piece'
  /** De prijs zoals die in generator.html stond, in euro's. */
  prijs: number
}

export const GENERATOR_PRODUCTEN: GeneratorProduct[] = [
  { code: 'SU-BASIS', naam: 'Basis set-up', groep: 'Set-up', eenheid: 'project', prijs: 1500 },
  { code: 'SU-COOKIE', naam: 'Cookietoestemming', groep: 'Set-up', eenheid: 'project', prijs: 100 },
  { code: 'SU-LP', naam: 'Landingspagina bouwen', groep: 'Set-up', eenheid: 'project', prijs: 500 },
  { code: 'SU-SPEED', naam: 'Snelheid herstellen', groep: 'Set-up', eenheid: 'project', prijs: 750 },
  { code: 'SU-REDIR', naam: 'Redirects rechtzetten', groep: 'Set-up', eenheid: 'project', prijs: 500 },
  { code: 'SU-MAILAUTH', naam: 'E-mailauthenticatie', groep: 'Set-up', eenheid: 'project', prijs: 250 },
  { code: 'SU-META', naam: 'Set-up Meta Ads', groep: 'Set-up', eenheid: 'project', prijs: 600 },
  { code: 'SU-TIKTOK', naam: 'Set-up TikTok Ads', groep: 'Set-up', eenheid: 'project', prijs: 500 },
  { code: 'SU-LINKEDIN', naam: 'Set-up LinkedIn Ads', groep: 'Set-up', eenheid: 'project', prijs: 500 },
  { code: 'SU-GOOGLE', naam: 'Set-up Google Ads', groep: 'Set-up', eenheid: 'project', prijs: 1000 },
  { code: 'SU-EMAIL', naam: 'Set-up e-mailmarketing', groep: 'Set-up', eenheid: 'project', prijs: 500 },
  { code: 'SU-CONT-PARTNER', naam: 'Contentplan en briefing voor een contentpartner', groep: 'Set-up', eenheid: 'project', prijs: 300 },
  { code: 'SU-CALENDLY', naam: 'Calendly koppelen', groep: 'Set-up', eenheid: 'project', prijs: 250 },
  { code: 'MP-BASIS', naam: 'Marketing Fundamentals', groep: 'Maandpakket', eenheid: 'month', prijs: 250 },
  { code: 'MP-KANAAL', naam: 'Kanaalbeheer', groep: 'Maandpakket', eenheid: 'month', prijs: 500 },
  { code: 'MP-CAMPAGNE', naam: 'Extra campagne', groep: 'Maandpakket', eenheid: 'month', prijs: 250 },
  { code: 'MP-MAILING', naam: 'Mailing per maand', groep: 'Maandpakket', eenheid: 'month', prijs: 250 },
  { code: 'MP-STAFFEL', naam: 'Staffel advertentiebudget', groep: 'Maandpakket', eenheid: 'month', prijs: 250 },
  { code: 'LOS-MAILING', naam: 'Campagnemailing', groep: 'Losse opdrachten', eenheid: 'piece', prijs: 250 },
  { code: 'LOS-CONTENTRONDE', naam: 'Extra contentronde', groep: 'Losse opdrachten', eenheid: 'piece', prijs: 500 },
  { code: 'LOS-DRAAIDAG', naam: 'Extra contentshoot', groep: 'Losse opdrachten', eenheid: 'piece', prijs: 1500 },
  { code: 'LOS-LP', naam: 'Landingspagina', groep: 'Losse opdrachten', eenheid: 'piece', prijs: 500 },
  { code: 'LOS-CAMPAGNE', naam: 'Nieuwe campagne opzetten', groep: 'Losse opdrachten', eenheid: 'piece', prijs: 250 },
]

/**
 * Van catalogusregels naar de prijslijst die de generator inleest: code →
 * prijs in euro's. Alleen actieve diensten met een code; een dienst zonder
 * code kent de generator niet.
 */
export function generatorPrijzen(
  rijen: { code: string | null; unitPriceCents: number; active: boolean }[],
): Record<string, number> {
  const uit: Record<string, number> = {}
  for (const r of rijen) {
    if (!r.code || !r.active || r.unitPriceCents <= 0) continue
    uit[r.code] = r.unitPriceCents / 100
  }
  return uit
}

/**
 * Het stukje JavaScript dat de prijzen in de generator zet, vóór zijn eigen
 * script. Als JSON, zodat een rare code nooit uit de string kan breken.
 */
export function prijzenScript(prijzen: Record<string, number>): string {
  const json = JSON.stringify(prijzen).replace(/</g, '\\u003c')
  return `window.JR_PRIJZEN=${json};`
}
