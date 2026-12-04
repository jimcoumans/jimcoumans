'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { alsBeheerder, requireStaff } from '@/lib/auth'
import { parseAmountToCents } from '@/lib/money'
import { bewaarAfspraak, berekenNiveaus, KlantniveauFout, verwijderAfspraak, zetIncasso } from '@/lib/klantniveau-db'
import { NIVEAUS } from '@/lib/klantniveau'
import { vergeet } from '@/lib/cache'
import type { ActionResult } from './actions'

/* Klantniveau en prijsafspraken. Prijsafspraken en het berekenen van de
   niveaus mogen alleen beheerders: dat raakt de marge. Incasso aan- of
   uitzetten mag het hele team, want dat volgt uit wat de klant doet. */

const klant = z.object({ organizationId: z.uuid(), slug: z.string().min(1) })

async function veilig(pad: string | null, fn: () => Promise<void>): Promise<ActionResult> {
  try {
    await fn()
    vergeet()
    if (pad) revalidatePath(pad)
    return { ok: true }
  } catch (error) {
    if (error instanceof KlantniveauFout) return { ok: false, error: error.message }
    console.error('[klantniveau] onverwachte fout:', error)
    return { ok: false, error: 'Er ging iets mis. Kijk in de serverlogs.' }
  }
}

export async function zetIncassoActie(formData: FormData): Promise<ActionResult> {
  await requireStaff()
  const k = klant.safeParse({ organizationId: formData.get('organizationId'), slug: formData.get('slug') })
  if (!k.success) return { ok: false, error: 'Onbekende klant.' }
  const aan = formData.get('aan') === '1'
  return veilig(`/beheer/klanten/${k.data.slug}`, () => zetIncasso(k.data.organizationId, aan))
}

/** "7,5" of "7.5" of "7,5%" naar honderdsten (750). */
function leesProcent(raw: string): number | null {
  const schoon = raw.replace('%', '').trim().replace(',', '.')
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(schoon)) return null
  const h = Math.round(Number(schoon) * 100)
  return h >= 1 && h <= 10_000 ? h : null
}

export async function bewaarAfspraakActie(formData: FormData): Promise<ActionResult> {
  const beheerder = await alsBeheerder()
  if (!beheerder) return { ok: false, error: 'Alleen een beheerder legt prijsafspraken vast.' }
  const k = klant.safeParse({ organizationId: formData.get('organizationId'), slug: formData.get('slug') })
  if (!k.success) return { ok: false, error: 'Onbekende klant.' }

  const soort = String(formData.get('soort') ?? '')
  const reden = String(formData.get('reden') ?? '')
  const tot = String(formData.get('geldigTot') ?? '').trim()
  const geldigTot = tot === '' ? null : tot
  const waarde = String(formData.get('waarde') ?? '')

  if (soort === 'vaste_korting') {
    const h = leesProcent(waarde)
    if (h === null) return { ok: false, error: `"${waarde}" is geen geldig percentage. Bijvoorbeeld: 7,5` }
    return veilig(`/beheer/klanten/${k.data.slug}`, () =>
      bewaarAfspraak(k.data.organizationId, { soort, kortingHonderdsten: h, reden, geldigTot }, beheerder.id))
  }
  if (soort === 'vast_uurtarief') {
    const cents = parseAmountToCents(waarde.replace('€', '').trim())
    if (cents === null || cents <= 0) return { ok: false, error: `"${waarde}" is geen geldig uurtarief. Bijvoorbeeld: 85,00` }
    return veilig(`/beheer/klanten/${k.data.slug}`, () =>
      bewaarAfspraak(k.data.organizationId, { soort, uurtariefCents: cents, reden, geldigTot }, beheerder.id))
  }
  return { ok: false, error: 'Kies een vaste korting of een vast uurtarief.' }
}

export async function verwijderAfspraakActie(formData: FormData): Promise<ActionResult> {
  if (!(await alsBeheerder())) return { ok: false, error: 'Alleen een beheerder trekt een prijsafspraak in.' }
  const k = klant.safeParse({ organizationId: formData.get('organizationId'), slug: formData.get('slug') })
  if (!k.success) return { ok: false, error: 'Onbekende klant.' }
  return veilig(`/beheer/klanten/${k.data.slug}`, () => verwijderAfspraak(k.data.organizationId))
}

export async function berekenNiveausActie(formData: FormData): Promise<ActionResult> {
  if (!(await alsBeheerder())) return { ok: false, error: 'Alleen een beheerder berekent de klantniveaus.' }
  const jaar = Number(formData.get('jaar'))
  let samenvatting = ''
  const uit = await veilig('/beheer/diensten', async () => {
    const r = await berekenNiveaus(jaar)
    samenvatting = NIVEAUS.map((n) => `${n.naam} ${r.perNiveau[n.niveau]}`).join(', ')
  })
  if (uit.ok) console.info(`[klantniveau] niveaus ${jaar} berekend: ${samenvatting}`)
  return uit
}
