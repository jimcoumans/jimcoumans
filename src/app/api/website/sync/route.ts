import { NextResponse } from 'next/server'
import { synchroniseerMetSite } from '@/lib/marketing/sync'
import { controleerSyncToegang, isProductieDeploy } from '@/lib/marketing/sync-toegang'

/**
 * De site seint het portaal na een productie-deploy: haal de export op en
 * zet wat via de chat veranderde als concept klaar. Beveiligd met
 * WEBSITE_SYNC_SECRET, als Bearer-header of als JWS-handtekening van de
 * Netlify-webhook "Deploy succeeded" (zie src/lib/marketing/sync-toegang.ts).
 *
 * Werkt dit niet (het portaal zit achter de Netlify-login, of de webhook
 * staat niet aan), dan vangt de cron van elk uur het op.
 */
export const dynamic = 'force-dynamic'
export const maxDuration = 60

const GEEN_CACHE = { 'cache-control': 'no-store' }

export async function POST(req: Request) {
  const body = await req.text()
  const toegang = await controleerSyncToegang(req.headers, body)
  if (!toegang.ok) {
    return NextResponse.json({ ok: false, error: toegang.status === 503 ? 'De sync is niet ingesteld.' : 'Geen toegang.' }, { status: toegang.status, headers: GEEN_CACHE })
  }
  if (toegang.via === 'netlify' && !isProductieDeploy(body)) {
    return NextResponse.json({ ok: true, overgeslagen: 'Geen productie-deploy.' }, { headers: GEEN_CACHE })
  }
  try {
    const uit = await synchroniseerMetSite({ trigger: 'deploy' })
    console.log(`[website-sync] deploy: ${uit.samenvatting}`)
    return NextResponse.json(
      { ok: uit.ok, bezig: uit.bezig, versie: uit.versie, samenvatting: uit.samenvatting, nieuw: uit.nieuw, gewijzigd: uit.gewijzigd, naast: uit.naast, ongewijzigd: uit.ongewijzigd, eerste: uit.eerste, overgeslagen: uit.overgeslagen, fouten: uit.fouten },
      { status: uit.ok ? 200 : 502, headers: GEEN_CACHE },
    )
  } catch (e) {
    console.error('[website-sync] mislukt:', e)
    return NextResponse.json({ ok: false, error: 'De sync is mislukt.' }, { status: 500, headers: GEEN_CACHE })
  }
}
