import { and, eq, inArray, isNotNull, ne } from 'drizzle-orm'
import { db } from '@/db'
import {
  marketingAssets,
  marketingClients,
  marketingContentClientLinks,
  marketingContentIndustryLinks,
  marketingContentItems,
  marketingContentRelations,
  marketingContentRevisions,
  marketingContentSubjectLinks,
  marketingIndustries,
  marketingSubjects,
  users,
  type MarketingContentItem,
} from '@/db/schema'
import {
  RELATIES,
  heeftEigenPagina,
  isBewijs,
  isHelePagina,
  isVerouderd,
  kindsVoorSoort,
  soortVoorSite,
  uitOpslag,
  type ContentKind,
  type Relatie,
  type Soort,
  type Taal,
  type Veldwaarde,
} from '../marketing/contentmodel'
import { maakSlug } from '../marketing/registers'
import { soortVan, veldenVan, type Paginasoort } from '../marketing/velden'

/* -------------------------------------------------------------------------
   Goedgekeurde content voor de website (contract fase 0, 2 december 2026).

   De website toont de GOEDGEKEURDE versie, niet wat er nu in de editor staat:
   wie een goedgekeurde tekst weer bewerkt, maakt er een concept van, en dat
   concept hoort niet live. Daarom komt de tekst uit de goedgekeurde revisie.

   Per item en per taal een eigen goedgekeurde versie. Een vertaling is een
   eigen item dat naar zijn nl-bron wijst; naar buiten heeft hij het id, de
   slug, het pad en de relaties van die bron, zodat de site de talen van één
   item bij elkaar houdt.

   Bewijs (cases, reviews, FAQ's) van een klant zonder publicatietoestemming
   gaat er niet uit, net als bij de export. Verborgen velden ook niet, en
   klanten zonder toestemming staan nooit in de relaties.
   ------------------------------------------------------------------------- */

type Snapshot = { soort?: string; velden?: { sleutel: string; effectief: string; herkomst: string }[] }

export type Relaties = {
  diensten: string[]
  branches: string[]
  klanten: { naam: string; slug: string; logo: string | null }[]
  tools: string[]
  teamleden: string[]
  cases: string[]
}

export type PubliekeContent = {
  /** Het id van het Nederlandse item: gelijk in alle talen. */
  id: string
  soort: Soort
  slug: string
  /** Het Nederlandse pad; de site zet er /li, /de of /en voor. */
  pad: string
  taal: Taal
  titel: string
  velden: Record<string, Veldwaarde>
  relaties: Relaties
  /** Talen waarin dit item een goedgekeurde versie heeft. */
  talen: Taal[]
  /** Bij een vertaling: de nl-revisie waarop hij gebaseerd is. */
  bronVersie: string | null
  verouderd: boolean
  goedgekeurdOp: string
  goedgekeurdDoor: string | null
  /* Uit het eerste antwoord, voor wie ze al gebruikt. */
  onderwerp: { type: string; naam: string; slug: string } | null
  branche: { naam: string; slug: string } | null
  onderwerpen: string[]
  branches: string[]
}

/** Het openbare adres van een klantlogo (zie /api/publiek/afbeelding/[id]). */
export function logoUrl(assetId: string): string {
  const basis = process.env.APP_URL?.trim().replace(/\/+$/, '') ?? ''
  return `${basis}/api/publiek/afbeelding/${assetId}`
}

/** Een veldsnapshot naar de veldwaarden van de site: verborgen en lege velden gaan niet mee. */
export function veldenUitSnapshot(soort: Paginasoort, snap: Snapshot): Record<string, Veldwaarde> {
  const defs = veldenVan(soort)
  const velden: Record<string, Veldwaarde> = {}
  for (const v of snap.velden ?? []) {
    if (v.herkomst === 'verborgen' || !v.effectief?.trim()) continue
    const w = uitOpslag(defs.find((d) => d.sleutel === v.sleutel), v.effectief)
    if (Array.isArray(w) && !w.length) continue
    velden[v.sleutel] = w
  }
  return velden
}

