'use server'

import { revalidatePath } from 'next/cache'
import { requireStaff } from '@/lib/auth'
import { describeDbError } from '@/lib/db-errors'
import { magMarketing } from '@/lib/marketing/registers'
import { haalPaginasVanSite, synchroniseer, wijzigPaginas, wijzigPraktijk } from '@/lib/marketing/nalezen'
import { haalEnBewaarKwaliteit } from '@/lib/marketing/kwaliteit'
import { NalezenFout, isReviewStatus } from '@/lib/marketing/nalezen-regels'
import { seinWebsite } from '@/lib/publiek/website'
import type { ActionResult } from './actions'

/* -------------------------------------------------------------------------
   Acties van Marketing → Website → Nalezen. Elke actie controleert zelf de
   rechten: een server action is een publiek endpoint. Klanten komen er via
   requireStaff al niet in; akkoord geven of intrekken controleert
   wijzigPaginas (alleen een beheerder).
   ------------------------------------------------------------------------- */

const PAD = '/beheer/marketing/website/nalezen'
const KWALITEIT = '/beheer/marketing/website/kwaliteit'
const tekst = (f: FormData, n: string) => String(f.get(n) ?? '').trim()

async function veilig(fn: () => Promise<void>): Promise<ActionResult> {
  try {
    await fn()
    revalidatePath(PAD)
    return { ok: true }
  } catch (error) {
    if (error instanceof NalezenFout) return { ok: false, error: error.message }
    const melding = describeDbError(error)
    if (melding) return { ok: false, error: melding }
    if (error instanceof Error && (error.message === 'NEXT_REDIRECT' || (error as { digest?: string }).digest?.startsWith('NEXT_'))) throw error
    console.error('[nalezen] onverwachte fout:', error)
    return { ok: false, error: 'Er ging iets mis. Kijk in de serverlogs.' }
  }
}

/** Haalt de lijst met pagina's op bij de website en werkt de tabel bij. */
export async function paginasOphalenActie(): Promise<ActionResult> {
  const u = await requireStaff()
  return veilig(async () => {
    if (!magMarketing(u.role, 'bewerken')) throw new NalezenFout('Alleen het team kan pagina’s ophalen.')
    const { paginas } = await haalPaginasVanSite()
    const uitslag = await synchroniseer(paginas)
    // Een pagina die verdwijnt of terugkomt, verandert wat als akkoord naar de site gaat.
    if (uitslag.weg || uitslag.terug) await seinWebsite(['nagelezen'])
    // Meteen ook de kwaliteitsscores, zodat Kwaliteit dezelfde pagina's toont.
    // Lukt dat niet, dan staan de pagina's er wel: dat zeggen we erbij.
    revalidatePath(PAD)
    revalidatePath(KWALITEIT)
    try {
      await haalEnBewaarKwaliteit()
    } catch (error) {
      const reden = error instanceof NalezenFout ? error.message : describeDbError(error)
      if (!reden) console.error('[nalezen] kwaliteit ophalen mislukt:', error)
      throw new NalezenFout(`De pagina’s zijn opgehaald, maar de kwaliteitsscores niet. ${reden ?? 'Kijk in de serverlogs.'}`)
    }
  })
}

/** Status en notities van één pagina. */
export async function paginaBijwerkenActie(f: FormData): Promise<ActionResult> {
  const u = await requireStaff()
  return veilig(async () => {
    const status = tekst(f, 'status')
    if (!isReviewStatus(status)) throw new NalezenFout('Kies een status.')
    const { statusGewijzigd } = await wijzigPaginas([tekst(f, 'id')], { status, notes: String(f.get('notes') ?? '') }, u)
    if (statusGewijzigd) await seinWebsite(['nagelezen'])
  })
}

/** Een status voor alle aangevinkte pagina's. Notities blijven staan. */
export async function selectieStatusActie(f: FormData): Promise<ActionResult> {
  const u = await requireStaff()
  return veilig(async () => {
    const status = tekst(f, 'status')
    if (!isReviewStatus(status)) throw new NalezenFout('Kies een status voor de selectie.')
    const ids = f.getAll('ids').map(String).filter(Boolean)
    const { statusGewijzigd } = await wijzigPaginas(ids, { status }, u)
    if (statusGewijzigd) await seinWebsite(['nagelezen'])
  })
}

/** "Uit de praktijk" van één pagina. Verschijnt op de site zodra het is opgeslagen; leeg haalt het blok weg. */
export async function praktijkActie(f: FormData): Promise<ActionResult> {
  const u = await requireStaff()
  return veilig(async () => {
    const gewijzigd = await wijzigPraktijk(tekst(f, 'id'), String(f.get('praktijk') ?? ''), u)
    if (gewijzigd) await seinWebsite(['nagelezen'])
  })
}
