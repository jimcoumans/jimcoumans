import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm'
import { db } from '@/db'
import { users, websitePageEvents, websitePages } from '@/db/schema'
import { contentAkkoord } from '../publiek/content'
import {
  MAX_PRAKTIJK,
  NalezenFout,
  leesPaginasAntwoord,
  naarAkkoordLijst,
  naarPraktijkLijst,
  planSync,
  statusVelden,
  vraagtBeoordelaar,
  type AkkoordPagina,
  type PraktijkPagina,
  type ReviewStatus,
  type SitePagina,
  voegAkkoordSamen,
} from './nalezen-regels'
import { magMarketing } from './registers'

/* -------------------------------------------------------------------------
   Nalezen van jamesrobinson.nl: alles wat de database raakt. De regels zelf
   staan in nalezen-regels.ts en zijn daar zonder database getest.
   ------------------------------------------------------------------------- */

type Gebruiker = { id: string; role: string }

/* ------------------------------- Ophalen ------------------------------- */

/**
 * Vraagt de website iets via zijn API (GET ${WEBSITE_URL}<pad>), met dezelfde
 * sleutel als de openbare API (PUBLIEK_API_TOKEN). Geeft de JSON terug, of
 * een NalezenFout met een melding die iemand begrijpt.
 */
export async function vraagWebsite(pad: string, timeout = 15000): Promise<unknown> {
  const basis = process.env.WEBSITE_URL?.trim().replace(/\/+$/, '')
  const sleutel = process.env.PUBLIEK_API_TOKEN
  if (!basis) throw new NalezenFout('WEBSITE_URL is niet ingesteld. Zet hem in Netlify, bijvoorbeeld https://jamesrobinson.nl.')
  if (!sleutel) throw new NalezenFout('PUBLIEK_API_TOKEN is niet ingesteld. Zonder die sleutel geeft de website niets.')
  let res: Response
  try {
    res = await fetch(`${basis}${pad}`, {
      headers: { authorization: `Bearer ${sleutel}`, accept: 'application/json' },
      cache: 'no-store',
      signal: AbortSignal.timeout(timeout),
    })
  } catch {
    throw new NalezenFout('De website gaf geen antwoord. Er is niets gewijzigd; probeer het zo opnieuw.')
  }
  if (res.status === 401) throw new NalezenFout('De website weigerde de sleutel. Staat PUBLIEK_API_TOKEN bij het portaal en de website gelijk?')
  if (res.status === 404) throw new NalezenFout(`De website kent ${pad.split('?')[0]} niet (HTTP 404). Er is niets gewijzigd.`)
  if (!res.ok) throw new NalezenFout(`De website gaf een fout (HTTP ${res.status}). Er is niets gewijzigd.`)
  try {
    return await res.json()
  } catch {
    throw new NalezenFout('De website gaf een antwoord dat we niet begrijpen. Er is niets gewijzigd.')
  }
}

/** Vraagt de website welke pagina's er zijn: GET ${WEBSITE_URL}/api/paginas. */
export async function haalPaginasVanSite(): Promise<{ paginas: SitePagina[]; overgeslagen: string[] }> {
  return leesPaginasAntwoord(await vraagWebsite('/api/paginas'))
}

export type SyncUitslag = { totaal: number; nieuw: number; terug: number; weg: number; overgeslagen: string[] }

/** Zet wat de site meldt in de database. Status en notities blijven altijd staan. */
export async function synchroniseer(gemeld: SitePagina[], nu = new Date()): Promise<Omit<SyncUitslag, 'overgeslagen'>> {
  return db.transaction(async (tx) => {
    const bestaand = await tx.select({ id: websitePages.id, path: websitePages.path, removedAt: websitePages.removedAt }).from(websitePages)
    const plan = planSync(bestaand, gemeld, nu)
    // In stukken, zodat een grote site niet tegen de grens van het aantal parameters loopt.
    for (let i = 0; i < plan.gemeld.length; i += 500) {
      await tx
        .insert(websitePages)
        .values(plan.gemeld.slice(i, i + 500))
        .onConflictDoUpdate({
          target: websitePages.path,
          set: {
            title: sql`excluded.title`,
            kind: sql`excluded.kind`,
            section: sql`excluded.section`,
            lastSeenAt: sql`excluded.last_seen_at`,
            removedAt: sql`NULL`,
            updatedAt: nu,
          },
        })
    }
    if (plan.weg.length) {
      await tx
        .update(websitePages)
        .set({ removedAt: nu, updatedAt: nu })
        .where(inArray(websitePages.id, plan.weg.map((w) => w.id)))
    }
    return { totaal: plan.gemeld.length, nieuw: plan.nieuw.length, terug: plan.terug.length, weg: plan.weg.length }
  })
}

