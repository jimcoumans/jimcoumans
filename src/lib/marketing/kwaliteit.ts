import { and, desc, gte, inArray, isNull, sql } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '@/db'
import { websitePageQuality, websitePageSpelling, websitePages, type WebsiteSpellingFout } from '@/db/schema'
import { NalezenFout } from './nalezen-regels'
import { vraagWebsite } from './nalezen'
import { MAX_SELECTIE, leesData, leesKwaliteitAntwoord, planKwaliteit, type KwaliteitRij } from './kwaliteit-regels'
import { maakControle, type LtHulp } from './languagetool'
import { magMarketing } from './registers'

/* -------------------------------------------------------------------------
   Kwaliteit van jamesrobinson.nl: alles wat netwerk of database raakt. De
   regels zelf staan in kwaliteit-regels.ts en zijn daar zonder netwerk en
   database getest.
   ------------------------------------------------------------------------- */

type Gebruiker = { id: string; role: string }

/* ------------------------------- Ophalen ------------------------------- */

export type KwaliteitUitslag = { metingen: number; nieuw: number; onbekend: string[]; overgeslagen: string[] }

/**
 * Haalt de scores op bij de website (GET ${WEBSITE_URL}/api/kwaliteit) en
 * schrijft per bekende pagina een meting. Dezelfde berekening twee keer
 * ophalen geeft geen tweede regel (uniek op pagina en moment).
 */
export async function haalEnBewaarKwaliteit(): Promise<KwaliteitUitslag> {
  const { berekend, metingen, overgeslagen } = leesKwaliteitAntwoord(await vraagWebsite('/api/kwaliteit', 20000))
  const paginas = await db.select({ id: websitePages.id, path: websitePages.path }).from(websitePages)
  const { regels, onbekend } = planKwaliteit(paginas, metingen, berekend)
  let nieuw = 0
  for (let i = 0; i < regels.length; i += 200) {
    const gezet = await db
      .insert(websitePageQuality)
      .values(regels.slice(i, i + 200))
      .onConflictDoNothing({ target: [websitePageQuality.pageId, websitePageQuality.measuredAt] })
      .returning({ id: websitePageQuality.id })
    nieuw += gezet.length
  }
  return { metingen: regels.length, nieuw, onbekend, overgeslagen }
}

const tekstSchema = z.object({ ok: z.literal(true), tekst: z.string() })

/** De lopende tekst van één pagina: GET ${WEBSITE_URL}/api/kwaliteit?pad=…&tekst=1. */
export async function haalTekst(pad: string): Promise<string> {
  const r = tekstSchema.safeParse(await vraagWebsite(`/api/kwaliteit?${new URLSearchParams({ pad, tekst: '1' })}`))
  if (!r.success) throw new NalezenFout(`De website gaf voor ${pad} geen tekst die we begrijpen.`)
  return r.data.tekst
}

/* ------------------------------- Spelling ------------------------------- */

/** Hoe lang één klik mag duren. Netlify breekt een functie na 26 seconden af. */
const TIJD = 19_000

/**
 * Controleert de spelling van een of meer pagina's (hooguit MAX_SELECTIE) en
 * bewaart per pagina de fouten. Bij meer pagina's tegelijk slaan we wat het
 * afgelopen uur al gecontroleerd is over, zodat nog eens klikken met dezelfde
 * selectie verdergaat waar het bleef. Loopt de tijd op, dan stoppen we netjes
 * na de pagina die bezig is.
 */
export async function controleerSpelling(
  ids: string[],
  door: Gebruiker,
  opties: { overslaanRecent?: boolean; hulp?: LtHulp; tekst?: (pad: string) => Promise<string>; tijd?: number } = {},
): Promise<{ gecontroleerd: number; fouten: number; recent: number; open: number }> {
  if (!magMarketing(door.role, 'bewerken')) throw new NalezenFout('Alleen het team kan de spelling laten controleren.')
  const uniek = [...new Set(ids.filter(Boolean))]
  if (!uniek.length) throw new NalezenFout('Kies eerst een of meer pagina’s.')
  if (uniek.length > MAX_SELECTIE) throw new NalezenFout(`Kies hooguit ${MAX_SELECTIE} pagina’s per keer.`)
  const paginas = await db
    .select({ id: websitePages.id, path: websitePages.path })
    .from(websitePages)
    .where(and(inArray(websitePages.id, uniek), isNull(websitePages.removedAt)))
  if (paginas.length !== uniek.length) throw new NalezenFout('Een van de pagina’s staat niet meer op de site. Herlaad de lijst.')

  let teDoen = paginas
  let recent = 0
  if (opties.overslaanRecent) {
    const kort = await db
      .selectDistinct({ pageId: websitePageSpelling.pageId })
      .from(websitePageSpelling)
      .where(and(inArray(websitePageSpelling.pageId, uniek), gte(websitePageSpelling.checkedAt, new Date(Date.now() - 60 * 60 * 1000))))
    const al = new Set(kort.map((k) => k.pageId))
    teDoen = paginas.filter((p) => !al.has(p.id))
    recent = paginas.length - teDoen.length
  }

  const start = Date.now()
  const tijd = opties.tijd ?? TIJD
  const controle = maakControle(opties.hulp)
  const haal = opties.tekst ?? haalTekst
  let gecontroleerd = 0
  let fouten = 0
  for (const p of teDoen) {
    // Een pagina kost al snel een paar seconden (tekst ophalen, LanguageTool, wachten).
    if (gecontroleerd > 0 && Date.now() - start > tijd) break
    const matches: WebsiteSpellingFout[] = await controle.controleer(await haal(p.path))
    await db.insert(websitePageSpelling).values({ pageId: p.id, matches, count: matches.length, checkedBy: door.id })
    gecontroleerd++
    fouten += matches.length
  }
  return { gecontroleerd, fouten, recent, open: teDoen.length - gecontroleerd }
}

