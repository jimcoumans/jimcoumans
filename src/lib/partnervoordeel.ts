/* -------------------------------------------------------------------------
   Partnervoordeel: van een brutoprijs in ClickUp naar wat er van het budget
   afgaat. Besluiten van Jim Coumans, december 2026:

   - In ClickUp staat de brutoprijs (Verkooptarief), zonder klantkorting.
   - Het portaal rekent de korting af en is leidend voor het budget.
   - De korting van de dag waarop de taak in ClickUp is aangemaakt.
   - Partnervoordeel (van het niveau of een vaste-kortingafspraak) en
     incassovoordeel (1%) zijn twee aparte bedragen, beide over het bruto
     bedrag: op de factuur twee regels op twee grootboekrekeningen.
   - Een vast uurtarief: de getrackte uren keer het afgesproken tarief, in
     plaats van wat ClickUp zegt. Het verschil is het partnervoordeel. Valt
     ClickUp lager uit, dan geldt ClickUp: we rekenen niet stilletjes meer.
   - De incassokorting geldt altijd, ook op een kleine opdracht en ook op
     een prijsafspraak.

   Voorbeeld: Thiessen, Gold (8%) met incasso, 8 uur à € 125 = € 1.000
   bruto, € 80 partnervoordeel, € 10 incassovoordeel, € 910 netto.
   ------------------------------------------------------------------------- */

export type TaakKorting = {
  partnerHonderdsten: number
  incassoHonderdsten: number
  /** Bij een prijsafspraak met vast uurtarief. */
  uurtariefCents: number | null
}

export type Verrekening = {
  brutoCents: number
  partnerCents: number
  incassoCents: number
  nettoCents: number
  /** Het vaste uurtarief is toegepast (er waren uren en het kwam lager uit dan ClickUp). */
  uurtariefToegepast: boolean
}

/** Een percentage (in honderdsten) van een bedrag, afgerond op hele centen zoals Moneybird. */
const deel = (cents: number, honderdsten: number) => Math.round((cents * honderdsten) / 10_000)

export function verreken(brutoCents: number, minuten: number | null, korting: TaakKorting): Verrekening {
  let basis = brutoCents
  let uurtariefToegepast = false
  if (korting.uurtariefCents !== null && minuten !== null && minuten > 0 && brutoCents > 0) {
    const volgensAfspraak = Math.round((minuten * korting.uurtariefCents) / 60)
    if (volgensAfspraak < brutoCents) {
      basis = volgensAfspraak
      uurtariefToegepast = true
    }
  }
  const partnerCents = korting.uurtariefCents !== null ? brutoCents - basis : deel(brutoCents, korting.partnerHonderdsten)
  const incassoCents = deel(basis, korting.incassoHonderdsten)
  return {
    brutoCents,
    partnerCents,
    incassoCents,
    nettoCents: brutoCents - partnerCents - incassoCents,
    uurtariefToegepast,
  }
}

/** De regel op de factuur en in het overzicht: "Partnervoordeel Gold-Partner (8% korting)". */
export function partnerLabel(niveauNaam: string | null, honderdsten: number, uurtarief: boolean): string {
  if (uurtarief) return 'Partnervoordeel (vast uurtarief)'
  const pct = `${(honderdsten / 100).toLocaleString('nl-NL', { maximumFractionDigits: 2 })}%`
  return niveauNaam ? `Partnervoordeel ${niveauNaam}-Partner (${pct} korting)` : `Partnervoordeel (${pct} korting)`
}

export const INCASSO_LABEL = 'Incassovoordeel (1% korting)'
