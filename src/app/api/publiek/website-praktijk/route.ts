import { NextResponse } from 'next/server'
import { praktijkVoorSite } from '@/lib/marketing/nalezen'
import { GEEN_CACHE, websiteOf401 } from '@/lib/publiek/toegang'

/**
 * "Uit de praktijk" voor jamesrobinson.nl: per pagina het eigen voorbeeld dat
 * in Nalezen is geschreven, met pad, tekst, wie het schreef (naam, nooit het
 * mailadres) en wanneer (ISO-datum). Alleen pagina's met tekst die nog op de
 * site staan. De notities van het nalezen zijn intern en gaan niet mee.
 */
export async function GET(req: Request) {
  const fout = websiteOf401(req)
  if (fout) return fout
  return NextResponse.json({ ok: true, paginas: await praktijkVoorSite() }, { headers: GEEN_CACHE })
}
