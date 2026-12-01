import { eq } from 'drizzle-orm'
import { db } from '@/db'
import { organizations, users } from '@/db/schema'

/* -------------------------------------------------------------------------
   Een account toevoegen zonder ooit een bestaand account te veranderen.

   Vroeger stond hier een upsert op het mailadres: bestond het adres al, dan
   kreeg dat account de nieuwe rol, het nieuwe bedrijf en de nieuwe naam. Zo
   kon een collega per ongeluk klant worden, of een klant van bedrijf A
   ineens bij bedrijf B inloggen. De afspraak is nu: bestaat het adres, dan
   verandert er niets en hoor je bij wie het hoort.
   ------------------------------------------------------------------------- */

export type BestaandAccount = {
  id: string
  role: 'client' | 'staff' | 'admin'
  naam: string | null
  geblokkeerd: boolean
  organisatie: { id: string; naam: string; slug: string } | null
}

export type NieuwAccountUitslag = { status: 'nieuw'; id: string } | { status: 'bestaat'; account: BestaandAccount }

/**
 * Maakt een account aan, of vertelt welk account er al op dit mailadres staat.
 * In één statement: twee mensen die tegelijk hetzelfde adres toevoegen,
 * kunnen elkaar niet overschrijven.
 */
export async function maakAccountAlsNieuw(waarden: {
  email: string
  name: string | null
  role: 'client' | 'staff' | 'admin'
  organizationId: string | null
}): Promise<NieuwAccountUitslag> {
  const [nieuw] = await db
    .insert(users)
    .values(waarden)
    .onConflictDoNothing({ target: users.email })
    .returning({ id: users.id })
  if (nieuw) return { status: 'nieuw', id: nieuw.id }

  const [rij] = await db
    .select({
      id: users.id,
      role: users.role,
      naam: users.name,
      disabledAt: users.disabledAt,
      orgId: organizations.id,
      orgNaam: organizations.name,
      orgSlug: organizations.slug,
    })
    .from(users)
    .leftJoin(organizations, eq(organizations.id, users.organizationId))
    .where(eq(users.email, waarden.email))
    .limit(1)
  // Tussen de twee queries verwijderd: zeldzaam genoeg om gewoon opnieuw te laten proberen.
  if (!rij) throw new Error('Het account veranderde tijdens het opslaan. Probeer het nog eens.')
  return {
    status: 'bestaat',
    account: {
      id: rij.id,
      role: rij.role,
      naam: rij.naam,
      geblokkeerd: rij.disabledAt !== null,
      organisatie: rij.orgId ? { id: rij.orgId, naam: rij.orgNaam!, slug: rij.orgSlug! } : null,
    },
  }
}

/** Waar je het bestaande account vindt in het beheer. */
export function linkNaarAccount(a: BestaandAccount): { href: string; tekst: string } | undefined {
  if (a.role === 'staff' || a.role === 'admin') return { href: `/beheer/medewerkers/${a.id}`, tekst: 'Bekijk deze collega' }
  if (a.organisatie) return { href: `/beheer/klanten/${a.organisatie.slug}?tab=contacten`, tekst: `Bekijk ${a.organisatie.naam}` }
  return undefined
}

/** De melding als je een klantgebruiker toevoegt en het adres al bestaat. Er is dan niets aangepast. */
export function meldingBestaandAccount(a: BestaandAccount, organizationId: string): string {
  const blok = a.geblokkeerd ? ' Het account is geblokkeerd; geef toegang terug met de knop bij het account als dat de bedoeling is.' : ''
  if (a.role === 'client' && a.organisatie?.id === organizationId) {
    return `Dit mailadres heeft al een account bij deze klant.${blok}`
  }
  const bij =
    a.role === 'staff' || a.role === 'admin'
      ? ' Het hoort bij een collega.'
      : a.organisatie
        ? ` Het hoort bij ${a.organisatie.naam}.`
        : ''
  return `Er bestaat al een account met dit mailadres.${bij} Er is niets aangepast.${blok}`
}

/** Dezelfde melding bij het toevoegen van een collega. */
export function meldingBestaandeCollega(a: BestaandAccount): string {
  if (a.role === 'client') {
    return 'Dit e-mailadres hoort bij een klant. Gebruik voor een collega het werkadres. Er is niets aangepast.'
  }
  const blok = a.geblokkeerd ? ' Het account is geblokkeerd; geef toegang terug op de pagina van de collega.' : ''
  return `Er bestaat al een account met dit mailadres${a.naam ? ` (${a.naam})` : ''}. Er is niets aangepast; wijzig rol of naam op de pagina van de collega.${blok}`
}
