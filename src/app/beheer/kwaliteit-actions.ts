'use server'

import { revalidatePath } from 'next/cache'
import { requireStaff } from '@/lib/auth'
import { describeDbError } from '@/lib/db-errors'
import { magMarketing } from '@/lib/marketing/registers'
import { controleerSpelling, haalEnBewaarKwaliteit } from '@/lib/marketing/kwaliteit'
import { NalezenFout } from '@/lib/marketing/nalezen-regels'
import type { ActionResult } from './actions'

/* -------------------------------------------------------------------------
   Acties van Marketing → Website → Kwaliteit. Zelfde toegang als Nalezen:
   het team mag scores ophalen en de spelling laten controleren. Elke actie
   controleert zelf de rechten: een server action is een publiek endpoint.
   ------------------------------------------------------------------------- */

const PAD = '/beheer/marketing/website/kwaliteit'

async function veilig(fn: () => Promise<string | void>): Promise<ActionResult> {
  try {
    const melding = await fn()
    revalidatePath(PAD)
    // Een melding zonder fout (bijvoorbeeld: de tijd was op) tonen we via het
    // foutvak; ActionResult kent geen andere tekst. De tabel is dan al bijgewerkt.
    return melding ? { ok: false, error: melding } : { ok: true }
  } catch (error) {
    if (error instanceof NalezenFout) {
      revalidatePath(PAD)
      return { ok: false, error: error.message }
    }
    const melding = describeDbError(error)
    if (melding) return { ok: false, error: melding }
    if (error instanceof Error && (error.message === 'NEXT_REDIRECT' || (error as { digest?: string }).digest?.startsWith('NEXT_'))) throw error
    console.error('[kwaliteit] onverwachte fout:', error)
    return { ok: false, error: 'Er ging iets mis. Kijk in de serverlogs.' }
  }
}

/** Haalt de scores op bij de website. */
export async function kwaliteitOphalenActie(): Promise<ActionResult> {
  const u = await requireStaff()
  return veilig(async () => {
    if (!magMarketing(u.role, 'bewerken')) throw new NalezenFout('Alleen het team kan scores ophalen.')
    const r = await haalEnBewaarKwaliteit()
    if (r.metingen === 0) {
      return r.onbekend.length
        ? `De website gaf ${r.onbekend.length} score(s), maar voor pagina’s die hier nog niet staan. Haal eerst de pagina’s op onder Nalezen.`
        : 'De website gaf geen enkele score.'
    }
  })
}

/** De spelling van één pagina. */
export async function spellingPaginaActie(f: FormData): Promise<ActionResult> {
  const u = await requireStaff()
  return veilig(async () => {
    await controleerSpelling([String(f.get('id') ?? '')], u)
  })
}

/** De spelling van de aangevinkte pagina's, hooguit twintig per keer. */
export async function spellingSelectieActie(f: FormData): Promise<ActionResult> {
  const u = await requireStaff()
  return veilig(async () => {
    const ids = f.getAll('ids').map(String).filter(Boolean)
    const r = await controleerSpelling(ids, u, { overslaanRecent: true })
    if (r.open > 0) {
      return `${r.gecontroleerd} pagina(’s) gecontroleerd, ${r.open} nog niet: de gratis LanguageTool laat niet meer toe in één klik. Klik nog eens op Spelling controleren; wat het afgelopen uur al is gecontroleerd, slaan we over.`
    }
    if (r.gecontroleerd === 0 && r.recent > 0) {
      return 'Deze pagina’s zijn het afgelopen uur al gecontroleerd. Gebruik de knop per pagina om er een opnieuw te controleren.'
    }
  })
}
