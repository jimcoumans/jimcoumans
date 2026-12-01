import { NextResponse } from 'next/server'
import { meldingVoorSite } from '@/lib/marketing/melding'
import { GEEN_CACHE, websiteOf401 } from '@/lib/publiek/toegang'

/**
 * De melding onder het hoofdmenu van jamesrobinson.nl:
 * `{ melding: { soort, label, kleur, tekst, href, maxTekens } }`, of
 * `{ melding: null }` als er niets aan staat of de melding buiten zijn
 * tijden valt. Het label is al opgelost: eigen label, anders dat van de
 * soort, anders null.
 */
export async function GET(req: Request) {
  const fout = websiteOf401(req)
  if (fout) return fout
  return NextResponse.json({ melding: await meldingVoorSite() }, { headers: GEEN_CACHE })
}
