import { and, eq, inArray, isNull, sql } from 'drizzle-orm'
import { db } from '@/db'
import {
  marketingClients,
  marketingContentBlocks,
  marketingContentClientLinks,
  marketingContentItems,
  marketingContentRelations,
  marketingContentRevisions,
  users,
} from '@/db/schema'
import { RELATIES, RELATIE_SOORTEN, leesImport, naarOpslag, planImport, zoekDoel, type ImportFout, type ImportItem, type ImportStap } from './contentmodel'
import { MarketingFout, magMarketing } from './registers'
import { veldenVan, type Paginasoort } from './velden'

/* -------------------------------------------------------------------------
   De eenmalige import van de site (npm run export:portaal in de site geeft
   export/portaal/<soort>.json). Alleen een beheerder.

   Nooit overschrijven: een item wordt alleen ingevoegd als (soort, slug)
   nog niet bestaat, ook niet gearchiveerd. Het komt binnen als Nederlandse
   versie in concept of in review, nooit goedgekeurd: akkoord geeft daarna de
   eigenaar of een beheerder. Klanten worden alleen op naam gekoppeld als ze
   al bestaan; er wordt nooit een klant aangemaakt of gewijzigd. Relaties
   (tool bij dienst, ...) worden bewaard zoals de site ze noemt en gekoppeld
   zodra het doel bestaat, ook als dat pas bij een latere import binnenkomt.
   ------------------------------------------------------------------------- */

type Rol = string | null | undefined
export type ImportBestand = { naam: string; tekst: string }
export type ImportStatus = 'draft' | 'in_review'

export type ImportVoorvertoning = {
  nieuw: number
  overgeslagen: number
  perSoort: { soort: string; nieuw: number; overgeslagen: number }[]
  /** Overgeslagen items met de reden, en items die niet te lezen waren. */
  redenen: { plek: string; reden: string }[]
  eigenaren: { gevonden: number; onbekend: string[] }
  klanten: { gevonden: string[]; onbekend: string[] }
  onbekendeVelden: { soort: string; veld: string; aantal: number }[]
}

export type ImportUitslag = ImportVoorvertoning & { ingevoegd: number; relatiesGekoppeld: number }

function lees(bestanden: ImportBestand[]): { items: ImportItem[]; fouten: ImportFout[] } {
  const items: ImportItem[] = [], fouten: ImportFout[] = []
  for (const b of bestanden) {
    let ruw: unknown
    try {
      ruw = JSON.parse(b.tekst)
    } catch {
      fouten.push({ plek: b.naam, reden: 'Geen geldige JSON.' })
      continue
    }
    const r = leesImport(ruw, b.naam)
    items.push(...r.items)
    fouten.push(...r.fouten)
  }
  return { items, fouten }
}

async function bestaande() {
  return db
    .select({ soort: marketingContentItems.contentKind, slug: sql<string>`${marketingContentItems.slug}` })
    .from(marketingContentItems)
    .where(and(eq(marketingContentItems.language, 'nl'), sql`${marketingContentItems.slug} IS NOT NULL`))
}

const naamSleutel = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ')

async function context(items: ImportItem[]) {
  const mails = [...new Set(items.map((i) => i.eigenaar).filter((m): m is string => !!m))]
  const team = mails.length
    ? await db.select({ id: users.id, email: users.email, role: users.role }).from(users).where(inArray(sql`lower(${users.email})`, mails))
    : []
  const eigenaar = new Map(team.filter((u) => u.role === 'staff' || u.role === 'admin').map((u) => [u.email.toLowerCase(), u.id]))
  const klanten = await db.select({ id: marketingClients.id, name: marketingClients.name }).from(marketingClients)
  const klant = new Map(klanten.map((k) => [naamSleutel(k.name), k.id]))
  return { eigenaar, klant }
}

