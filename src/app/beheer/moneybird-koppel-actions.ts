'use server'

import { revalidatePath } from 'next/cache'
import { eq } from 'drizzle-orm'
import { db } from '@/db'
import { organizations } from '@/db/schema'
import { z } from 'zod'
import { alsBeheerder } from '@/lib/auth'
import { uniekeSlug } from '@/lib/admin'
import { vergeet } from '@/lib/cache'
import { datumInNederland } from '@/lib/moneybird/planning'
import { werkOmzetBij } from '@/lib/klantniveau-db'
import {
  KoppelFout,
  koppelAan,
  neemKlantnummerOver,
  maakBedrijf,
  negeer,
  nietMeerNegeren,
  ontkoppel,
  syncMoneybirdKoppelingen,
  werkBedrijfBij,
  wijsVoorstelAf,
} from '@/lib/moneybird/koppelen-db'
import { registreerWebhook, zorgVoorMoneybirdContact } from '@/lib/moneybird/automatisch'
import { MoneybirdApiFout } from '@/lib/moneybird/client'
import type { ActionResult } from './actions'

/* Moneybird-contacten koppelen aan bedrijven. Alleen beheerders: een
   koppeling bepaalt welke omzet, welk niveau en welke korting bij een klant
   horen. */

const PAD = '/beheer/moneybird-koppelen'
const contactId = z.string().regex(/^\d+$/)

async function veilig(fn: () => Promise<void>): Promise<ActionResult> {
  if (!(await alsBeheerder())) return { ok: false, error: 'Alleen een beheerder koppelt Moneybird-contacten.' }
  try {
    await fn()
    vergeet()
    revalidatePath(PAD)
    revalidatePath('/beheer/klanten')
    return { ok: true }
  } catch (error) {
    if (error instanceof KoppelFout) return { ok: false, error: error.message }
    console.error('[moneybird-koppelen] onverwachte fout:', error)
    return { ok: false, error: 'Er ging iets mis. Kijk in de serverlogs.' }
  }
}

function leesContact(formData: FormData): string {
  const id = contactId.safeParse(formData.get('contactId'))
  if (!id.success) throw new KoppelFout('Onbekend Moneybird-contact. Herlaad de pagina.')
  return id.data
}

export async function haalKoppelingenOpActie(): Promise<ActionResult> {
  return veilig(async () => {
    const jaar = Number(datumInNederland(new Date()).slice(0, 4))
    await syncMoneybirdKoppelingen(jaar)
  })
}

export async function koppelAanActie(formData: FormData): Promise<ActionResult> {
  return veilig(async () => {
    // Uit een voorstel komt een id; uit het zoekveld "Naam (slug)".
    const org = z.uuid().safeParse(formData.get('organizationId'))
    let id = org.success ? org.data : null
    if (!id) {
      const tekst = String(formData.get('bedrijf') ?? '')
      const slug = /\(([a-z0-9-]+)\)\s*$/.exec(tekst)?.[1]
      if (!slug) throw new KoppelFout('Kies een bedrijf uit de lijst die verschijnt als je typt.')
      const [o] = await db.select({ id: organizations.id }).from(organizations).where(eq(organizations.slug, slug))
      if (!o) throw new KoppelFout('Dat bedrijf bestaat niet. Kies er een uit de lijst.')
      id = o.id
    }
    await koppelAan(leesContact(formData), id)
  })
}

export async function wijsVoorstelAfActie(formData: FormData): Promise<ActionResult> {
  return veilig(() => wijsVoorstelAf(leesContact(formData)))
}

export async function negeerActie(formData: FormData): Promise<ActionResult> {
  return veilig(() => negeer(leesContact(formData), String(formData.get('reden') ?? '')))
}

export async function nietMeerNegerenActie(formData: FormData): Promise<ActionResult> {
  return veilig(() => nietMeerNegeren(leesContact(formData)))
}

export async function ontkoppelActie(formData: FormData): Promise<ActionResult> {
  return veilig(() => ontkoppel(leesContact(formData)))
}

export async function maakBedrijfActie(formData: FormData): Promise<ActionResult> {
  return veilig(async () => {
    await maakBedrijf(leesContact(formData), String(formData.get('naam') ?? ''), uniekeSlug)
  })
}

/** De omzet van dit jaar opnieuw tellen, na het koppelen. */
export async function telOmzetActie(): Promise<ActionResult> {
  return veilig(async () => {
    const jaar = Number(datumInNederland(new Date()).slice(0, 4))
    await werkOmzetBij(jaar)
  })
}

export async function werkBedrijfBijActie(formData: FormData): Promise<ActionResult> {
  return veilig(async () => {
    const org = z.uuid().safeParse(formData.get('organizationId'))
    if (!org.success) throw new KoppelFout('Onbekend bedrijf.')
    await werkBedrijfBij(org.data)
    const slug = String(formData.get('slug') ?? '')
    if (slug) revalidatePath(`/beheer/klanten/${slug}`)
  })
}


/** De webhook in Moneybird aanzetten: daarna komen nieuwe en gewijzigde contacten vanzelf binnen. */
export async function zetWebhookAanActie(): Promise<ActionResult> {
  return veilig(async () => {
    try {
      await registreerWebhook()
    } catch (error) {
      if (error instanceof MoneybirdApiFout) throw new KoppelFout(`Moneybird weigerde de webhook (status ${error.status}).`)
      throw error
    }
  })
}

/** Het klantnummer uit Moneybird overnemen. Pas doen als de ClickUp-automatisering is nagekeken. */
export async function neemKlantnummerOverActie(formData: FormData): Promise<ActionResult> {
  return veilig(async () => {
    const org = z.uuid().safeParse(formData.get('organizationId'))
    if (!org.success) throw new KoppelFout('Onbekend bedrijf.')
    await neemKlantnummerOver(org.data)
  })
}

/** Een klant zonder Moneybird-contact: zoeken in Moneybird, en aanmaken als het er niet staat. */
export async function zetInMoneybirdActie(formData: FormData): Promise<ActionResult> {
  return veilig(async () => {
    const org = z.uuid().safeParse(formData.get('organizationId'))
    if (!org.success) throw new KoppelFout('Onbekend bedrijf.')
    const uitkomst = await zorgVoorMoneybirdContact(org.data)
    if (uitkomst.soort === 'uit') throw new KoppelFout('Moneybird is hier niet ingesteld.')
    if (uitkomst.soort === 'voorstel') {
      throw new KoppelFout('In Moneybird staat al een contact dat erop lijkt. Bevestig het op het koppelscherm, dan maakt het portaal geen dubbel contact.')
    }
    const slug = String(formData.get('slug') ?? '')
    if (slug) revalidatePath(`/beheer/klanten/${slug}`)
  })
}
