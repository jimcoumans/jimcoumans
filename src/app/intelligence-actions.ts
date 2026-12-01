'use server'

import { getPortaal } from '@/lib/meekijken'
import { vraagHulpBijKoppelen } from '@/lib/marketing/intelligence'
import { KLANT_BRONNEN, bronUitleg, toegangGegevens } from '@/lib/marketing/intelligence-regels'
import type { ActionResult } from '@/app/beheer/actions'

/**
 * De knop Hulp nodig bij koppelen op de startpagina van een klant: een mail
 * aan het team. Alleen voor de klant zelf; wie meekijkt, verstuurt niets.
 */
export async function hulpBijKoppelenActie(f: FormData): Promise<ActionResult> {
  const portaal = await getPortaal()
  if (portaal.status !== 'ok') return { ok: false, error: 'Log opnieuw in.' }
  if (portaal.meekijken) return { ok: false, error: 'Je kijkt mee als collega. Dan versturen we niets namens de klant.' }
  const bron = String(f.get('bron') ?? '')
  const naam = (KLANT_BRONNEN as readonly string[]).includes(bron) ? bronUitleg(toegangGegevens()).find((b) => b.bron === bron)?.naam ?? null : null
  try {
    await vraagHulpBijKoppelen(portaal.organizationId, portaal.user.email, naam)
    return { ok: true }
  } catch (fout) {
    console.error('[intelligence] hulpvraag niet verstuurd:', fout)
    return { ok: false, error: 'Versturen lukte niet. Mail ons gerust rechtstreeks.' }
  }
}
