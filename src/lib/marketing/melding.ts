import { and, asc, desc, eq, ne } from 'drizzle-orm'
import { db } from '@/db'
import { websiteMeldingSoorten, websiteMeldingen, type WebsiteMelding } from '@/db/schema'
import {
  MeldingFout,
  controleerMeldingenBijSoort,
  leesMelding,
  leesSoort,
  maakSleutel,
  naarPubliekeMelding,
  type MeldingSoort,
  type PubliekeMelding,
} from './melding-regels'
import { magMarketing } from './registers'

/* -------------------------------------------------------------------------
   De melding onder het hoofdmenu van jamesrobinson.nl: alles wat de database
   raakt. De regels zelf staan in melding-regels.ts en zijn daar zonder
   database getest.
   ------------------------------------------------------------------------- */

type Gebruiker = { id: string; role: string }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Een id uit een formulier dat geen uuid is, kan nooit bestaan: dan meteen de melding in plaats van een databasefout. */
function geldigId(id: string, melding: string): string {
  if (!UUID.test(id)) throw new MeldingFout(melding)
  return id
}

function magBewerken(u: Gebruiker) {
  if (!magMarketing(u.role, 'bewerken')) throw new MeldingFout('Alleen het team kan de melding van de website wijzigen.')
}

export async function lijstSoorten(): Promise<MeldingSoort[]> {
  return db
    .select({
      id: websiteMeldingSoorten.id,
      sleutel: websiteMeldingSoorten.sleutel,
      naam: websiteMeldingSoorten.naam,
      label: websiteMeldingSoorten.label,
      kleur: websiteMeldingSoorten.kleur,
      maxTekens: websiteMeldingSoorten.maxTekens,
    })
    .from(websiteMeldingSoorten)
    .orderBy(asc(websiteMeldingSoorten.createdAt), asc(websiteMeldingSoorten.naam))
}

export async function lijstMeldingen(): Promise<WebsiteMelding[]> {
  return db.select().from(websiteMeldingen).orderBy(desc(websiteMeldingen.aan), desc(websiteMeldingen.updatedAt))
}

/** Een nieuwe soort (zonder id) of een bestaande wijzigen. De sleutel ligt vast na het aanmaken. */
export async function bewaarSoort(id: string | null, invoer: Parameters<typeof leesSoort>[0], door: Gebruiker, nu = new Date()): Promise<void> {
  magBewerken(door)
  if (id) geldigId(id, 'Deze soort bestaat niet meer. Herlaad de pagina.')
  const soort = leesSoort(invoer)
  if (!id) {
    await db.insert(websiteMeldingSoorten).values({ ...soort, sleutel: maakSleutel(soort.naam), createdAt: nu, updatedAt: nu })
    return
  }
  await db.transaction(async (tx) => {
    const [bestaand] = await tx.select().from(websiteMeldingSoorten).where(eq(websiteMeldingSoorten.id, id)).for('update').limit(1)
    if (!bestaand) throw new MeldingFout('Deze soort bestaat niet meer. Herlaad de pagina.')
    const meldingen = await tx.select({ tekst: websiteMeldingen.tekst }).from(websiteMeldingen).where(eq(websiteMeldingen.soortId, id)).for('update')
    controleerMeldingenBijSoort(soort, meldingen)
    await tx.update(websiteMeldingSoorten).set({ ...soort, updatedAt: nu }).where(eq(websiteMeldingSoorten.id, id))
    // Zonder label ook geen eigen labels meer bij de meldingen van deze soort.
    if (!soort.label) await tx.update(websiteMeldingen).set({ label: null, updatedAt: nu }).where(eq(websiteMeldingen.soortId, id))
  })
}

export type MeldingFormulier = {
  soortId: string
  label?: unknown
  tekst?: unknown
  href?: unknown
  tonenVanaf?: Date | null
  tonenTot?: Date | null
  aan: boolean
}

/**
 * Een nieuwe melding (zonder id) of een bestaande wijzigen. Gaat hij aan,
 * dan gaan alle andere uit, in dezelfde transactie. De unieke index op de
 * meldingen die aan staan, vangt het op als twee mensen tegelijk klikken.
 */