/* --------------------------------- Lezen --------------------------------- */

/** Alle pagina's met hun laatste score en het aantal fouten bij de laatste spellingcontrole. */
export async function lijstKwaliteit(): Promise<(KwaliteitRij & { measuredAt: Date | null; checkedAt: Date | null })[]> {
  const [paginas, scores, spelling] = await Promise.all([
    db
      .select({
        id: websitePages.id,
        path: websitePages.path,
        title: websitePages.title,
        kind: websitePages.kind,
        section: websitePages.section,
        status: websitePages.status,
        removedAt: websitePages.removedAt,
      })
      .from(websitePages),
    db
      .selectDistinctOn([websitePageQuality.pageId], {
        pageId: websitePageQuality.pageId,
        score: websitePageQuality.score,
        data: websitePageQuality.data,
        measuredAt: websitePageQuality.measuredAt,
      })
      .from(websitePageQuality)
      .orderBy(websitePageQuality.pageId, desc(websitePageQuality.measuredAt)),
    db
      .selectDistinctOn([websitePageSpelling.pageId], {
        pageId: websitePageSpelling.pageId,
        count: websitePageSpelling.count,
        checkedAt: websitePageSpelling.checkedAt,
      })
      .from(websitePageSpelling)
      .orderBy(websitePageSpelling.pageId, desc(websitePageSpelling.checkedAt)),
  ])
  const score = new Map(scores.map((s) => [s.pageId, s]))
  const spel = new Map(spelling.map((s) => [s.pageId, s]))
  return paginas.map((p) => {
    const s = score.get(p.id)
    const c = spel.get(p.id)
    return {
      ...p,
      score: s?.score ?? null,
      data: s ? leesData(s.data) : null,
      measuredAt: s?.measuredAt ?? null,
      spelling: c?.count ?? null,
      checkedAt: c?.checkedAt ?? null,
    }
  })
}

/** De laatste metingen per pagina (nieuwste eerst), voor het verloop. */
export async function verloop(pageIds: string[], aantal = 6): Promise<Map<string, { score: number; measuredAt: Date }[]>> {
  const uit = new Map<string, { score: number; measuredAt: Date }[]>()
  if (!pageIds.length) return uit
  const m = db
    .select({
      pageId: websitePageQuality.pageId,
      score: websitePageQuality.score,
      measuredAt: websitePageQuality.measuredAt,
      nr: sql<number>`row_number() over (partition by ${websitePageQuality.pageId} order by ${websitePageQuality.measuredAt} desc)`.as('nr'),
    })
    .from(websitePageQuality)
    .where(inArray(websitePageQuality.pageId, pageIds))
    .as('m')
  const rijen = await db
    .select({ pageId: m.pageId, score: m.score, measuredAt: m.measuredAt })
    .from(m)
    .where(sql`${m.nr} <= ${aantal}`)
    .orderBy(desc(m.measuredAt))
  for (const r of rijen) {
    const l = uit.get(r.pageId) ?? []
    l.push({ score: r.score, measuredAt: r.measuredAt })
    uit.set(r.pageId, l)
  }
  return uit
}

/** De fouten van de laatste spellingcontrole van deze pagina's. */
export async function spellingFouten(pageIds: string[]): Promise<Map<string, WebsiteSpellingFout[]>> {
  if (!pageIds.length) return new Map()
  const rijen = await db
    .selectDistinctOn([websitePageSpelling.pageId], { pageId: websitePageSpelling.pageId, matches: websitePageSpelling.matches })
    .from(websitePageSpelling)
    .where(inArray(websitePageSpelling.pageId, pageIds))
    .orderBy(websitePageSpelling.pageId, desc(websitePageSpelling.checkedAt))
  return new Map(rijen.map((r) => [r.pageId, r.matches]))
}
