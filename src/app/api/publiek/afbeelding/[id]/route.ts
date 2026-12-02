import { and, eq, ne } from 'drizzle-orm'
import { db } from '@/db'
import { marketingAssets, marketingClients } from '@/db/schema'
import { haal } from '@/lib/bestandsopslag'
import { getBestand } from '@/lib/merkkluis'

/**
 * Het logo van een referentieklant, openbaar en zonder sleutel: de site
 * toont het als <img>. Alleen een logo dat bij een klant hoort die
 * toestemming gaf (granted), en waarvan de beeldrechten niet geweigerd zijn.
 * Al het andere is 404, ook als het bestand bestaat: zo verraadt dit adres
 * niets over wat er verder in het portaal staat.
 *
 * Staat het logo in de merkkluis (storage_reference is daar een id van), dan
 * komen de bytes hier. Is het een https-link, dan sturen we door.
 */
const NIET = () => new Response('Niet gevonden', { status: 404, headers: { 'Cache-Control': 'public, max-age=300' } })

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NIET()
  const [rij] = await db
    .select({ ref: marketingAssets.storageReference })
    .from(marketingAssets)
    .innerJoin(marketingClients, eq(marketingClients.logoAssetId, marketingAssets.id))
    .where(and(eq(marketingAssets.id, id), eq(marketingClients.publicPermissionStatus, 'granted'), eq(marketingClients.demo, false), ne(marketingAssets.rightsStatus, 'denied')))
    .limit(1)
  if (!rij) return NIET()
  // Een uur in de cache: trekt een klant zijn toestemming in, dan is het logo binnen het uur weg.
  const cache = 'public, max-age=3600, stale-while-revalidate=86400'
  const ref = rij.ref.trim()
  if (/^https:\/\//i.test(ref)) return new Response(null, { status: 302, headers: { Location: ref, 'Cache-Control': cache } })
  if (!/^[0-9a-f-]{36}$/i.test(ref)) return NIET()
  const bestand = await getBestand(ref)
  if (!bestand) return NIET()
  const data = await haal(bestand.storageKey)
  if (!data || !data.contentType.startsWith('image/')) return NIET()
  const headers = new Headers({
    'Content-Type': data.contentType,
    'Content-Length': String(data.data.byteLength),
    'Cache-Control': cache,
    'X-Content-Type-Options': 'nosniff',
  })
  // Een SVG kan script bevatten: nooit laten draaien op ons domein.
  if (data.contentType === 'image/svg+xml') headers.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox")
  return new Response(new Uint8Array(data.data), { headers })
}
