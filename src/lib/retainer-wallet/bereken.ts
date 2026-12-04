import { findField, readDropdown, readTimestamp, type ClickUpTask } from '../clickup/client'
import { parseAmountToCents } from '../money'
import { datumInNederland } from '../moneybird/planning'

export type WalletRegel = {
  id: string
  titel: string
  datum: string | null
  /** Wat er bij- of afgaat: bij een taak het netto bedrag, na partner- en incassovoordeel. */
  bedragCents: number
  bron: 'Moneybird' | 'ClickUp'
  /** Bij een taak: bruto uit ClickUp en het voordeel dat het portaal ervan aftrekt. */
  voordeel?: { brutoCents: number; partnerCents: number; incassoCents: number; partnerLabel: string }
}

/** Het voordeel op één taak, zoals het portaal het heeft vastgelegd (zie partnervoordeel-db.ts). */
export type TaakVoordeel = { partnerCents: number; incassoCents: number; nettoCents: number; partnerLabel: string }

/** Een ClickUp-taak die van het budget afgaat, met wat het portaal nodig heeft om de korting te bepalen. */
export type TelbareTaak = {
  id: string
  titel: string
  aangemaaktOp: Date | null
  afgerondOp: string | null
  brutoCents: number
  minuten: number | null
}

type Retainerfactuur = {
  id: string
  nummer: string | null
  datum: string | null
  retainer: boolean
  bedragExclCents: number
  currency: string
}

/** MM/JJ in het beheerscherm, ISO-datum voor opslag en vergelijking. */
export function leesWalletStartmaand(invoer: string) {
  const match = /^(0[1-9]|1[0-2])\s*\/\s*(\d{2})$/.exec(invoer.trim())
  return match ? `20${match[2]}-${match[1]}-01` : null
}

export function toonWalletStartmaand(datum: string | null) {
  return datum ? `${datum.slice(5, 7)}/${datum.slice(2, 4)}` : ''
}

const vergelijk = (value: string | undefined | null) => value?.trim().replace(/\s+/g, ' ').toLowerCase()

function dropdownWaarde(taak: ClickUpTask, naam: string) {
  const veld = findField(taak, naam)
  const waarde = veld?.value
  if (waarde && typeof waarde === 'object' && 'name' in waarde && typeof waarde.name === 'string') {
    return waarde.name
  }
  // ClickUp gebruikt zowel een optie-id als een volgnummer voor dropdowns.
  if (typeof waarde === 'number' || (typeof waarde === 'string' && /^\d+$/.test(waarde))) {
    const opties = veld?.type_config?.options ?? []
    return opties.find((optie) => optie.orderindex === Number(waarde))?.name ?? opties[Number(waarde)]?.name
  }
  return readDropdown(taak, naam)
}

function verkoopCents(taak: ClickUpTask) {
  const waarde = findField(taak, 'Verkooptarief')?.value
  if (typeof waarde !== 'string' && typeof waarde !== 'number') return null
  const bedrag = String(waarde).trim()
  if (!/^-?\d+(\.\d+)?$/.test(bedrag)) return null
  return parseAmountToCents(bedrag)
}

function minutenVan(taak: ClickUpTask): number | null {
  const ms = Number(taak.time_spent)
  return Number.isFinite(ms) && ms > 0 ? Math.round(ms / 60_000) : null
}

/**
 * De taken die van het budget afgaan: afgerond, op het marketingabonnement,
 * als opdracht, en met een verkooptarief. Taken zonder tarief worden geteld.
 */
export function telbareTaken(taken: ClickUpTask[]): { taken: TelbareTaak[]; zonderTarief: number } {
  const uit: TelbareTaak[] = []
  let zonderTarief = 0
  for (const taak of new Map(taken.map((t) => [t.id, t])).values()) {
    if (
      vergelijk(taak.status?.status) !== 'afgerond'
      || vergelijk(dropdownWaarde(taak, 'Boekplaats')) !== 'marketing abonnement'
      || vergelijk(dropdownWaarde(taak, 'Balans')) !== 'opdracht'
    ) {
      continue
    }
    const bedrag = verkoopCents(taak)
    if (bedrag === null) {
      zonderTarief++
      continue
    }
    const klaar = readTimestamp(taak.date_done) ?? readTimestamp(taak.date_closed)
    uit.push({
      id: taak.id,
      titel: taak.name,
      aangemaaktOp: readTimestamp(taak.date_created ?? null),
      afgerondOp: klaar ? datumInNederland(klaar) : null,
      brutoCents: bedrag,
      minuten: minutenVan(taak),
    })
  }
  return { taken: uit, zonderTarief }
}

export function berekenRetainerWallet(
  facturen: Retainerfactuur[],
  taken: ClickUpTask[],
  vanaf: string,
  voordelen: ReadonlyMap<string, TaakVoordeel> = new Map(),
) {
  const regels: WalletRegel[] = []
  let bijgeschrevenCents = 0
  let besteedCents = 0
  let brutoCents = 0
  let voordeelCents = 0
  let zonderTarief = 0

  for (const factuur of new Map(facturen.map((f) => [f.id, f])).values()) {
    if (!factuur.retainer || !factuur.datum || factuur.datum < vanaf) continue
    if (factuur.currency !== 'EUR') throw new Error('Een retainerfactuur heeft een andere valuta dan EUR.')
    bijgeschrevenCents += factuur.bedragExclCents
    regels.push({
      id: `moneybird:${factuur.id}`,
      titel: factuur.nummer ? `Factuur ${factuur.nummer}` : 'Retainerfactuur',
      datum: factuur.datum,
      bedragCents: factuur.bedragExclCents,
      bron: 'Moneybird',
    })
  }

  const telbaar = telbareTaken(taken)
  zonderTarief = telbaar.zonderTarief
  for (const taak of telbaar.taken) {
    const v = voordelen.get(taak.id)
    const netto = v ? v.nettoCents : taak.brutoCents
    besteedCents += netto
    brutoCents += taak.brutoCents
    voordeelCents += taak.brutoCents - netto
    regels.push({
      id: `clickup:${taak.id}`,
      titel: taak.titel,
      datum: taak.afgerondOp,
      bedragCents: netto === 0 ? 0 : -netto,
      bron: 'ClickUp',
      ...(v && (v.partnerCents !== 0 || v.incassoCents !== 0)
        ? { voordeel: { brutoCents: taak.brutoCents, partnerCents: v.partnerCents, incassoCents: v.incassoCents, partnerLabel: v.partnerLabel } }
        : {}),
    })
  }

  regels.sort((a, b) => (b.datum ?? '').localeCompare(a.datum ?? '') || a.id.localeCompare(b.id))

  return {
    saldoCents: bijgeschrevenCents - besteedCents,
    bijgeschrevenCents,
    besteedCents,
    /** Wat de afgeronde taken bruto kostten, en wat er aan partner- en incassovoordeel af ging. */
    brutoCents,
    voordeelCents,
    zonderTarief,
    regels,
  }
}
