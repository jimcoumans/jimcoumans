import { timingSafeEqual } from 'node:crypto'

/**
 * De deur voor alles wat de website naar het portaal schrijft: sollicitaties
 * en aanvragen. Eén geheim (SOLLICITATIE_SECRET), alleen bij het portaal en
 * aan de serverkant van de website; het komt nooit in de HTML van de site.
 *
 * - Zonder geheim (of met een te kort geheim) gaat de deur op slot, niet
 *   open. Een endpoint dat zonder sleutel werkt "omdat hij nog niet is
 *   ingesteld" is een open deur die niemand meer dichtdoet.
 * - `Authorization: Bearer <geheim>` werkt altijd. `?sleutel=<geheim>` alleen
 *   waar een webhook geen kop kan meesturen (de oude Elementor-sollicitatie).
 */
export function websiteMagSchrijven(request: Request, opties: { ookInUrl?: boolean } = {}): boolean {
  const geheim = process.env.SOLLICITATIE_SECRET
  if (!geheim || geheim.length < 16) return false

  const header = request.headers.get('authorization')
  if (header?.startsWith('Bearer ') && safeCompare(header.slice(7), geheim)) return true

  if (!opties.ookInUrl) return false
  const sleutel = new URL(request.url).searchParams.get('sleutel')
  return sleutel !== null && safeCompare(sleutel, geheim)
}

/** Vergelijkt in vaste tijd. Hier en niet uit auth.ts, zodat dit zonder database te testen is. */
function safeCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a)
  const bufB = Buffer.from(b)
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB)
}
