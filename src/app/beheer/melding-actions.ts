'use server'

import { revalidatePath } from 'next/cache'
import { requireStaff } from '@/lib/auth'
import { describeDbError } from '@/lib/db-errors'
import { bewaarMelding, bewaarSoort, verwijderMelding, zetMelding } from '@/lib/marketing/melding'
import { MeldingFout, vanAmsterdamseTijd } from '@/lib/marketing/melding-regels'
import { seinWebsite } from '@/lib/publiek/website'
import type { ActionResult } from './actions'

/* -------------------------------------------------------------------------
   Acties van Marketing → Website → Melding. Elke actie controleert zelf de
   rechten: een server action is een publiek endpoint. Klanten komen er via
   requireStaff al niet in; de rest controleert melding.ts. Na elke wijziging
   seint het portaal de website (tag melding).
   ------------------------------------------------------------------------- */

const PAD = '/beheer/marketing/website/melding'
const tekst = (f: FormData, n: string) => String(f.get(n) ?? '').trim()

async function veilig(fn: () => Promise<boolean | void>): Promise<ActionResult> {
  try {
    const gewijzigd = await fn()
    revalidatePath(PAD)
    if (gewijzigd !== false) await seinWebsite(['melding'])
    return { ok: true }
  } catch (error) {
    if (error instanceof MeldingFout) return { ok: false, error: error.message }
    const melding = describeDbError(error)
    if (melding) return { ok: false, error: melding }
    if (error instanceof Error && (error.message === 'NEXT_REDIRECT' || (error as { digest?: string }).digest?.startsWith('NEXT_'))) throw error
    console.error('[melding] onverwachte fout:', error)
    return { ok: false, error: 'Er ging iets mis. Kijk in de serverlogs.' }
  }
}

/** Een melding toevoegen of wijzigen (met id). */
export async function meldingBewarenActie(f: FormData): Promise<ActionResult> {
  const u = await requireStaff()
  return veilig(async () => {
    await bewaarMelding(
      tekst(f, 'id') || null,
      {
        soortId: tekst(f, 'soortId'),
        label: f.get('label'),
        tekst: f.get('tekst'),
        href: f.get('href'),
        tonenVanaf: vanAmsterdamseTijd(f.get('tonenVanaf')),
        tonenTot: vanAmsterdamseTijd(f.get('tonenTot')),
        aan: f.get('aan') === 'on',
      },
      u,
    )
  })
}

/** Aan of uit zetten. Aan zet de andere uit. */
export async function meldingAanUitActie(f: FormData): Promise<ActionResult> {
  const u = await requireStaff()
  return veilig(() => zetMelding(tekst(f, 'id'), tekst(f, 'aan') === 'ja', u))
}

export async function meldingVerwijderenActie(f: FormData): Promise<ActionResult> {
  const u = await requireStaff()
  return veilig(() => verwijderMelding(tekst(f, 'id'), u))
}

/** Een soort toevoegen of wijzigen (met id). */
export async function soortBewarenActie(f: FormData): Promise<ActionResult> {
  const u = await requireStaff()
  return veilig(() =>
    bewaarSoort(tekst(f, 'id') || null, { naam: f.get('naam'), label: f.get('label'), kleur: tekst(f, 'kleur'), maxTekens: f.get('maxTekens') }, u),
  )
}