/* ---------------------------- Status wijzigen ---------------------------- */

/**
 * Zet de status en/of de notities van een of meer pagina's, met per gewijzigde
 * pagina een regel in het logboek. Geeft terug of er een status veranderde,
 * zodat de aanroeper de website kan seinen.
 */
export async function wijzigPaginas(ids: string[], wijziging: { status?: ReviewStatus; notes?: string | null }, door: Gebruiker, nu = new Date()): Promise<{ gewijzigd: number; statusGewijzigd: boolean }> {
  if (!magMarketing(door.role, 'bewerken')) throw new NalezenFout('Alleen het team kan pagina’s nalezen.')
  const uniek = [...new Set(ids.filter(Boolean))]
  if (!uniek.length) throw new NalezenFout('Kies eerst een of meer pagina’s.')
  return db.transaction(async (tx) => {
    const huidig = await tx.select().from(websitePages).where(inArray(websitePages.id, uniek))
    if (huidig.length !== uniek.length) throw new NalezenFout('Een van de pagina’s bestaat niet meer. Herlaad de lijst.')
    // Pagina's met dezelfde nieuwe waarden gaan in één update: bij "selectie
    // akkoord" zijn dat er tientallen, en een query per pagina telt op.
    const groepen = new Map<string, { velden: ReturnType<typeof statusVelden>; notes: string | null; ids: string[] }>()
    const regels: (typeof websitePageEvents.$inferInsert)[] = []
    let statusGewijzigd = false
    for (const p of huidig) {
      const naar = wijziging.status ?? p.status
      const notes = wijziging.notes === undefined ? p.notes : wijziging.notes?.trim() || null
      if (naar === p.status && notes === p.notes) continue
      if (vraagtBeoordelaar(p.status, naar) && !magMarketing(door.role, 'beoordelen')) {
        throw new NalezenFout(naar === 'akkoord' ? 'Alleen een beheerder geeft akkoord.' : 'Alleen een beheerder trekt een akkoord in.')
      }
      const velden = statusVelden(p, naar, door.id, nu)
      const sleutel = JSON.stringify([velden, notes])
      const g = groepen.get(sleutel) ?? { velden, notes, ids: [] }
      g.ids.push(p.id)
      groepen.set(sleutel, g)
      regels.push({ pageId: p.id, status: naar, notes, userId: door.id, createdAt: nu })
      if (naar !== p.status) statusGewijzigd = true
    }
    for (const g of groepen.values()) {
      await tx.update(websitePages).set({ ...g.velden, notes: g.notes, updatedAt: nu }).where(inArray(websitePages.id, g.ids))
    }
    if (regels.length) await tx.insert(websitePageEvents).values(regels)
    return { gewijzigd: regels.length, statusGewijzigd }
  })
}

/* --------------------------------- Lezen --------------------------------- */

export async function lijstWebsitePaginas() {
  return db
    .select({
      id: websitePages.id,
      path: websitePages.path,
      title: websitePages.title,
      kind: websitePages.kind,
      section: websitePages.section,
      status: websitePages.status,
      notes: websitePages.notes,
      practiceText: websitePages.practiceText,
      practiceUpdatedAt: websitePages.practiceUpdatedAt,
      approvedAt: websitePages.approvedAt,
      approvedBy: websitePages.approvedBy,
      door: sql<string | null>`coalesce(${users.name}, ${users.email})`,
      lastSeenAt: websitePages.lastSeenAt,
      removedAt: websitePages.removedAt,
      updatedAt: websitePages.updatedAt,
    })
    .from(websitePages)
    .leftJoin(users, eq(users.id, websitePages.approvedBy))
    .orderBy(asc(websitePages.path))
}

