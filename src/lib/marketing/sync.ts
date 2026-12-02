import { and, desc, eq, sql } from 'drizzle-orm'
import { db } from '@/db'
import { marketingContentBlocks, marketingContentItems, marketingContentRevisions, websiteSyncRuns } from '@/db/schema'
import { pasChatToe, revisiesKort } from './chat'
import { context, klantIdsVan, koppelRelaties, schrijfNieuw, snapshotVanItem } from './import'
import { vraagWebsite } from './nalezen'
import { MarketingFout, magMarketing } from './registers'
import { leesExport, mensconceptOpen, planSync, vatSamen, type ExportItem, type SyncTelling } from './sync-regels'

/* -------------------------------------------------------------------------
   De sync van de site naar het portaal (contract van 3 december 2026).

   Het portaal is de bron. Wat via de chat in de code van de site komt, haalt
   deze sync op (GET <WEBSITE_URL>/api/export-portaal) en zet het hier als
   concept klaar, met de oranje markering "Uit de chat · wacht op akkoord".
   De goedgekeurde versie blijft live tot de eigenaar of een beheerder
   akkoord geeft.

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

const LEEG: SyncTelling = { nieuw: 0, gewijzigd: 0, naast: 0, ongewijzigd: 0, eerste: 0, overgeslagen: 0, fouten: 0 }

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
