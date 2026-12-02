import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm'
import { db } from '@/db'
import { marketingContentBlocks, marketingContentItems, marketingContentRevisions, websiteSyncRuns } from '@/db/schema'
import { pasChatToe, revisiesKort } from './chat'
import { IMPORT_NOTITIE, context, klantIdsVan, koppelRelaties, schrijfNieuw, snapshotVanItem } from './import'
import { vraagWebsite } from './nalezen'
import { MarketingFout, magMarketing } from './registers'
import { leesExport, mensconceptOpen, planHerstel, planSync, vatSamen, type ExportItem, type HerstelStap, type SyncTelling } from './sync-regels'

/* -------------------------------------------------------------------------
   De sync van de site naar het portaal (contract van 3 december 2026).

   Het portaal is de bron. Wat via de chat in de code van de site komt, haalt
   deze sync op (GET <WEBSITE_URL>/api/export-portaal) en zet het hier als
   concept klaar, met de oranje markering "Uit de chat · wacht op akkoord".
   De goedgekeurde versie blijft live tot de eigenaar of een beheerder
   akkoord geeft.

   Eerste kennismaking = import: kent de sync een soort nog niet (geen enkel
   item van die soort heeft een sync-hash), dan komen de nieuwe items van die
   soort binnen als import, zonder markering. Zo wordt de eerste sync gewoon
   de import en betekent oranje alleen: dit veranderde via de chat. Zie
   bekendeSoorten in sync-regels.ts.

   Nooit: goedkeuren, archiveren, verwijderen, of een concept van een mens
   overschrijven. Heeft een mens een concept open, dan komt het chatconcept
   ernaast als aparte revisie, en dat staat in de uitslag.

   Idempotent: een item met dezelfde hash als de vorige keer wordt niet
   aangeraakt. Alles in één transactie met een advisory lock; draait er al
   een sync, dan doet een tweede niets.

   Drie aanroepen: na een productie-deploy van de site (POST
   /api/website/sync), elk uur (netlify/functions/website-sync.mts) en de
   knop "Nu synchroniseren" (alleen beheerder) onder Marketing, Website, Import.
   ------------------------------------------------------------------------- */

export type SyncTrigger = 'deploy' | 'cron' | 'knop' | 'handmatig'
export type SyncMelding = { plek: string; melding: string }
export type SyncUitslag = SyncTelling & { ok: boolean; bezig: boolean; versie: string | null; meldingen: SyncMelding[]; samenvatting: string; runId: string | null }

const LEEG: SyncTelling = { nieuw: 0, alsImport: 0, gewijzigd: 0, naast: 0, ongewijzigd: 0, eerste: 0, overgeslagen: 0, fouten: 0 }

/** Een tweede sync tegelijk wacht niet, maar stopt: de eerste doet het werk al. */
const LOCK = sql`SELECT pg_try_advisory_xact_lock(hashtext('website-sync')) AS gelukt`
/** Dezelfde lock als de import: anders denken ze allebei dat een slug vrij is. */
const IMPORT_LOCK = sql`SELECT pg_advisory_xact_lock(hashtext('marketing-content-import'))`

async function bewaarRun(trigger: SyncTrigger, versie: string | null, t: SyncTelling, meldingen: SyncMelding[], ok: boolean, start: Date, tx: Pick<typeof db, 'insert'> = db) {
  const [run] = await tx
    .insert(websiteSyncRuns)
    .values({ trigger, version: versie, ok, created: t.nieuw, changed: t.gewijzigd, alongside: t.naast, unchanged: t.ongewijzigd, firstHash: t.eerste, skipped: t.overgeslagen, errors: t.fouten, messages: meldingen.slice(0, 200), startedAt: start, finishedAt: new Date() })
    .returning({ id: websiteSyncRuns.id })
  return run!.id
}

const foutTekst = (e: unknown) => (e instanceof Error ? e.message : 'onbekende fout').slice(0, 300)

/**
 * Synchroniseert de content van de site met het portaal. `bron` is voor de
 * tests: zonder haalt hij de export bij de site op.
 */