export async function goedgekeurdeContent(opts: { soort?: Soort; taal?: Taal } = {}): Promise<PubliekeContent[]> {
  const taal = opts.taal ?? 'nl'
  // Alles wat goedgekeurd en niet gearchiveerd is: klein genoeg voor één keer, en nodig voor de talen.
  const alle = await db
    .select()
    .from(marketingContentItems)
    .where(and(isNotNull(marketingContentItems.approvedRevisionId), ne(marketingContentItems.workflowStatus, 'archived'), eq(marketingContentItems.demo, false)))
  const nlIds = [...new Set(alle.filter((i) => i.translationOfId).map((i) => i.translationOfId!))]
  const nlExtra = nlIds.length ? await db.select().from(marketingContentItems).where(inArray(marketingContentItems.id, nlIds)) : []
  const perId = new Map<string, MarketingContentItem>([...nlExtra, ...alle].map((i) => [i.id, i]))
  const nlVan = (i: MarketingContentItem) => (i.translationOfId ? perId.get(i.translationOfId) ?? null : i)
  const kinds = opts.soort ? kindsVoorSoort(opts.soort) : null

  const items = alle.filter((i) => {
    if (i.language !== taal) return false
    if (kinds && !kinds.includes(i.contentKind as ContentKind)) return false
    const nl = nlVan(i)
    return !!nl && nl.workflowStatus !== 'archived' && !nl.demo
  })
  if (!items.length) return []
  const bronIds = [...new Set(items.map((i) => nlVan(i)!.id))]

  const [revisies, onderwerpen, branchesReg, sl, il, cl, rel] = await Promise.all([
    db
      .select({ r: marketingContentRevisions, door: users.name })
      .from(marketingContentRevisions)
      .leftJoin(users, eq(users.id, marketingContentRevisions.authorId))
      .where(inArray(marketingContentRevisions.id, items.map((i) => i.approvedRevisionId!))),
    db.select().from(marketingSubjects),
    db.select().from(marketingIndustries),
    db.select().from(marketingContentSubjectLinks).where(inArray(marketingContentSubjectLinks.contentItemId, bronIds)),
    db.select().from(marketingContentIndustryLinks).where(inArray(marketingContentIndustryLinks.contentItemId, bronIds)),
    db
      .select({ contentItemId: marketingContentClientLinks.contentItemId, klant: marketingClients, logo: marketingAssets.id, logoRechten: marketingAssets.rightsStatus })
      .from(marketingContentClientLinks)
      .innerJoin(marketingClients, eq(marketingClients.id, marketingContentClientLinks.clientId))
      .leftJoin(marketingAssets, eq(marketingAssets.id, marketingClients.logoAssetId))
      .where(inArray(marketingContentClientLinks.contentItemId, bronIds)),
    db
      .select({ r: marketingContentRelations, doel: marketingContentItems })
      .from(marketingContentRelations)
      .innerJoin(marketingContentItems, eq(marketingContentItems.id, marketingContentRelations.targetItemId))
      .where(inArray(marketingContentRelations.contentItemId, bronIds)),
  ])
  const ond = new Map(onderwerpen.map((o) => [o.id, o]))
  const br = new Map(branchesReg.map((b) => [b.id, b]))

  // Per nl-item: de talen met een goedgekeurde versie.
  const talenVan = new Map<string, Set<Taal>>()
  for (const i of alle) {
    const nl = nlVan(i)
    if (!nl) continue
    const set = talenVan.get(nl.id) ?? new Set<Taal>()
    set.add(i.language as Taal)
    talenVan.set(nl.id, set)
  }

  const uit: PubliekeContent[] = []
  for (const item of items) {
    const nl = nlVan(item)!
    const klanten = cl.filter((c) => c.contentItemId === nl.id)
    if (isBewijs(item.contentKind as ContentKind) && klanten.some((c) => c.klant.publicPermissionStatus !== 'granted')) continue
    const rev = revisies.find((r) => r.r.id === item.approvedRevisionId)
    if (!rev) continue
    const snap = rev.r.snapshot as Snapshot
    const o = nl.subjectId ? ond.get(nl.subjectId) : undefined
    const b = nl.industryId ? br.get(nl.industryId) : undefined
    const brancheSlugs = [...new Set([...(b ? [b.slug] : []), ...il.filter((l) => l.contentItemId === nl.id).map((l) => br.get(l.industryId)?.slug).filter((s): s is string => !!s)])]
    const relaties: Relaties = { diensten: [], branches: [], klanten: [], tools: [], teamleden: [], cases: [] }
    for (const r of rel.filter((x) => x.r.contentItemId === nl.id)) {
      const doel = r.doel
      if (doel.workflowStatus === 'archived' || doel.demo || doel.language !== 'nl') continue
      const naam = r.r.relation as Relatie
      if (!RELATIES.includes(naam)) continue
      // Diensten noemt de site bij hun pad, de rest bij hun slug: zoals het importbestand ze gaf.
      const ref = naam === 'diensten' ? doel.path ?? doel.slug : doel.slug ?? doel.path
      if (ref && !relaties[naam].includes(ref)) relaties[naam].push(ref)
    }
    for (const s of brancheSlugs) if (!relaties.branches.includes(s)) relaties.branches.push(s)
    for (const k of klanten) {
      if (k.klant.publicPermissionStatus !== 'granted' || k.klant.demo) continue
      relaties.klanten.push({ naam: k.klant.name, slug: maakSlug(k.klant.name), logo: k.logo && k.logoRechten !== 'denied' ? logoUrl(k.logo) : null })
    }
    const legacyPad = nl.targetUrl?.startsWith('/') ? nl.targetUrl : null
    // De bron van de GOEDGEKEURDE versie, niet van wat er nu in de editor staat.
    const bronVersie = item.language === 'nl' ? null : rev.r.sourceRevisionId
    uit.push({
      id: nl.id,
      soort: soortVoorSite(item.contentKind as ContentKind),
      slug: nl.slug ?? '',
      pad: nl.path ?? legacyPad ?? '',
      taal: item.language as Taal,
      titel: item.title,
      velden: veldenUitSnapshot(soortVan(item), snap),
      relaties,
      talen: (['nl', 'li', 'de', 'en'] as Taal[]).filter((t) => talenVan.get(nl.id)?.has(t)),
      bronVersie,
      verouderd: isVerouderd(item.language as Taal, bronVersie, nl.approvedRevisionId),
      goedgekeurdOp: rev.r.createdAt.toISOString(),
      goedgekeurdDoor: rev.door ?? null,
      onderwerp: o ? { type: o.type, naam: o.name, slug: o.slug } : null,
      branche: b ? { naam: b.name, slug: b.slug } : null,
      onderwerpen: [...new Set([...(o ? [o.slug] : []), ...sl.filter((l) => l.contentItemId === nl.id).map((l) => ond.get(l.subjectId)?.slug).filter((s): s is string => !!s)])],
      branches: brancheSlugs,
    })
  }
  return uit
}

