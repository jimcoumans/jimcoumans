import { and, desc, eq, notInArray, sql } from 'drizzle-orm'
import { db } from '@/db'
import { marketingContentBlocks, marketingContentClientLinks, marketingContentItems, marketingContentRelations, marketingContentRevisions } from '@/db/schema'
import { RELATIES } from './contentmodel'
import { blokkenGelijk, verschil, type Snapshot } from './sync-regels'
import { soortVan } from './velden'

/* -------------------------------------------------------------------------
   Het chatconcept van één item: wat de sync met de site klaarzette en wat
   op akkoord wacht (de oranje markering). Hier staat wat de editor toont en
   wat er bij akkoord met titel, pad en relaties gebeurt. De sync zelf staat
   in sync.ts.
   ------------------------------------------------------------------------- */

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

/**
 * Titel, pad, relaties en klanten uit een chatconcept toepassen. Die staan
 * op het item zelf en zijn bij een goedgekeurd item meteen live; daarom pas
 * bij akkoord, of direct bij een item dat nog nooit is goedgekeurd.
 * Klanten worden alleen toegevoegd, nooit losgekoppeld.
 */
export async function pasChatToe(tx: Tx, itemId: string, snap: Snapshot) {
  const titel = snap.titel?.trim()
  const pad = snap.pad?.trim()
  if (titel || pad) {
    await tx
      .update(marketingContentItems)
      .set({ ...(titel ? { title: titel } : {}), ...(pad ? { path: pad } : {}) })
      .where(and(eq(marketingContentItems.id, itemId), eq(marketingContentItems.language, 'nl')))
  }
  if (snap.relaties) {
    for (const r of RELATIES) {
      const gewenst = [...new Set(snap.relaties[r] ?? [])]
      await tx
        .delete(marketingContentRelations)
        .where(and(eq(marketingContentRelations.contentItemId, itemId), eq(marketingContentRelations.relation, r), gewenst.length ? notInArray(marketingContentRelations.targetRef, gewenst) : sql`true`))
      if (gewenst.length) await tx.insert(marketingContentRelations).values(gewenst.map((ref) => ({ contentItemId: itemId, relation: r, targetRef: ref }))).onConflictDoNothing()
    }
  }
  const klanten = [...new Set(snap.koppelingen?.clientIds ?? [])]
  if (klanten.length) await tx.insert(marketingContentClientLinks).values(klanten.map((clientId) => ({ contentItemId: itemId, clientId }))).onConflictDoNothing()
}

export type ChatConcept = {
  revisieId: string
  sinds: Date
  gemaaktOp: Date
  snapshot: Snapshot
  /** Er staat een concept van een mens in de editor; het chatconcept staat ernaast. */
  naast: boolean
  /** Er is al een goedgekeurde versie om tegen af te zetten. */
  heeftGoedgekeurd: boolean
  verschil: ReturnType<typeof verschil>
}

/** Het chatconcept dat op akkoord wacht, met het verschil per veld. Null zonder markering. */
export async function chatConcept(itemId: string): Promise<ChatConcept | null> {
  const [item] = await db.select().from(marketingContentItems).where(eq(marketingContentItems.id, itemId)).limit(1)
  if (!item?.chatRevisionId) return null
  const [rev] = await db.select().from(marketingContentRevisions).where(eq(marketingContentRevisions.id, item.chatRevisionId)).limit(1)
  if (!rev) return null
  const [goed] = item.approvedRevisionId ? await db.select().from(marketingContentRevisions).where(eq(marketingContentRevisions.id, item.approvedRevisionId)).limit(1) : [null]
  const blokken = await db.select({ fieldKey: marketingContentBlocks.fieldKey, value: marketingContentBlocks.value }).from(marketingContentBlocks).where(eq(marketingContentBlocks.contentItemId, itemId))
  const snap = rev.snapshot as Snapshot
  return {
    revisieId: rev.id,
    sinds: item.chatPendingSince ?? rev.createdAt,
    gemaaktOp: rev.createdAt,
    snapshot: snap,
    naast: !blokkenGelijk(blokken, snap),
    heeftGoedgekeurd: !!goed,
    verschil: verschil(soortVan(item), (goed?.snapshot as Snapshot) ?? null, snap),
  }
}

/** Staat het chatconcept in de editor (en niet ernaast)? Voor akkoord rechtstreeks vanuit concept. */
export async function chatInEditor(tx: Tx | typeof db, item: { id: string; chatRevisionId: string | null }): Promise<Snapshot | null> {
  if (!item.chatRevisionId) return null
  const [rev] = await tx.select({ snapshot: marketingContentRevisions.snapshot }).from(marketingContentRevisions).where(eq(marketingContentRevisions.id, item.chatRevisionId)).limit(1)
  if (!rev) return null
  const blokken = await tx.select({ fieldKey: marketingContentBlocks.fieldKey, value: marketingContentBlocks.value }).from(marketingContentBlocks).where(eq(marketingContentBlocks.contentItemId, item.id))
  return blokkenGelijk(blokken, rev.snapshot as Snapshot) ? (rev.snapshot as Snapshot) : null
}

/** De nieuwste revisies van een item, voor de vraag of een mens een concept open heeft. */
export async function revisiesKort(tx: Tx, itemId: string) {
  return tx
    .select({ kind: marketingContentRevisions.kind, origin: marketingContentRevisions.origin, snapshot: marketingContentRevisions.snapshot })
    .from(marketingContentRevisions)
    .where(eq(marketingContentRevisions.contentItemId, itemId))
    .orderBy(desc(marketingContentRevisions.createdAt), desc(marketingContentRevisions.id))
    .limit(50)
}
