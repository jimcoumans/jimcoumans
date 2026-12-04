/* -------------------------------------------------------------------------
   De nachtrun voor de klantniveaus.

   Elke nacht kort na middernacht (Nederlandse tijd) werkt dit de omzet van
   het lopende jaar bij uit Moneybird, voor de voortgangsbalk die klanten in
   het portaal zien. In de nacht van 31 december op 1 januari berekent het
   daarna de nieuwe niveaus; de eerste twee weken van januari ook het oude
   jaar nog eens, voor late facturen, en dan alleen omhoog. Zie nachtrun() in
   src/lib/klantniveau-db.ts.

   Netlify rekent in UTC: 23:05 UTC is 00:05 Nederlandse wintertijd (en dus
   op 1 januari net na middernacht) en 01:05 zomertijd. Rechtstreeks op de
   database, net als de abonnementsrun: het publieke adres zit achter de
   Netlify-login.
   ------------------------------------------------------------------------- */

import { nachtrun } from '../../src/lib/klantniveau-db'

export default async function handler(): Promise<Response> {
  try {
    const samenvatting = await nachtrun()
    console.log(`[klantniveaus] ${samenvatting}`)
    return new Response(samenvatting, { status: 200 })
  } catch (error) {
    console.error('[klantniveaus] run mislukt:', error)
    return new Response('Run mislukt', { status: 500 })
  }
}

export const config: { schedule: string } = {
  schedule: '5 23 * * *',
}