/**
 * Nalezen gaat op in de goedkeuring: een nl-item met een eigen pagina, een
 * goedgekeurde versie en een pad zonder anker telt op de site als nagelezen.
 * Wie akkoord gaf en wanneer komen uit de goedgekeurde revisie.
 */
export async function contentAkkoord(): Promise<{ pad: string; door: string | null; op: string; id: string; titel: string }[]> {
  const rijen = await db
    .select({ item: marketingContentItems, op: marketingContentRevisions.createdAt, door: users.name })
    .from(marketingContentItems)
    .innerJoin(marketingContentRevisions, eq(marketingContentRevisions.id, marketingContentItems.approvedRevisionId))
    .leftJoin(users, eq(users.id, marketingContentRevisions.authorId))
    .where(
      and(
        eq(marketingContentItems.language, 'nl'),
        isNotNull(marketingContentItems.path),
        ne(marketingContentItems.workflowStatus, 'archived'),
        eq(marketingContentItems.demo, false),
      ),
    )
  const kandidaten = rijen.filter((r) => r.item.path && isHelePagina(r.item.path) && heeftEigenPagina(r.item.contentKind as ContentKind))
  if (!kandidaten.length) return []
  // Bewijs van een klant zonder toestemming staat niet op de site, en telt dus ook niet als nagelezen.
  const bewijs = kandidaten.filter((r) => isBewijs(r.item.contentKind as ContentKind)).map((r) => r.item.id)
  const zonder = bewijs.length
    ? new Set(
        (
          await db
            .select({ id: marketingContentClientLinks.contentItemId, toestemming: marketingClients.publicPermissionStatus })
            .from(marketingContentClientLinks)
            .innerJoin(marketingClients, eq(marketingClients.id, marketingContentClientLinks.clientId))
            .where(inArray(marketingContentClientLinks.contentItemId, bewijs))
        )
          .filter((x) => x.toestemming !== 'granted')
          .map((x) => x.id),
      )
    : new Set<string>()
  return kandidaten
    .filter((r) => !zonder.has(r.item.id))
    .map((r) => ({ pad: r.item.path!, door: r.door ?? null, op: r.op.toISOString(), id: r.item.id, titel: r.item.title }))
    .sort((a, b) => a.pad.localeCompare(b.pad))
}
