import { eq } from 'drizzle-orm'
import { db } from '@/db'
import { organizations } from '@/db/schema'
import { getSessionUser } from '@/lib/auth'
import { getPortaal } from '@/lib/meekijken'
import { leesPortaalRetainerWallet } from '@/lib/retainer-wallet/laden'
import { werkzaamheden } from '@/lib/partnervoordeel-db'
import { periode, werkzaamhedenCsv } from '@/lib/werkzaamheden'
import { maakWerkzaamhedenPdf } from '@/lib/pdf/WerkzaamhedenPdf'
import { formatDate } from '@/lib/dates'

/* Netlify kapt een functie standaard na tien seconden af; ClickUp en de pdf samen kunnen daar dichtbij komen. */
export const maxDuration = 26

const maandNaam = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString('nl-NL', { month: 'long', year: 'numeric', timeZone: 'Europe/Amsterdam' })

/**
 * Het overzicht van werkzaamheden als pdf of csv. Een klant krijgt dat van
 * zijn eigen bedrijf; het team (ook als het meekijkt) dat van het bedrijf in
 * ?organizationId. Eerst het budget bijwerken uit ClickUp, zodat de laatste
 * afgeronde taken erin staan.
 */
export async function GET(request: Request) {
  const url = new URL(request.url)
  const portaal = await getPortaal()
  let organizationId: string | null = null
  if (portaal.status === 'ok') organizationId = portaal.organizationId
  const gevraagd = url.searchParams.get('organizationId')
  if (gevraagd && /^[0-9a-f-]{36}$/i.test(gevraagd)) {
    const user = await getSessionUser()
    if (user && (user.role === 'staff' || user.role === 'admin')) organizationId = gevraagd
  }
  if (!organizationId) return new Response('Geen toegang.', { status: 401 })

  const p = periode(url.searchParams.get('van'), url.searchParams.get('tot'))
  if (!p) return new Response('Kies een geldige periode.', { status: 400 })
  const formaat = url.searchParams.get('formaat') === 'csv' ? 'csv' : 'pdf'

  const [bedrijf] = await db.select({ naam: organizations.name, slug: organizations.slug }).from(organizations).where(eq(organizations.id, organizationId))
  if (!bedrijf) return new Response('Onbekend bedrijf.', { status: 404 })

  // Werkt de vastgelegde taken bij. Lukt ClickUp niet, dan het overzicht van wat er al vastligt.
  await leesPortaalRetainerWallet(organizationId).catch(() => null)
  const rijen = await werkzaamheden(organizationId, p.van, p.tot)
  const naamPeriode = p.van.slice(0, 7) === p.tot.slice(0, 7) ? maandNaam(p.van) : `${maandNaam(p.van)} tot en met ${maandNaam(p.tot)}`
  const bestand = `werkzaamheden-${bedrijf.slug}-${p.van.slice(0, 7)}-${p.tot.slice(0, 7)}`

  if (formaat === 'csv') {
    return new Response(werkzaamhedenCsv(rijen), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${bestand}.csv"`,
        'Cache-Control': 'private, no-store',
      },
    })
  }
  const niveaus = [...new Set(rijen.map((r) => r.niveauNaam).filter((n): n is string => !!n))]
  const pdf = await maakWerkzaamhedenPdf(
    { klant: bedrijf.naam, periode: naamPeriode, gemaakt: formatDate(new Date()), niveau: niveaus.length === 1 ? `${niveaus[0]}-Partner` : null },
    rijen,
  )
  return new Response(new Uint8Array(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${bestand}.pdf"`,
      'Cache-Control': 'private, no-store',
    },
  })
}