/** Het logboek van deze pagina's, nieuwste eerst. Eén query voor alle zichtbare regels. */
export async function logboek(pageIds: string[]) {
  if (!pageIds.length) return []
  return db
    .select({
      id: websitePageEvents.id,
      pageId: websitePageEvents.pageId,
      status: websitePageEvents.status,
      notes: websitePageEvents.notes,
      practiceText: websitePageEvents.practiceText,
      createdAt: websitePageEvents.createdAt,
      door: sql<string | null>`coalesce(${users.name}, ${users.email})`,
    })
    .from(websitePageEvents)
    .leftJoin(users, eq(users.id, websitePageEvents.userId))
    .where(inArray(websitePageEvents.pageId, pageIds))
    .orderBy(desc(websitePageEvents.createdAt))
}

/**
 * Voor de openbare API: wat akkoord is en nog op de site staat. Sinds het
 * contentmodel (fase 0) ook de paden met een goedgekeurde nl-versie in de
 * contentmodule. Staat een pad in allebei, dan telt het akkoord uit Nalezen.
 */
export async function akkoordVoorSite(): Promise<AkkoordPagina[]> {
  const [uitNalezen, uitContent] = await Promise.all([akkoordUitNalezen(), contentAkkoord()])
  return voegAkkoordSamen(uitNalezen, uitContent)
}

async function akkoordUitNalezen(): Promise<AkkoordPagina[]> {
  const rijen = await db
    .select({
      path: websitePages.path,
      status: websitePages.status,
      approvedAt: websitePages.approvedAt,
      removedAt: websitePages.removedAt,
      door: users.name,
    })
    .from(websitePages)
    .leftJoin(users, eq(users.id, websitePages.approvedBy))
    .where(and(eq(websitePages.status, 'akkoord'), isNull(websitePages.removedAt)))
  return naarAkkoordLijst(rijen)
}

/* ----------------------------- Uit de praktijk ----------------------------- */

/**
 * Zet het praktijkvoorbeeld van één pagina: een eigen voorbeeld of metafoor
 * dat de site als blok op de pagina toont. Leeg haalt het blok weg. Apart van
 * de notities, want die zijn feedback voor de redactie en gaan nooit naar de
 * site. Elke wijziging krijgt een regel in het logboek. Geeft terug of er iets
 * veranderde, zodat de aanroeper de website kan seinen.
 */
export async function wijzigPraktijk(id: string, tekst: string, door: Gebruiker, nu = new Date()): Promise<boolean> {
  if (!magMarketing(door.role, 'bewerken')) throw new NalezenFout('Alleen het team kan een voorbeeld uit de praktijk schrijven.')
  const nieuw = tekst.replace(/\r\n/g, '\n').trim() || null
  if (nieuw && nieuw.length > MAX_PRAKTIJK) throw new NalezenFout(`Het voorbeeld is te lang (hooguit ${MAX_PRAKTIJK} tekens).`)
  return db.transaction(async (tx) => {
    const [p] = await tx.select().from(websitePages).where(eq(websitePages.id, id)).for('update').limit(1)
    if (!p) throw new NalezenFout('Deze pagina bestaat niet meer. Herlaad de lijst.')
    if ((p.practiceText ?? null) === nieuw) return false
    await tx
      .update(websitePages)
      .set({ practiceText: nieuw, practiceBy: door.id, practiceUpdatedAt: nu, updatedAt: nu })
      .where(eq(websitePages.id, p.id))
    // Status en notities blijven wat ze waren; de regel zegt alleen dat het voorbeeld veranderde.
    await tx.insert(websitePageEvents).values({ pageId: p.id, status: p.status, notes: p.notes, practiceText: nieuw ?? '', userId: door.id, createdAt: nu })
    return true
  })
}

/** Voor de openbare API: de praktijkvoorbeelden van pagina's die nog op de site staan. */
export async function praktijkVoorSite(): Promise<PraktijkPagina[]> {
  const rijen = await db
    .select({
      path: websitePages.path,
      practiceText: websitePages.practiceText,
      practiceUpdatedAt: websitePages.practiceUpdatedAt,
      removedAt: websitePages.removedAt,
      door: users.name,
    })
    .from(websitePages)
    .leftJoin(users, eq(users.id, websitePages.practiceBy))
    .where(and(isNull(websitePages.removedAt), sql`length(trim(${websitePages.practiceText})) > 0`))
  return naarPraktijkLijst(rijen)
}
