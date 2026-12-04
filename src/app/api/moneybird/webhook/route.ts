import { NextResponse, type NextRequest } from 'next/server'
import { leesMelding, sleutelKlopt } from '@/lib/moneybird/automatisch'
import { verwerkMoneybirdContact } from '@/lib/moneybird/koppelen-db'
import { vergeet } from '@/lib/cache'

export const dynamic = 'force-dynamic'
export const maxDuration = 20

const antwoord = (status: number, tekst: string) =>
  NextResponse.json({ tekst }, { status, headers: { 'cache-control': 'no-store' } })

/**
 * Moneybird meldt hier een nieuw of gewijzigd contact.
 *
 * Wat in de melding staat, gebruikt het portaal niet: het haalt het contact
 * zelf op bij Moneybird. Een fout bij het verwerken geeft toch 200, zodat
 * Moneybird de webhook niet uitzet; de nachtrun haalt het dan in.
 */
export async function POST(req: NextRequest) {
  if (!sleutelKlopt(req.nextUrl.searchParams.get('sleutel'))) return antwoord(401, 'Onbekende afzender.')

  let body: unknown = null
  try {
    body = await req.json()
  } catch {
    // Een testmelding zonder inhoud: gewoon bevestigen.
  }
  const melding = leesMelding(body)
  if (!melding) return antwoord(200, 'Niets te doen.')
  if (melding.administratie !== process.env.MONEYBIRD_ADMINISTRATION_ID) return antwoord(200, 'Andere administratie.')

  try {
    const uitkomst = await verwerkMoneybirdContact(melding.contactId)
    vergeet()
    return antwoord(200, uitkomst)
  } catch (error) {
    console.error('[moneybird-webhook] verwerken mislukt', error instanceof Error ? `${error.name} ${error.message}` : '')
    return antwoord(200, 'Later opnieuw.')
  }
}
