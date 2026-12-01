'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { requireStaff } from '@/lib/auth'
import { describeDbError } from '@/lib/db-errors'
import { vergeet } from '@/lib/cache'
import { SamenvoegFout, voegSamen } from '@/lib/samenvoegen'
import type { ActionResult } from './actions'

/**
 * Twee dubbele records samenvoegen, na de voorvertoning. Alleen het team.
 * Alles gebeurt in één transactie in voegSamen; lukt het niet, dan
 * verandert er niets en staat hier waarom.
 */
export async function voegSamenActie(formData: FormData): Promise<ActionResult> {
  const staff = await requireStaff()
  const lees = (n: string) => String(formData.get(n) ?? '').trim()
  const soort = lees('soort')
  const blijft = lees('blijft')
  const gaatOp = lees('gaatOp')

  let doel: string
  try {
    const v = await voegSamen(soort, blijft, gaatOp, staff)
    const slug = v.soort === 'bedrijf' ? v.blijft.slug : v.blijft.organisatie?.slug
    doel = slug ? `/beheer/klanten/${slug}${v.soort === 'bedrijf' ? '' : '?tab=contacten'}` : '/beheer/klanten'
  } catch (fout) {
    if (fout instanceof SamenvoegFout) return { ok: false, error: fout.message }
    const melding = describeDbError(fout)
    if (melding) return { ok: false, error: melding }
    console.error('[samenvoegen] onverwachte fout:', fout)
    return { ok: false, error: 'Samenvoegen lukte niet; er is niets veranderd. Kijk in de serverlogs.' }
  }
  vergeet()
  revalidatePath('/beheer/klanten')
  redirect(doel)
}