export async function synchroniseerMetSite(o: { trigger: SyncTrigger; bron?: () => Promise<unknown> }): Promise<SyncUitslag> {
  const start = new Date()
  let ruw: unknown
  try {
    ruw = await (o.bron ?? (() => vraagWebsite('/api/export-portaal', 20000)))()
  } catch (e) {
    const meldingen = [{ plek: 'site', melding: foutTekst(e) }]
    const t = { ...LEEG, fouten: 1 }
    const runId = await bewaarRun(o.trigger, null, t, meldingen, false, start)
    return { ...t, ok: false, bezig: false, versie: null, meldingen, samenvatting: `De site gaf geen export: ${meldingen[0]!.melding}`, runId }
  }

  const exp = leesExport(ruw)
  const ctx = await context(exp.items)
  const t: SyncTelling = { ...LEEG, fouten: exp.fouten.length }
  const meldingen: SyncMelding[] = exp.fouten.map((f) => ({ plek: f.plek, melding: f.reden }))
  const notitie = (wat: string) => `Uit de chat: ${wat} in de code van de site${exp.versie ? ` (versie ${exp.versie})` : ''}.`

  let runId: string | null = null
  try {
    const bezig = await db.transaction(async (tx) => {
      const [lock] = (await tx.execute(LOCK)) as unknown as { gelukt: boolean }[]
      if (!lock?.gelukt) return true
      await tx.execute(IMPORT_LOCK)
      const bestaand = await tx
        .select({ id: marketingContentItems.id, soort: marketingContentItems.contentKind, slug: sql<string>`${marketingContentItems.slug}`, workflowStatus: marketingContentItems.workflowStatus, syncHash: marketingContentItems.syncHash })
        .from(marketingContentItems)
        .where(and(eq(marketingContentItems.language, 'nl'), sql`${marketingContentItems.slug} IS NOT NULL`))
      const plan = planSync(exp.items, bestaand)
      const nu = new Date()
      const eersteKeer = new Map<string, number>()

      for (const stap of plan) {
        const plek = `${stap.item.soort} ${stap.item.slug}`
        try {
          // Per item een savepoint: een fout bij één item laat de rest doorgaan.
          await tx.transaction(async (sp) => {
            if (stap.actie === 'ongewijzigd') return void t.ongewijzigd++
            if (stap.actie === 'overslaan') {
              t.overgeslagen++
              meldingen.push({ plek, melding: stap.reden ?? 'Overgeslagen.' })
              return
            }
            if (stap.actie === 'eerste') {
              await sp.update(marketingContentItems).set({ syncHash: stap.item.hash, syncedAt: nu }).where(eq(marketingContentItems.id, stap.bestaand!.id))
              return void t.eerste++
            }
            if (stap.actie === 'nieuw' && stap.import) {
              await schrijfNieuw(sp, [stap.item], ctx, { authorId: null, status: 'draft', origin: 'import', note: IMPORT_NOTITIE, hash: (i) => (i as ExportItem).hash })
              eersteKeer.set(stap.item.soort, (eersteKeer.get(stap.item.soort) ?? 0) + 1)
              t.alsImport++
              return void t.nieuw++
            }
            if (stap.actie === 'nieuw') {
              const [nieuw] = await schrijfNieuw(sp, [stap.item], ctx, { authorId: null, status: 'draft', origin: 'chat', note: notitie('nieuw'), hash: (i) => (i as ExportItem).hash })
              await sp.update(marketingContentItems).set({ chatRevisionId: nieuw!.revisieId, chatPendingSince: nu }).where(eq(marketingContentItems.id, nieuw!.id))
              return void t.nieuw++
            }
            // Gewijzigd: een nieuw chatconcept.
            const naast = await wijzig(sp, stap.bestaand!.id, stap.item, klantIdsVan(stap.item, ctx), notitie('gewijzigd'), nu)
            if (naast) {
              t.naast++
              meldingen.push({ plek, melding: 'Er stond al een concept van een mens open. Het chatconcept staat ernaast als aparte revisie; niets is overschreven.' })
            } else t.gewijzigd++
          })
        } catch (e) {
          t.fouten++
          meldingen.push({ plek, melding: foutTekst(e) })
        }
      }
      for (const [soort, n] of eersteKeer) meldingen.push({ plek: soort, melding: `Eerste sync van deze soort: ${n} item(s) binnengehaald als import, zonder oranje markering.` })
      runId = await bewaarRun(o.trigger, exp.versie, t, meldingen, t.fouten === 0, start, tx)
      return false
    })
    if (bezig) return { ...LEEG, ok: true, bezig: true, versie: exp.versie, meldingen: [], samenvatting: 'Er liep al een sync; deze heeft niets gedaan.', runId: null }
  } catch (e) {
    const fout = [...meldingen, { plek: 'sync', melding: foutTekst(e) }]
    const telling = { ...LEEG, fouten: t.fouten + 1 }
    runId = await bewaarRun(o.trigger, exp.versie, telling, fout, false, start)
    return { ...telling, ok: false, bezig: false, versie: exp.versie, meldingen: fout, samenvatting: 'De sync is mislukt; er is niets gewijzigd.', runId }
  }
  // Relaties naar items die nu pas bestaan.
  if (t.nieuw) await koppelRelaties().catch((e) => console.warn('[website-sync] relaties koppelen mislukt:', foutTekst(e)))
  return { ...t, ok: t.fouten === 0, bezig: false, versie: exp.versie, meldingen, samenvatting: vatSamen(t), runId }
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

/**
 * Een gewijzigd item: altijd een nieuwe conceptrevisie (herkomst chat) en de
 * markering. Zonder open concept van een mens komen de velden ook in de
 * editor; een goedgekeurd item wordt dan weer concept, maar zijn goedgekeurde
 * versie blijft live. Geeft true als het chatconcept naast een mensenconcept
 * is gezet.
 */
async function wijzig(tx: Tx, id: string, item: ExportItem, klantIds: string[], note: string, nu: Date): Promise<boolean> {
  const [huidig] = await tx.select().from(marketingContentItems).where(eq(marketingContentItems.id, id)).for('update').limit(1)
  if (!huidig) throw new Error('Item verdwenen tijdens de sync.')
  const blokken = await tx.select().from(marketingContentBlocks).where(eq(marketingContentBlocks.contentItemId, id))
  const naast = mensconceptOpen({ workflowStatus: huidig.workflowStatus, blokken, revisies: await revisiesKort(tx, id) })
  const { velden, snapshot } = snapshotVanItem(item, klantIds)
  const modus = new Map(blokken.map((b) => [b.fieldKey, b.mode]))
  const snap = { ...snapshot, velden: snapshot.velden.map((v) => ({ ...v, modus: modus.get(v.sleutel) ?? 'override' })), hash: item.hash }
  const [rev] = await tx
    .insert(marketingContentRevisions)
    .values({ contentItemId: id, kind: 'concept', language: 'nl', authorId: null, origin: 'chat', changeNote: naast ? `${note} Naast een open concept van een mens.` : note, snapshot: snap })
    .returning({ id: marketingContentRevisions.id })
  if (!naast) {
    for (const { veld, waarde } of velden) {
      const mode = modus.get(veld.sleutel) ?? 'override'
      await tx
        .insert(marketingContentBlocks)
        .values({ contentItemId: id, fieldKey: veld.sleutel, value: waarde || null, mode, updatedBy: null })
        .onConflictDoUpdate({ target: [marketingContentBlocks.contentItemId, marketingContentBlocks.fieldKey], set: { value: waarde || null, updatedBy: null, updatedAt: nu } })
    }
    // Nooit goedgekeurd: titel, pad en relaties zijn niet live en mogen meteen mee.
    if (!huidig.approvedRevisionId) await pasChatToe(tx, id, snap)
  }
  await tx
    .update(marketingContentItems)
    .set({
      chatRevisionId: rev!.id,
      chatPendingSince: nu,
      syncHash: item.hash,
      syncedAt: nu,
      updatedAt: nu,
      ...(!naast && huidig.workflowStatus === 'approved' ? { workflowStatus: 'draft' as const } : {}),
    })
    .where(eq(marketingContentItems.id, id))
  return naast
}

/** De knop "Nu synchroniseren": alleen een beheerder. */
export async function synchroniseerNu(user: { id: string; role: string | null | undefined }): Promise<SyncUitslag> {
  if (!magMarketing(user.role, 'beheren')) throw new MarketingFout('Alleen een beheerder start de sync met de site.')
  return synchroniseerMetSite({ trigger: 'knop' })
}

export async function laatsteRuns(n = 10) {
  return db.select().from(websiteSyncRuns).orderBy(desc(websiteSyncRuns.startedAt)).limit(n)
}

/** De items met de oranje markering, nieuwste eerst. */
export async function uitDeChat() {
  return db
    .select({ id: marketingContentItems.id, titel: marketingContentItems.title, pad: marketingContentItems.path, sinds: marketingContentItems.chatPendingSince, ownerId: marketingContentItems.ownerId })
    .from(marketingContentItems)
    .where(and(sql`${marketingContentItems.chatRevisionId} IS NOT NULL`, sql`${marketingContentItems.workflowStatus} <> 'archived'`))
    .orderBy(desc(marketingContentItems.chatPendingSince))
}

/* ------------------------- Herstel eerste sync ------------------------- */

/*
   Voor als de sync al draaide voordat de eerste kennismaking als import
   telde: dan kwam een hele soort binnen als "Uit de chat · wacht op akkoord".
   Dit haalt bij precies die items de oranje markering weg en zet de herkomst
   van hun eerste revisie op 'import' (regel: planHerstel in sync-regels.ts).
   Nooit: inhoud, status, eigenaar of goedkeuring wijzigen, of iets
   verwijderen. Alleen een beheerder.
*/

export type HerstelVoorvertoning = { aantal: number; markeringen: number; perSoort: { soort: string; aantal: number }[]; items: { id: string; soort: string; titel: string }[] }
export type HerstelUitslag = { items: number; markeringen: number }

type Lezer = Pick<typeof db, 'select' | 'selectDistinctOn'>

async function herstelPlan(tx: Lezer): Promise<HerstelStap[]> {
  const items = await tx
    .select({
      id: marketingContentItems.id,
      soort: marketingContentItems.contentKind,
      // In microseconden: wat één run aanmaakte, heeft precies dezelfde tijd.
      aangemaakt: sql<number>`(floor(extract(epoch from ${marketingContentItems.createdAt}) * 1000000))::float8`,
      heeftHash: sql<boolean>`${marketingContentItems.syncHash} IS NOT NULL`,
      chatRevisionId: marketingContentItems.chatRevisionId,
    })
    .from(marketingContentItems)
    .where(and(eq(marketingContentItems.language, 'nl'), sql`${marketingContentItems.slug} IS NOT NULL`))
  if (!items.length) return []
  // De oudste revisie per item.
  const eerste = await tx
    .selectDistinctOn([marketingContentRevisions.contentItemId], { itemId: marketingContentRevisions.contentItemId, id: marketingContentRevisions.id, origin: marketingContentRevisions.origin })
    .from(marketingContentRevisions)
    .innerJoin(marketingContentItems, eq(marketingContentItems.id, marketingContentRevisions.contentItemId))
    .where(and(eq(marketingContentItems.language, 'nl'), sql`${marketingContentItems.slug} IS NOT NULL`))
    .orderBy(marketingContentRevisions.contentItemId, asc(marketingContentRevisions.createdAt), asc(marketingContentRevisions.id))
  const perItem = new Map(eerste.map((r) => [r.itemId, { id: r.id, origin: r.origin }]))
  return planHerstel(items.map((i) => ({ ...i, aangemaakt: Number(i.aangemaakt), eersteRevisie: perItem.get(i.id) ?? null })))
}

function alleenBeheerder(user: { role: string | null | undefined }) {
  if (!magMarketing(user.role, 'beheren')) throw new MarketingFout('Alleen een beheerder wist de markering van de eerste sync.')
}

/** Hoeveel items het herstel raakt, zonder iets te schrijven. */
export async function bekijkHerstelEersteSync(user: { role: string | null | undefined }): Promise<HerstelVoorvertoning> {
  alleenBeheerder(user)
  const plan = await herstelPlan(db)
  const titels = plan.length
    ? new Map((await db.select({ id: marketingContentItems.id, titel: marketingContentItems.title }).from(marketingContentItems).where(inArray(marketingContentItems.id, plan.map((p) => p.id)))).map((r) => [r.id, r.titel]))
    : new Map<string, string>()
  const perSoort = new Map<string, number>()
  for (const p of plan) perSoort.set(p.soort, (perSoort.get(p.soort) ?? 0) + 1)
  return {
    aantal: plan.length,
    markeringen: plan.filter((p) => p.markeringWeg).length,
    perSoort: [...perSoort].map(([soort, aantal]) => ({ soort, aantal })).sort((a, b) => b.aantal - a.aantal || a.soort.localeCompare(b.soort)),
    items: plan.map((p) => ({ id: p.id, soort: p.soort, titel: titels.get(p.id) ?? '' })),
  }
}

/**
 * Het herstel zelf. `verwacht` is het aantal uit de voorvertoning: wijkt het
 * af, dan gebeurt er niets en moet je opnieuw kijken. Twee keer draaien kan:
 * de tweede keer is er niets meer te doen.
 */
export async function herstelEersteSync(user: { role: string | null | undefined }, verwacht?: number): Promise<HerstelUitslag> {
  alleenBeheerder(user)
  return db.transaction(async (tx) => {
    // Niet tegelijk met een sync of import: wacht tot die klaar is.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('website-sync'))`)
    await tx.execute(IMPORT_LOCK)
    const plan = await herstelPlan(tx)
    if (verwacht !== undefined && verwacht !== plan.length) throw new MarketingFout(`Het aantal is veranderd (nu ${plan.length}, bekeken ${verwacht}). Bekijk het opnieuw.`)
    let markeringen = 0
    for (const p of plan) {
      await tx.update(marketingContentRevisions).set({ origin: 'import' }).where(and(eq(marketingContentRevisions.id, p.revisieId), eq(marketingContentRevisions.origin, 'chat')))
      const weg = await tx
        .update(marketingContentItems)
        .set({ chatRevisionId: null, chatPendingSince: null })
        .where(and(eq(marketingContentItems.id, p.id), eq(marketingContentItems.chatRevisionId, p.revisieId)))
        .returning({ id: marketingContentItems.id })
      markeringen += weg.length
    }
    return { items: plan.length, markeringen }
  })
}
