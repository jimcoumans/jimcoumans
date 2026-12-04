import { parseAmountToCents } from '../money'
import { verstuurd, type MoneybirdFactuur } from './client'

/**
 * Omzet per Moneybird-contact in centen, zonder btw, uit een lijst facturen.
 *
 * Telt niet mee: concepten en ingeplande facturen, oninbare facturen, en
 * regels op een uitgesloten grootboek (doorbelast advertentiebudget). Een
 * creditfactuur telt negatief, zodat een terugboeking de omzet verlaagt.
 */
export function omzetPerContact(
  facturen: MoneybirdFactuur[],
  uitgeslotenGrootboeken: ReadonlySet<string>,
): Map<string, number> {
  const uit = new Map<string, number>()
  for (const f of facturen) {
    if (!verstuurd(f) || f.state === 'uncollectible') continue
    let bedrag = 0
    const regels = f.details ?? []
    const perRegel = regels.length > 0 && regels.every((r) => r.total_price_excl_tax_with_discount != null)
    if (perRegel) {
      for (const r of regels) {
        if (r.ledger_account_id && uitgeslotenGrootboeken.has(r.ledger_account_id)) continue
        bedrag += parseAmountToCents(r.total_price_excl_tax_with_discount!) ?? 0
      }
    } else {
      bedrag = parseAmountToCents(f.total_price_excl_tax) ?? 0
    }
    uit.set(f.contact_id, (uit.get(f.contact_id) ?? 0) + bedrag)
  }
  return uit
}

/** De grootboeken die niet meetellen voor het klantniveau: doorbelast advertentiebudget. */
export function uitgeslotenGrootboeken(grootboeken: { id: string; name: string }[]): Set<string> {
  return new Set(grootboeken.filter((g) => /ad\s*spend|advertentiebudget|mediabudget/i.test(g.name)).map((g) => g.id))
}
