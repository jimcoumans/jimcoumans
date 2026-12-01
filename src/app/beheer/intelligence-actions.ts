'use server'

import { revalidatePath } from 'next/cache'
import { requireStaff } from '@/lib/auth'
import { describeDbError } from '@/lib/db-errors'
import { stuurPortaaltoegang, zetIntelligenceStatus } from '@/lib/marketing/intelligence'
import { isIntelligenceStatus, uitnodigingZin } from '@/lib/marketing/intelligence-regels'
import { AanvraagFout } from '@/lib/marketing/aanvragen-regels'
import { PijplijnError } from '@/lib/pijplijn'
import type { ActionResult } from './actions'

/* -------------------------------------------------------------------------
   Acties voor Intelligence: de status van een bedrijf, en de knop Stuur
   portaaltoegang bij een aanvraag. Elke actie controleert zelf de rechten.
   ------------------------------------------------------------------------- */

const tekst = (f: FormData, n: string) => String(f.get(n) ?? '').trim()

async function veilig(fn: () => Promise<ActionResult | void>, paden: string[]): Promise<ActionResult> {
  try {
    const uit = await fn()
    for (const p of paden) revalidatePath(p)
    return uit ?? { ok: true }
  } catch (error) {
    if (error instanceof AanvraagFout || error instanceof PijplijnError) return { ok: false, error: error.message }
    const melding = describeDbError(error)
    if (melding) return { ok: false, error: melding }
    if (error instanceof Error && (error.message === 'NEXT_REDIRECT' || (error as { digest?: string }).digest?.startsWith('NEXT_'))) throw error
    console.error('[intelligence] onverwachte fout:', error)
    return { ok: false, error: 'Er ging iets mis. Kijk in de serverlogs.' }
  }
}

/** De Intelligence-status van een bedrijf. Leeg: geen Intelligence. */
export async function zetIntelligenceStatusActie(f: FormData): Promise<ActionResult> {
  const u = await requireStaff()
  const status = tekst(f, 'status')
  const slug = tekst(f, 'slug')
  return veilig(async () => {
    if (status !== '' && !isIntelligenceStatus(status)) throw new AanvraagFout('Kies een status.')
    await zetIntelligenceStatus(tekst(f, 'organizationId'), status === '' ? null : status, u)
  }, ['/beheer/marketing/website/aanvragen', ...(slug ? [`/beheer/klanten/${slug}`] : [])])
}

/** Koppelt de aanvraag aan Intelligence (als dat nog niet was) en stuurt de uitnodiging voor het portaal. */
export async function stuurPortaaltoegangActie(f: FormData): Promise<ActionResult> {
  const u = await requireStaff()
  return veilig(async () => {
    const { uitnodiging, koppeling } = await stuurPortaaltoegang(tekst(f, 'id'), u)
    if (koppeling.waarschuwingen.length) return { ok: false, error: koppeling.waarschuwingen.join(' ') }
    if (uitnodiging && uitnodiging.status !== 'verstuurd') return { ok: false, error: uitnodigingZin(uitnodiging) }
  }, ['/beheer/marketing/website/aanvragen', '/beheer/pijplijn'])
}
