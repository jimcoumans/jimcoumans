import { randomUUID } from 'node:crypto'
import { NextResponse } from 'next/server'
import { websiteMagSchrijven } from '@/lib/publiek/ingang'
import { SleutelFout, startAanvraag, vulAanvraagAan } from '@/lib/marketing/aanvragen'
import { AanvraagFout, TeDrukFout, leesAanvulling, leesStart, maakSleutel } from '@/lib/marketing/aanvragen-regels'

/**
 * Aanvragen vanaf jamesrobinson.nl ("Past het bij ons?" en Intelligence).
 *
 * De bezoeker praat nooit rechtstreeks met dit adres. De site ontvangt het
 * formulier op zijn eigen server en stuurt het door, met SOLLICITATIE_SECRET
 * als `Authorization: Bearer`. Dat geheim komt nooit in de HTML van de site.
 *
 * POST  { soort, email, bron?, utm? }            → { ok: true, id, sleutel }
 * PATCH { id, sleutel, antwoorden, stap, afgerond? } → { ok: true, afgerond }
 *
 * De sleutel uit POST bewaart de site (server-side, bijvoorbeeld in een
 * cookie die alleen zijn server leest) en stuurt hem mee bij elke PATCH. Hier
 * staat alleen een hash van de sleutel.
 *
 * Net als bij de sollicitatie: geen details in de foutmeldingen, en een
 * gevuld lokvakje (`website` in de POST) krijgt een keurig antwoord zonder
 * dat er iets wordt opgeslagen.
 */

export const dynamic = 'force-dynamic'
export const maxDuration = 26

/** Groter dan dit is geen aanvraag. Antwoorden zijn hooguit 20 KB, plus wat eromheen. */
const MAX_BODY = 64 * 1024

async function leesJson(request: Request): Promise<unknown> {
  const type = (request.headers.get('content-type') ?? '').toLowerCase()
  if (!type.includes('application/json')) throw new AanvraagFout('Stuur JSON.')
  const tekst = await request.text()
  if (Buffer.byteLength(tekst, 'utf8') > MAX_BODY) throw new AanvraagFout('De aanvraag is te groot.')
  try {
    return JSON.parse(tekst)
  } catch {
    throw new AanvraagFout('Onleesbare JSON.')
  }
}

const geenToegang = () => NextResponse.json({ ok: false, error: 'Geen toegang' }, { status: 401 })

export async function POST(request: Request) {
  if (!websiteMagSchrijven(request)) return geenToegang()
  try {
    const start = leesStart(await leesJson(request))
    if (start.lijktBot) {
      // Doen alsof: hetzelfde antwoord, niets opgeslagen.
      console.log('[aanvraag] lokvakje gevuld, genegeerd.')
      return NextResponse.json({ ok: true, id: randomUUID(), sleutel: maakSleutel() })
    }
    const uitslag = await startAanvraag(start)
    console.log(`[aanvraag] ${uitslag.hergebruikt ? 'open aanvraag hervat' : 'nieuwe aanvraag gestart'} (${start.soort}).`)
    return NextResponse.json({ ok: true, id: uitslag.id, sleutel: uitslag.sleutel })
  } catch (fout) {
    return foutAntwoord(fout)
  }
}

export async function PATCH(request: Request) {
  if (!websiteMagSchrijven(request)) return geenToegang()
  try {
    const aanvulling = leesAanvulling(await leesJson(request))
    const { afgerond } = await vulAanvraagAan(aanvulling)
    return NextResponse.json({ ok: true, afgerond })
  } catch (fout) {
    return foutAntwoord(fout)
  }
}

function foutAntwoord(fout: unknown) {
  if (fout instanceof SleutelFout) {
    // Verkeerde sleutel en onbekend id krijgen hetzelfde antwoord.
    return NextResponse.json({ ok: false, error: 'Geen toegang tot deze aanvraag' }, { status: 403 })
  }
  if (fout instanceof TeDrukFout) {
    console.warn(`[aanvraag] geweigerd: ${fout.message}`)
    return NextResponse.json({ ok: false, error: 'Te veel aanvragen, probeer het later opnieuw' }, { status: 429 })
  }
  if (fout instanceof AanvraagFout) {
    // De reden wel teruggeven: de site moet zijn eigen fout kunnen zien,
    // en er staat niets in wat iets over de opgeslagen gegevens zegt.
    console.warn(`[aanvraag] geweigerd: ${fout.message}`)
    return NextResponse.json({ ok: false, error: fout.message }, { status: 422 })
  }
  console.error('[aanvraag] onverwachte fout:', fout)
  return NextResponse.json({ ok: false, error: 'Er ging iets mis' }, { status: 500 })
}

/** Een GET levert niets op, ook met de juiste sleutel. */
export async function GET() {
  return NextResponse.json({ ok: false, error: 'Gebruik POST of PATCH' }, { status: 405 })
}
