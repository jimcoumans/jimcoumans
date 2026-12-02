'use server'

import { revalidatePath } from 'next/cache'
import { requireStaff } from '@/lib/auth'
import { describeDbError } from '@/lib/db-errors'
import { maakDealVanAanvraag, verwijderAanvraag, wijzigAanvraag } from '@/lib/marketing/aanvragen'
import { AanvraagFout, isAanvraagStatus } from '@/lib/marketing/aanvragen-regels'
import { PijplijnError } from '@/lib/pijplijn'
import type { ActionResult } from './actions'

/* -------------------------------------------------------------------------
   Acties van Marketing → Website → Aanvragen. Elke actie controleert zelf de
   rechten: een server action is een publiek endpoint. Klanten komen er via
   requireStaff al niet in; de functies in aanvragen.ts kijken daarna nog of
   iemand bij Marketing mag bewerken.
   ------------------------------------------------------------------------- */

const PAD = '/beheer/marketing/website/aanvragen'
const tekst = (f: FormData, n: string) => String(f.get(n) ?? '').trim()

async function veilig(fn: () => Promise<void>, extraPaden: string[] = []): Promise<ActionResult> {
  try {
    await fn()
    revalidatePath(PAD)
    for (const p of extraPaden) revalidatePath(p)
    return { ok: true }
  } catch (error) {
    if (error instanceof AanvraagFout || error instanceof PijplijnError) return { ok: false, error: error.message }
    const melding = describeDbError(error)
    if (melding) return { ok: false, error: melding }
    if (error instanceof Error && (error.message === 'NEXT_REDIRECT' || (error as { digest?: string }).digest?.startsWith('NEXT_'))) throw error
    console.error('[aanvragen] onverwachte fout:', error)
    return { ok: false, error: 'Er ging iets mis. Kijk in de serverlogs.' }
  }
}

/** Status en notitie van één aanvraag. */
export async function aanvraagBijwerkenActie(f: FormData): Promise<ActionResult> {
  const u = await requireStaff()
  return veilig(async () => {
    const status = tekst(f, 'status')
    if (!isAanvraagStatus(status)) throw new AanvraagFout('Kies een status.')
    await wijzigAanvraag(tekst(f, 'id'), { status, notitie: String(f.get('notitie') ?? '') }, u)
  })
}

/** Maak een deal: bedrijf, contactpersoon en deal in de eerste fase, gekoppeld aan de aanvraag. */
export async function aanvraagDealActie(f: FormData): Promise<ActionResult> {
  const u = await requireStaff()
  return veilig(async () => {
    await maakDealVanAanvraag(tekst(f, 'id'), u)
  }, ['/beheer/pijplijn'])
}

/** Een aanvraag verwijderen, zoals een test. Het scherm vraagt eerst om een tweede klik. */
export async function aanvraagVerwijderActie(f: FormData): Promise<ActionResult> {
  const u = await requireStaff()
  return veilig(async () => {
    await verwijderAanvraag(tekst(f, 'id'), u)
  })
}
