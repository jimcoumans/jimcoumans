/* -------------------------------------------------------------------------
   De nachtrun voor het partnervoordeel.

   Elke nacht haalt dit voor elke klant met een retainerwallet de afgeronde
   taken uit ClickUp en legt de korting vast in het portaal. Zo kloppen de
   totalen (per klant, per maand) ook voor klanten van wie niemand de pagina
   opent. Zie nachtsyncPartnervoordeel() in src/lib/partnervoordeel-db.ts.

   23:20 UTC, na de run van de klantniveaus (23:05): in de nacht naar
   1 januari staan de nieuwe niveaus dan al klaar.
   ------------------------------------------------------------------------- */

import { nachtsyncPartnervoordeel } from '../../src/lib/partnervoordeel-db'

export default async function handler(): Promise<Response> {
  try {
    const samenvatting = await nachtsyncPartnervoordeel()
    console.log(`[partnervoordeel] ${samenvatting}`)
    return new Response(samenvatting, { status: 200 })
  } catch (error) {
    console.error('[partnervoordeel] run mislukt:', error)
    return new Response('Run mislukt', { status: 500 })
  }
}

export const config: { schedule: string } = {
  schedule: '20 23 * * *',
}