function vat(plan: ImportStap[], fouten: ImportFout[], ctx: Awaited<ReturnType<typeof context>>): ImportVoorvertoning {
  const nieuw = plan.filter((s) => s.actie === 'nieuw')
  const soorten = [...new Set(plan.map((s) => s.item.soort))]
  const onbekendeVelden = new Map<string, number>()
  for (const s of nieuw) for (const v of s.item.onbekendeVelden) onbekendeVelden.set(`${s.item.soort}|${v}`, (onbekendeVelden.get(`${s.item.soort}|${v}`) ?? 0) + 1)
  const namen = [...new Set(nieuw.flatMap((s) => s.item.relaties.klanten))]
  return {
    nieuw: nieuw.length,
    overgeslagen: plan.length - nieuw.length,
    perSoort: soorten.map((soort) => ({ soort, nieuw: nieuw.filter((s) => s.item.soort === soort).length, overgeslagen: plan.filter((s) => s.item.soort === soort && s.actie === 'overslaan').length })),
    redenen: [...fouten, ...plan.filter((s) => s.actie === 'overslaan').map((s) => ({ plek: `${s.item.soort} ${s.item.slug}`, reden: s.reden ?? '' }))],
    eigenaren: {
      gevonden: nieuw.filter((s) => s.item.eigenaar && ctx.eigenaar.has(s.item.eigenaar)).length,
      onbekend: [...new Set(nieuw.map((s) => s.item.eigenaar).filter((m): m is string => !!m && !ctx.eigenaar.has(m)))],
    },
    klanten: { gevonden: namen.filter((n) => ctx.klant.has(naamSleutel(n))), onbekend: namen.filter((n) => !ctx.klant.has(naamSleutel(n))) },
    onbekendeVelden: [...onbekendeVelden.entries()].map(([k, aantal]) => ({ soort: k.split('|')[0]!, veld: k.split('|')[1]!, aantal })),
  }
}

/** Wat de import zou doen, zonder iets te schrijven. */
export async function bekijkImport(bestanden: ImportBestand[], user: { id: string; role: Rol }): Promise<ImportVoorvertoning> {
  if (!magMarketing(user.role, 'beheren')) throw new MarketingFout('Alleen een beheerder leest content in.')
  const { items, fouten } = lees(bestanden)
  return vat(planImport(items, await bestaande()), fouten, await context(items))
}

const IN_DELEN = <T,>(lijst: T[], n = 200): T[][] => Array.from({ length: Math.ceil(lijst.length / n) }, (_, i) => lijst.slice(i * n, i * n + n))

