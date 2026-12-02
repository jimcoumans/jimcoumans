import { NextResponse } from 'next/server'
import { isSoort, isTaal } from '@/lib/marketing/contentmodel'
import { goedgekeurdeContent } from '@/lib/publiek/content'
import { GEEN_CACHE, websiteOf401 } from '@/lib/publiek/toegang'

/**
 * Alle goedgekeurde content voor jamesrobinson.nl, volgens het contract van
 * fase 0: ?soort=<soort>&taal=<taal>, allebei optioneel (taal standaard nl).
 * Een onbekende soort of taal is een fout, geen lege lijst: dan ziet de site
 * dat er iets mis is in plaats van stilletjes zijn vangnet te tonen.
 */
export async function GET(req: Request) {
  const fout = websiteOf401(req)
  if (fout) return fout
  const q = new URL(req.url).searchParams
  const soort = q.get('soort') || undefined
  const taal = q.get('taal') || 'nl'
  if (soort !== undefined && !isSoort(soort)) return NextResponse.json({ ok: false, error: `Onbekende soort: ${soort}.` }, { status: 400, headers: GEEN_CACHE })
  if (!isTaal(taal)) return NextResponse.json({ ok: false, error: `Onbekende taal: ${taal}.` }, { status: 400, headers: GEEN_CACHE })
  return NextResponse.json({ ok: true, content: await goedgekeurdeContent({ soort, taal }) }, { headers: GEEN_CACHE })
}
