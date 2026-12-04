'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { alsBeheerder, requireStaff } from '@/lib/auth'
import { parseAmountToCents } from '@/lib/money'
import {
  bewaarAfspraak,
  bewaarNiveauInstelling,
  berekenNiveaus,
  herstelBerekendNiveau,
  KlantniveauFout,
  verwijderAfspraak,
  werkOmzetBij,
  zetIncasso,
  zetNiveauGroep,
  zetNiveauHandmatig,
  zetOmzetCorrectie,
} from '@/lib/klantniveau-db'
import { VOLGORDE, type Niveau } from '@/lib/klantniveau'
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
  return veilig('/beheer/klantniveaus', async () => {
    const r = await berekenNiveaus(jaar)
    console.info(`[klantniveau] niveaus ${jaar} berekend: ${VOLGORDE.map((n) => `${n} ${r.perNiveau[n]}`).join(', ')}`)
  })
}

/** Haalt de omzet van één jaar op uit Moneybird. Eenmalig nodig voor de jaren voor 2027; daarna doet de nachtrun het. */
export async function haalOmzetOpActie(formData: FormData): Promise<ActionResult> {
  if (!(await alsBeheerder())) return { ok: false, error: 'Alleen een beheerder haalt de omzet op.' }
  const jaar = Number(formData.get('jaar'))
  return veilig('/beheer/klantniveaus', async () => {
    await werkOmzetBij(jaar)
  })
}

/** "10.000" of "10000" of "€ 10.000,00" naar centen. */
function leesDrempel(raw: string): number | null {
  const schoon = raw.replace('€', '').trim()
  if (/^\d{1,3}(\.\d{3})+$/.test(schoon)) return Number(schoon.replaceAll('.', '')) * 100
  return parseAmountToCents(schoon)
}

export async function bewaarNiveauActie(formData: FormData): Promise<ActionResult> {
  const beheerder = await alsBeheerder()
  if (!beheerder) return { ok: false, error: 'Alleen een beheerder past de niveaus aan.' }
  const niveau = String(formData.get('niveau') ?? '') as Niveau
  if (!VOLGORDE.includes(niveau)) return { ok: false, error: 'Onbekend niveau.' }
  const vanaf = leesDrempel(String(formData.get('vanaf') ?? ''))
  if (vanaf === null) return { ok: false, error: 'Vul een drempel in, bijvoorbeeld 10.000.' }
  const korting = String(formData.get('korting') ?? '').trim() === '0' ? 0 : leesProcent(String(formData.get('korting') ?? ''))
  if (korting === null) return { ok: false, error: 'Vul een korting in, bijvoorbeeld 5 of 7,5.' }
  const voordelen = String(formData.get('voordelen') ?? '').split('\n')
  return veilig('/beheer/klantniveaus', () =>
    bewaarNiveauInstelling(niveau, { naam: String(formData.get('naam') ?? ''), vanafCents: vanaf, kortingHonderdsten: korting, voordelen }, beheerder.id))
}

export async function zetNiveauActie(formData: FormData): Promise<ActionResult> {
  if (!(await alsBeheerder())) return { ok: false, error: 'Alleen een beheerder zet een niveau met de hand.' }
  const k = klant.safeParse({ organizationId: formData.get('organizationId'), slug: formData.get('slug') })
  if (!k.success) return { ok: false, error: 'Onbekende klant.' }
  const jaar = Number(formData.get('jaar'))
  const keuze = String(formData.get('niveau') ?? '')
  if (keuze === 'berekend') {
    return veilig(`/beheer/klanten/${k.data.slug}`, () => herstelBerekendNiveau(k.data.organizationId, jaar))
  }
  if (!VOLGORDE.includes(keuze as Niveau)) return { ok: false, error: 'Kies een niveau.' }
  return veilig(`/beheer/klanten/${k.data.slug}`, () =>
    zetNiveauHandmatig(k.data.organizationId, jaar, keuze as Niveau, String(formData.get('reden') ?? '')))
}

/** Zet een bedrijf voor het klantniveau in een groep met een ander bedrijf, of haalt het eruit. */
export async function zetGroepActie(formData: FormData): Promise<ActionResult> {
  if (!(await alsBeheerder())) return { ok: false, error: 'Alleen een beheerder stelt een groep in.' }
  const k = klant.safeParse({ organizationId: formData.get('organizationId'), slug: formData.get('slug') })
  if (!k.success) return { ok: false, error: 'Onbekende klant.' }
  const keuze = String(formData.get('hoofd') ?? '')
  const hoofd = keuze === '' ? null : z.uuid().safeParse(keuze)
  if (hoofd && !hoofd.success) return { ok: false, error: 'Kies een bedrijf.' }
  return veilig(`/beheer/klanten/${k.data.slug}`, () => zetNiveauGroep(k.data.organizationId, hoofd ? hoofd.data : null))
}

/** Voorgefinancierd advertentiebudget dat niet op het grootboek Adspend staat, van de omzet aftrekken. */
export async function zetOmzetCorrectieActie(formData: FormData): Promise<ActionResult> {
  const beheerder = await alsBeheerder()
  if (!beheerder) return { ok: false, error: 'Alleen een beheerder corrigeert de omzet.' }
  const k = klant.safeParse({ organizationId: formData.get('organizationId'), slug: formData.get('slug') })
  if (!k.success) return { ok: false, error: 'Onbekende klant.' }
  const jaar = Number(formData.get('jaar'))
  const ruw = String(formData.get('bedrag') ?? '').trim()
  const bedrag = ruw === '' ? 0 : parseAmountToCents(ruw)
  if (bedrag === null || bedrag < 0) return { ok: false, error: 'Vul een geldig bedrag in, zoals 4.250,00. Nul haalt de correctie weg.' }
  return veilig(`/beheer/klanten/${k.data.slug}`, () =>
    zetOmzetCorrectie(k.data.organizationId, jaar, bedrag, String(formData.get('reden') ?? ''), beheerder.id))
}
