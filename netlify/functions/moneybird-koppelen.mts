/* -------------------------------------------------------------------------
   De nachtrun voor de Moneybird-koppelingen.

   Elke nacht haalt dit de Moneybird-contacten met een factuur in dit jaar
   op. Wat zeker is (klantnummer of KvK-nummer), koppelt het zelf; bij de
   rest zet het een voorstel. Een nieuwe Moneybird-klant staat de volgende
   ochtend op /beheer/moneybird-koppelen. Zie nachtsyncKoppelingen() in
   src/lib/moneybird/koppelen-db.ts.

   22:50 UTC, vóór de klantniveaus (23:05): die tellen de omzet dan al met
   de nieuwe koppelingen.
   ------------------------------------------------------------------------- */

import { nachtsyncKoppelingen } from '../../src/lib/moneybird/koppelen-db'

export default async function handler(): Promise<Response> {
  try {
    const samenvatting = await nachtsyncKoppelingen()
    console.log(`[moneybird-koppelen] ${samenvatting}`)
    return new Response(samenvatting, { status: 200 })
  } catch (error) {
    console.error('[moneybird-koppelen] run mislukt:', error)
    return new Response('Run mislukt', { status: 500 })
  }
}

export const config: { schedule: string } = {
  schedule: '50 22 * * *',
}
