/* -------------------------------------------------------------------------
   Elk uur de content van jamesrobinson.nl naar het portaal halen: het
   vangnet naast het sein na een deploy (POST /api/website/sync) en de knop
   "Nu synchroniseren". Rechtstreeks op de database, net als de andere runs:
   het portaal zit achter de Netlify-login en daar komt een geplande functie
   niet door.

   Wat via de chat in de code van de site veranderde, komt als concept met
   een oranje markering binnen. Niets wordt goedgekeurd of overschreven.
   Zie src/lib/marketing/sync.ts.
   ------------------------------------------------------------------------- */

import { synchroniseerMetSite } from '../../src/lib/marketing/sync'

export default async function handler(): Promise<Response> {
  try {
    const uit = await synchroniseerMetSite({ trigger: 'cron' })
    console.log(`[website-sync] ${uit.samenvatting}`)
    for (const m of uit.meldingen) console.warn(`[website-sync] ${m.plek}: ${m.melding}`)
    return new Response(uit.samenvatting, { status: uit.ok ? 200 : 500 })
  } catch (error) {
    console.error('[website-sync] run mislukt:', error)
    return new Response('Run mislukt', { status: 500 })
  }
}

export const config: { schedule: string } = {
  schedule: '41 * * * *',
}
