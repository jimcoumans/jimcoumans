import type { WebsiteSpellingFout } from '@/db/schema'
import { NalezenFout } from './nalezen-regels'
import { UITZONDERINGEN, knipTekst, leesLtAntwoord, naarSpellingFouten, pauzeNa, verzendGrootte } from './kwaliteit-regels'

/* -------------------------------------------------------------------------
   Spelling en grammatica via LanguageTool.

   Standaard de gratis openbare API (api.languagetool.org). Die heeft
   grenzen: 20 KB per verzoek, 20 verzoeken en 75 KB per minuut. Daarom
   knippen we de tekst op en wachten we tussen verzoeken. Met
   LANGUAGETOOL_USERNAME en LANGUAGETOOL_API_KEY gaat het via de betaalde
   API, en met LANGUAGETOOL_URL via een eigen server.

   Netwerk en wachten komen van buiten (fetch en wacht), zodat dit zonder
   netwerk te testen is.
   ------------------------------------------------------------------------- */

export type LtOmgeving = {
  LANGUAGETOOL_URL?: string
  LANGUAGETOOL_USERNAME?: string
  LANGUAGETOOL_API_KEY?: string
}

export type LtHulp = {
  fetch?: typeof fetch
  wacht?: (ms: number) => Promise<void>
  env?: LtOmgeving
  termen?: readonly string[]
}

const slaap = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

export function ltInstellingen(env: LtOmgeving) {
  const basis = (env.LANGUAGETOOL_URL?.trim() || 'https://api.languagetool.org').replace(/\/+$/, '')
  const gebruiker = env.LANGUAGETOOL_USERNAME?.trim()
  const sleutel = env.LANGUAGETOOL_API_KEY?.trim()
  return { basis, gebruiker: gebruiker && sleutel ? gebruiker : null, sleutel: gebruiker && sleutel ? sleutel : null, betaald: !!(gebruiker && sleutel) }
}

/**
 * Een controle die bijhoudt wanneer het volgende verzoek mag. Gebruik er één
 * per actie, ook als je meerdere pagina's controleert: dan geldt de pauze ook
 * tussen pagina's.
 */
export function maakControle(hulp: LtHulp = {}) {
  const doeFetch = hulp.fetch ?? fetch
  const wacht = hulp.wacht ?? slaap
  const env = hulp.env ?? (process.env as LtOmgeving)
  const termen = hulp.termen ?? UITZONDERINGEN
  const inst = ltInstellingen(env)
  let volgendeNa = 0

  async function verzoek(stuk: string): Promise<unknown> {
    const nu = Date.now()
    if (volgendeNa > nu) await wacht(volgendeNa - nu)
    const body = new URLSearchParams({ text: stuk, language: 'nl' })
    if (inst.gebruiker && inst.sleutel) {
      body.set('username', inst.gebruiker)
      body.set('apiKey', inst.sleutel)
    }
    let res: Response
    try {
      res = await doeFetch(`${inst.basis}/v2/check`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
        body: body.toString(),
        cache: 'no-store',
        signal: AbortSignal.timeout(20000),
      })
    } catch {
      throw new NalezenFout('LanguageTool gaf geen antwoord. Probeer het zo opnieuw.')
    } finally {
      volgendeNa = Date.now() + pauzeNa(verzendGrootte(stuk), inst.betaald)
    }
    if (res.status === 429) throw new NalezenFout('LanguageTool vraagt om even te wachten (te veel verzoeken). Probeer het over een minuut opnieuw.')
    if (res.status === 413) throw new NalezenFout('De tekst was te groot voor LanguageTool.')
    if (res.status === 401 || res.status === 403) throw new NalezenFout('LanguageTool weigerde de sleutel. Kijk LANGUAGETOOL_USERNAME en LANGUAGETOOL_API_KEY na.')
    if (!res.ok) throw new NalezenFout(`LanguageTool gaf een fout (HTTP ${res.status}).`)
    try {
      return await res.json()
    } catch {
      throw new NalezenFout('LanguageTool gaf een antwoord dat we niet begrijpen.')
    }
  }

  /** Controleert één tekst, in stukken. De plaats van elke fout is binnen het stuk; de context zegt waar. */
  async function controleer(tekst: string): Promise<WebsiteSpellingFout[]> {
    const fouten: WebsiteSpellingFout[] = []
    for (const stuk of knipTekst(tekst)) {
      if (!stuk.tekst.trim()) continue
      const matches = leesLtAntwoord(await verzoek(stuk.tekst))
      fouten.push(...naarSpellingFouten(stuk.tekst, matches, termen))
    }
    return fouten
  }

  return { controleer, betaald: inst.betaald }
}