export async function bewaarMelding(id: string | null, f: MeldingFormulier, door: Gebruiker, nu = new Date()): Promise<string> {
  magBewerken(door)
  if (id) geldigId(id, 'Deze melding bestaat niet meer. Herlaad de pagina.')
  return db.transaction(async (tx) => {
    const [soort] = await tx.select().from(websiteMeldingSoorten).where(eq(websiteMeldingSoorten.id, geldigId(f.soortId, 'Kies een soort.'))).for('share').limit(1)
    if (!soort) throw new MeldingFout('Kies een soort.')
    const melding = leesMelding(f, soort)
    if (f.aan) await tx.update(websiteMeldingen).set({ aan: false, updatedAt: nu }).where(and(eq(websiteMeldingen.aan, true), id ? ne(websiteMeldingen.id, id) : undefined))
    if (!id) {
      const [nieuw] = await tx
        .insert(websiteMeldingen)
        .values({ ...melding, soortId: soort.id, aan: f.aan, createdBy: door.id, updatedBy: door.id, createdAt: nu, updatedAt: nu })
        .returning({ id: websiteMeldingen.id })
      return nieuw!.id
    }
    const [bijgewerkt] = await tx
      .update(websiteMeldingen)
      .set({ ...melding, soortId: soort.id, aan: f.aan, updatedBy: door.id, updatedAt: nu })
      .where(eq(websiteMeldingen.id, id))
      .returning({ id: websiteMeldingen.id })
    if (!bijgewerkt) throw new MeldingFout('Deze melding bestaat niet meer. Herlaad de pagina.')
    return bijgewerkt.id
  })
}

/** Aan of uit. Aan zet alle andere uit. Geeft false als er niets veranderde. */
export async function zetMelding(id: string, aan: boolean, door: Gebruiker, nu = new Date()): Promise<boolean> {
  magBewerken(door)
  geldigId(id, 'Deze melding bestaat niet meer. Herlaad de pagina.')
  return db.transaction(async (tx) => {
    const [m] = await tx.select().from(websiteMeldingen).where(eq(websiteMeldingen.id, id)).for('update').limit(1)
    if (!m) throw new MeldingFout('Deze melding bestaat niet meer. Herlaad de pagina.')
    if (m.aan === aan) return false
    if (aan) await tx.update(websiteMeldingen).set({ aan: false, updatedAt: nu }).where(and(eq(websiteMeldingen.aan, true), ne(websiteMeldingen.id, id)))
    await tx.update(websiteMeldingen).set({ aan, updatedBy: door.id, updatedAt: nu }).where(eq(websiteMeldingen.id, id))
    return true
  })
}

export async function verwijderMelding(id: string, door: Gebruiker): Promise<void> {
  magBewerken(door)
  geldigId(id, 'Deze melding bestaat niet meer. Herlaad de pagina.')
  const weg = await db.delete(websiteMeldingen).where(eq(websiteMeldingen.id, id)).returning({ id: websiteMeldingen.id })
  if (!weg.length) throw new MeldingFout('Deze melding bestaat niet meer. Herlaad de pagina.')
}

/** Voor de openbare API: de melding die nu aan staat en binnen de tijden valt, of null. */
export async function meldingVoorSite(nu = new Date()): Promise<PubliekeMelding | null> {
  const rijen = await db
    .select({
      melding: {
        aan: websiteMeldingen.aan,
        label: websiteMeldingen.label,
        tekst: websiteMeldingen.tekst,
        href: websiteMeldingen.href,
        tonenVanaf: websiteMeldingen.tonenVanaf,
        tonenTot: websiteMeldingen.tonenTot,
      },
      soort: {
        sleutel: websiteMeldingSoorten.sleutel,
        label: websiteMeldingSoorten.label,
        kleur: websiteMeldingSoorten.kleur,
        maxTekens: websiteMeldingSoorten.maxTekens,
      },
    })
    .from(websiteMeldingen)
    .innerJoin(websiteMeldingSoorten, eq(websiteMeldingSoorten.id, websiteMeldingen.soortId))
    .where(eq(websiteMeldingen.aan, true))
  return naarPubliekeMelding(rijen, nu)
}