/** De import zelf. Draai je hem twee keer, dan gebeurt de tweede keer niets. */
export async function voerImportUit(bestanden: ImportBestand[], user: { id: string; role: Rol }, status: ImportStatus = 'draft'): Promise<ImportUitslag> {
  if (!magMarketing(user.role, 'beheren')) throw new MarketingFout('Alleen een beheerder leest content in.')
  const { items, fouten } = lees(bestanden)
  const ctx = await context(items)
  const uitslag = await db.transaction(async (tx) => {
    // Eén import tegelijk: anders kunnen twee gelijktijdige imports allebei denken dat een slug vrij is.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('marketing-content-import'))`)
    const al = await tx
      .select({ soort: marketingContentItems.contentKind, slug: sql<string>`${marketingContentItems.slug}` })
      .from(marketingContentItems)
      .where(and(eq(marketingContentItems.language, 'nl'), sql`${marketingContentItems.slug} IS NOT NULL`))
    const plan = planImport(items, al)
    const nieuw = plan.filter((s) => s.actie === 'nieuw').map((s) => s.item)
    for (const deel of IN_DELEN(nieuw)) {
      const ingevoegd = await tx
        .insert(marketingContentItems)
        .values(
          deel.map((i) => ({
            contentKind: i.soort,
            title: i.titel,
            slug: i.slug,
            path: i.pad,
            ownerId: (i.eigenaar && ctx.eigenaar.get(i.eigenaar)) || null,
            workflowStatus: status,
            language: 'nl' as const,
          })),
        )
        .returning({ id: marketingContentItems.id, soort: marketingContentItems.contentKind, slug: marketingContentItems.slug })
      const idVan = new Map(ingevoegd.map((r) => [`${r.soort}|${r.slug}`, r.id]))
      const blokken: (typeof marketingContentBlocks.$inferInsert)[] = []
      const revisies: (typeof marketingContentRevisions.$inferInsert)[] = []
      const klantLinks: (typeof marketingContentClientLinks.$inferInsert)[] = []
      const relaties: (typeof marketingContentRelations.$inferInsert)[] = []
      for (const i of deel) {
        const id = idVan.get(`${i.soort}|${i.slug}`)!
        const velden = veldenVan(i.soort as Paginasoort).map((v) => {
          const waarde = i.velden[v.sleutel] !== undefined ? naarOpslag(v, i.velden[v.sleutel]) : ''
          return { veld: v, waarde }
        })
        for (const { veld, waarde } of velden) blokken.push({ contentItemId: id, fieldKey: veld.sleutel, value: waarde || null, mode: 'override', updatedBy: user.id })
        const klantIds = [...new Set(i.relaties.klanten.map((n) => ctx.klant.get(naamSleutel(n))).filter((k): k is string => !!k))]
        for (const clientId of klantIds) klantLinks.push({ contentItemId: id, clientId })
        for (const r of RELATIES) for (const ref of new Set(i.relaties[r])) relaties.push({ contentItemId: id, relation: r, targetRef: ref })
        revisies.push({
          contentItemId: id,
          kind: status === 'in_review' ? 'review' : 'concept',
          language: 'nl',
          authorId: user.id,
          changeNote: 'Ingelezen uit de bestanden van de website.',
          snapshot: {
            titel: i.titel,
            soort: i.soort,
            taal: 'nl',
            slug: i.slug,
            pad: i.pad,
            context: { onderwerp: null, branche: null },
            velden: velden.map(({ veld, waarde }) => ({ sleutel: veld.sleutel, modus: 'override', eigen: waarde, effectief: waarde, herkomst: waarde ? 'eigen' : 'leeg' })),
            koppelingen: { subjectIds: [], industryIds: [], clientIds: klantIds },
            relaties: i.relaties,
          },
        })
      }
      for (const d of IN_DELEN(blokken, 1000)) await tx.insert(marketingContentBlocks).values(d)
      for (const d of IN_DELEN(revisies, 500)) await tx.insert(marketingContentRevisions).values(d)
      for (const d of IN_DELEN(klantLinks, 1000)) await tx.insert(marketingContentClientLinks).values(d).onConflictDoNothing()
      for (const d of IN_DELEN(relaties, 1000)) await tx.insert(marketingContentRelations).values(d).onConflictDoNothing()
    }
    return { plan, ingevoegd: nieuw.length }
  })
  const relatiesGekoppeld = await koppelRelaties()
  return { ...vat(uitslag.plan, fouten, ctx), ingevoegd: uitslag.ingevoegd, relatiesGekoppeld }
}

/**
 * Koppelt relaties waarvan het doel inmiddels bestaat. Vult alleen lege
 * koppelingen: een bestaande koppeling wordt nooit veranderd.
 */
export async function koppelRelaties(): Promise<number> {
  const open = await db.select().from(marketingContentRelations).where(isNull(marketingContentRelations.targetItemId))
  if (!open.length) return 0
  const kandidaten = await db
    .select({ id: marketingContentItems.id, kind: marketingContentItems.contentKind, slug: marketingContentItems.slug, path: marketingContentItems.path })
    .from(marketingContentItems)
    .where(and(eq(marketingContentItems.language, 'nl'), sql`${marketingContentItems.workflowStatus} <> 'archived'`))
  let n = 0
  for (const r of open) {
    const doel = zoekDoel(r.targetRef, kandidaten, RELATIE_SOORTEN[r.relation as keyof typeof RELATIE_SOORTEN] ?? [])
    if (!doel || doel.id === r.contentItemId) continue
    const bijgewerkt = await db
      .update(marketingContentRelations)
      .set({ targetItemId: doel.id })
      .where(and(eq(marketingContentRelations.id, r.id), isNull(marketingContentRelations.targetItemId)))
      .returning({ id: marketingContentRelations.id })
    n += bijgewerkt.length
  }
  return n
}
