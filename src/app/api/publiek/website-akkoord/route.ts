import { NextResponse } from 'next/server'
import { akkoordVoorSite } from '@/lib/marketing/nalezen'
import { GEEN_CACHE, websiteOf401 } from '@/lib/publiek/toegang'

/**
 * De pagina's van jamesrobinson.nl die zijn nagelezen en akkoord: pad, wie
 * akkoord gaf (naam) en wanneer (ISO-datum). De site laat alleen deze
 * pagina's indexeren. Notities zijn intern en gaan niet mee.
 */
export async function GET(req: Request) {
  const fout = websiteOf401(req)
  if (fout) return fout
  return NextResponse.json({ ok: true, paginas: await akkoordVoorSite() }, { headers: GEEN_CACHE })
}
