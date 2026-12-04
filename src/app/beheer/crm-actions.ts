'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { requireStaff } from '@/lib/auth'
import { describeDbError } from '@/lib/db-errors'
import { parseAmountToCents } from '@/lib/money'
import {
  createContact, updateContact, makePrimaryContact, deleteContact,
  createPartner, updatePartner, setPartnerActive, deletePartner,
  linkPartner, updatePartnerLink, unlinkPartner,
  createAccount, updateAccount, deleteAccount,
  updateOrganizationDetails, CrmError, wijzigContactBasis, getContactKaart,
  koppelContactAanBedrijf, ontkoppelContactVanBedrijf, wijzigRolBijBedrijf,
} from '@/lib/crm'
import type { ContactPatch, NewPartner, NewAccount } from '@/lib/crm'
import { volledigeNaam, type Aanhef } from '@/lib/namen'
import { probeerNaarMoneybird } from '@/lib/moneybird/automatisch'
import { db } from '@/db'
import { organizations } from '@/db/schema'
import { eq } from 'drizzle-orm'
import type { ActionResult } from './actions'
import type { Partner } from '@/db/schema'
import { vergeet } from '@/lib/cache'
import { vertrekBijBedrijf, type Bestemming } from '@/lib/vertrek'

const AANHEF_WAARDEN: readonly Aanhef[] = ['heer', 'mevrouw', 'neutraal']

/* Acties voor het CRM-deel. Elke actie begint met requireStaff():
   een server action is een publiek endpoint. */

async function veilig(fn: () => Promise<void>): Promise<ActionResult> {
  try {
    await fn()
    // Er is iets gewijzigd, dus het onthouden dashboard klopt niet meer.
    // Weggooien is hier het goede antwoord: bijwerken zou betekenen dat je
    // per actie moet weten welke cijfers erdoor veranderen, en dat vergeet
    // iemand een keer. Opnieuw ophalen kost een seconde; een verkeerd cijfer
    // op een dashboard kost vertrouwen.
    vergeet()
    return { ok: true }
  } catch (error) {
    // Een bewuste weigering heeft een reden die de gebruiker moet lezen.
    if (error instanceof CrmError) return { ok: false, error: error.message }
    const melding = describeDbError(error)
    if (melding) return { ok: false, error: melding }
    if (error instanceof Error && error.message === 'NEXT_REDIRECT') throw error
    console.error('[crm] onverwachte fout:', error)
    return { ok: false, error: 'Er ging iets mis. Kijk in de serverlogs.' }
  }
}

const tekst = (formData: FormData, naam: string) => String(formData.get(naam) ?? '').trim()

/** Leest een optioneel bedrag. Leeg mag, onzin niet. */
function optioneelBedrag(
  formData: FormData,
  veld: string,
): { ok: true; cents: number | null } | { ok: false; error: string } {
  const raw = tekst(formData, veld)
  if (raw === '') return { ok: true, cents: null }
  const cents = parseAmountToCents(raw)
  if (cents === null || cents <= 0) {
    return { ok: false, error: `"${raw}" is geen geldig bedrag. Bijvoorbeeld: 95,00` }
  }
  return { ok: true, cents }
}

/**
 * De velden van een contactpersoon uit een formulier.
 *
 * Aanmaken en wijzigen lezen hetzelfde formulier. Zouden ze dat elk apart
 * doen, dan werkt een nieuw veld op het ene scherm wel en op het andere niet.
 */
/** Leeg veld is "niet ingevuld", niet nul. */
function getal(f: FormData, n: string): number | null {
  const waarde = String(f.get(n) ?? '').trim()
  if (waarde === '') return null
  const g = Number(waarde)
  return Number.isFinite(g) ? Math.trunc(g) : null
}

/** Alleen waarden die de database kent; al het andere is niet ingevuld. */
function keuze(f: FormData, n: string, toegestaan: readonly string[]): string | null {
  const waarde = String(f.get(n) ?? '').trim()
  return toegestaan.includes(waarde) ? waarde : null
}

function leesContact(
  formData: FormData,
): { ok: true; patch: ContactPatch } | { ok: false; error: string } {
  /* De naam komt in delen binnen en wordt hier samengesteld. Zo staat er
     nooit een volledige naam in de database die iets anders zegt dan de
     losse velden waarop je sorteert of waarmee je een aanhef maakt. */
  const delen = {
    firstName: tekst(formData, 'voornaam') || null,
    infix: tekst(formData, 'tussenvoegsel') || null,
    lastName: tekst(formData, 'achternaam') || null,
  }
  const naam = volledigeNaam(delen)
  if (naam.length < 2) return { ok: false, error: 'Vul in elk geval een voor- of achternaam in.' }

  const aanhefWaarde = tekst(formData, 'aanhef')
  const aanhef = AANHEF_WAARDEN.includes(aanhefWaarde as Aanhef)
    ? (aanhefWaarde as Aanhef)
    : null

  const email = tekst(formData, 'email')
  if (email !== '' && !email.includes('@')) {
    return { ok: false, error: 'Vul een geldig e-mailadres in, of laat het leeg.' }
  }

  return {
    ok: true,
    patch: {
      name: naam,
      firstName: delen.firstName,
      infix: delen.infix,
      lastName: delen.lastName,
      aanhef,
      jobTitle: tekst(formData, 'functie') || null,
      email: email || null,
      phone: tekst(formData, 'telefoon') || null,
      mobile: tekst(formData, 'mobiel') || null,
      linkedinUrl: tekst(formData, 'linkedin') || null,
      department: tekst(formData, 'afdeling') || null,
      birthDay: getal(formData, 'geboortedag'),
      birthMonth: getal(formData, 'geboortemaand'),
      birthYear: getal(formData, 'geboortejaar'),
      preferredChannel: (keuze(formData, 'kanaal', ['mail', 'telefoon', 'whatsapp', 'app']) ??
        null) as never,
      discType: (keuze(formData, 'disc', ['D', 'I', 'S', 'C']) ?? null) as never,
      drinkPreference: keuze(formData, 'drinken', [
        'koffie_zwart',
        'koffie_suiker',
        'koffie_melk',
        'koffie_melk_suiker',
        'cappuccino',
        'latte_macchiato',
        'thee',
        'spa_rood',
        'spa_blauw',
        'anders',
      ]),
      partnerName: tekst(formData, 'partner') || null,
      background: tekst(formData, 'achtergrond') || null,
      hobbies: tekst(formData, 'hobbies') || null,
      isPrimary: formData.get('vast') === 'on',
      receivesInvoices: formData.get('facturen') === 'on',
      // Alleen de formulieren met het vinkje sturen 'eigenaarVeld' mee. Bij de
      // rest (partners) blijft de waarde dan staan in plaats van te verdwijnen.
      isEigenaar: formData.has('eigenaarVeld') ? formData.get('eigenaar') === 'on' : undefined,
      notes: tekst(formData, 'notities') || null,
    },
  }
}

/** Dezelfde afspraak voor partners. */
function leesPartner(
  formData: FormData,
): { ok: true; patch: NewPartner } | { ok: false; error: string } {
  const naam = tekst(formData, 'naam')
  if (naam.length < 2) return { ok: false, error: 'Vul een naam voor de partner in.' }

  const type = tekst(formData, 'type')
  if (!PARTNER_TYPES.includes(type)) return { ok: false, error: 'Kies een soort partner.' }

  const uur = optioneelBedrag(formData, 'uurtarief')
  if (!uur.ok) return uur
  const dag = optioneelBedrag(formData, 'dagtarief')
  if (!dag.ok) return dag

  const termijn = tekst(formData, 'betaaltermijn')
  const termijnDagen = termijn === '' ? null : Number.parseInt(termijn, 10)
  if (termijn !== '' && (!Number.isInteger(termijnDagen) || termijnDagen! <= 0)) {
    return { ok: false, error: 'De betaaltermijn moet een positief aantal dagen zijn.' }
  }

  return {
    ok: true,
    patch: {
      name: naam,
      type: type as Partner['type'],
      contactName: tekst(formData, 'contactpersoon') || null,
      email: tekst(formData, 'email') || null,
      phone: tekst(formData, 'telefoon') || null,
      website: tekst(formData, 'website') || null,
      hourlyRateCents: uur.cents,
      dayRateCents: dag.cents,
      paymentTermDays: termijnDagen,
      agreementNotes: tekst(formData, 'afspraken') || null,
      notes: tekst(formData, 'notities') || null,
    },
  }
}

/* ---------------------------- Contactpersonen --------------------------- */

export async function nieuweContactpersoon(formData: FormData): Promise<ActionResult> {
  await requireStaff()

  const organizationId = tekst(formData, 'organizationId')
  const slug = tekst(formData, 'slug')
  if (!organizationId) return { ok: false, error: 'Onbekende klant.' }

  const gelezen = leesContact(formData)
  if (!gelezen.ok) return gelezen

  return veilig(async () => {
    await createContact({ organizationId, ...gelezen.patch })
    revalidatePath(`/beheer/klanten/${slug}`)
  })
}

export async function wijzigContactpersoon(formData: FormData): Promise<ActionResult> {
  await requireStaff()

  const id = tekst(formData, 'contactId')
  const slug = tekst(formData, 'slug')
  if (!id) return { ok: false, error: 'Onbekende contactpersoon.' }

  const gelezen = leesContact(formData)
  if (!gelezen.ok) return gelezen

  return veilig(async () => {
    await updateContact(id, gelezen.patch)
    revalidatePath(`/beheer/klanten/${slug}`)
  })
}

export async function maakVasteContactpersoon(formData: FormData): Promise<ActionResult> {
  await requireStaff()
  const id = tekst(formData, 'contactId')
  const slug = tekst(formData, 'slug')
  if (!id) return { ok: false, error: 'Onbekende contactpersoon.' }

  return veilig(async () => {
    await makePrimaryContact(id)
    revalidatePath(`/beheer/klanten/${slug}`)
  })
}

export async function verwijderContactpersoon(formData: FormData): Promise<ActionResult> {
  await requireStaff()
  const id = tekst(formData, 'contactId')
  const slug = tekst(formData, 'slug')
  if (!id) return { ok: false, error: 'Onbekende contactpersoon.' }

  return veilig(async () => {
    await deleteContact(id)
    revalidatePath(`/beheer/klanten/${slug}`)
  })
}

/* --------------------- Contactpersonen bij een partner -------------------
   Dezelfde tabel, hetzelfde formulier, ander vakje waar hij aan hangt. De
   acties staan apart omdat ze een ander scherm moeten verversen. */

export async function nieuwPartnerContact(formData: FormData): Promise<ActionResult> {
  await requireStaff()

  const partnerId = tekst(formData, 'partnerId')
  if (!partnerId) return { ok: false, error: 'Onbekende partner.' }

  const gelezen = leesContact(formData)
  if (!gelezen.ok) return gelezen

  return veilig(async () => {
    await createContact({ partnerId, ...gelezen.patch })
    revalidatePath('/beheer/partners')
    revalidatePath('/beheer/crm')
  })
}

export async function wijzigPartnerContact(formData: FormData): Promise<ActionResult> {
  await requireStaff()

  const id = tekst(formData, 'contactId')
  if (!id) return { ok: false, error: 'Onbekende contactpersoon.' }

  const gelezen = leesContact(formData)
  if (!gelezen.ok) return gelezen

  return veilig(async () => {
    await updateContact(id, gelezen.patch)
    revalidatePath('/beheer/partners')
    revalidatePath('/beheer/crm')
  })
}

export async function verwijderPartnerContact(formData: FormData): Promise<ActionResult> {
  await requireStaff()
  const id = tekst(formData, 'contactId')
  if (!id) return { ok: false, error: 'Onbekende contactpersoon.' }

  return veilig(async () => {
    await deleteContact(id)
    revalidatePath('/beheer/partners')
    revalidatePath('/beheer/crm')
  })
}

/* --------------------------- Bedrijfsgegevens --------------------------- */

export async function bedrijfsgegevens(formData: FormData): Promise<ActionResult> {
  await requireStaff()

  const organizationId = tekst(formData, 'organizationId')
  const slug = tekst(formData, 'slug')
  if (!organizationId) return { ok: false, error: 'Onbekende klant.' }

  const status = tekst(formData, 'status')
  if (!['prospect', 'client', 'former'].includes(status)) {
    return { ok: false, error: 'Kies een geldige status.' }
  }

  // Alleen als het veld in het formulier staat; leeg mag de naam niet zijn.
  const naam = formData.has('bedrijfsnaamCrm') ? tekst(formData, 'bedrijfsnaamCrm') : undefined
  if (naam !== undefined && naam.length < 2) return { ok: false, error: 'Vul de naam van het bedrijf in.' }

  const sinds = tekst(formData, 'klantSinds')
  let clientSince: Date | null = null
  if (sinds !== '') {
    const parsed = new Date(sinds)
    if (Number.isNaN(parsed.getTime())) return { ok: false, error: 'De datum is niet geldig.' }
    clientSince = parsed
  }

  return veilig(async () => {
    const [voor] = await db.select({ status: organizations.status }).from(organizations).where(eq(organizations.id, organizationId))
    await updateOrganizationDetails(organizationId, {
      name: naam,
      status: status as 'prospect' | 'client' | 'former',
      industry: tekst(formData, 'branche') || null,
      kvkNumber: tekst(formData, 'kvk') || null,
      vatNumber: tekst(formData, 'btw') || null,
      website: tekst(formData, 'website') || null,
      phone: tekst(formData, 'telefoon') || null,
      email: tekst(formData, 'email') || null,
      addressLine: tekst(formData, 'adres') || null,
      postalCode: tekst(formData, 'postcode') || null,
      city: tekst(formData, 'plaats') || null,
      clientSince,
      notes: tekst(formData, 'notities') || null,

      region: tekst(formData, 'regio') || null,
      legalForm: keuze(formData, 'rechtsvorm', [
        'eenmanszaak',
        'vof',
        'maatschap',
        'cv',
        'bv',
        'nv',
        'stichting',
        'vereniging',
        'overheid',
        'anders',
      ]) as never,
      foundedOn: datum(formData, 'opgericht'),
      relationHealth: keuze(formData, 'gezondheid', [
        'uitstekend',
        'goed',
        'aandacht',
        'zorgelijk',
      ]) as never,
      coreActivity: tekst(formData, 'kernactiviteit') || null,
      employeeCount: getal(formData, 'medewerkers'),
      annualRevenueCents: bedragOfNull(formData, 'jaaromzet'),
      linkedinUrl: tekst(formData, 'linkedin') || null,
      facebookUrl: tekst(formData, 'facebook') || null,
      instagramUrl: tekst(formData, 'instagram') || null,
      youtubeUrl: tekst(formData, 'youtube') || null,
      tiktokUrl: tekst(formData, 'tiktok') || null,
      previousAgencies: tekst(formData, 'vorigebureaus') || null,
      alertOn: tekst(formData, 'alert') || null,

      invoiceEmail: tekst(formData, 'factuurmail') || null,
      // Hangt het bedrijf aan Moneybird, dan staat het veld niet in het formulier en blijft het klantnummer staan.
      customerNumber: formData.has('klantnummer') ? tekst(formData, 'klantnummer') || null : undefined,
      klantType: keuze(formData, 'klanttype', ['bedrijf', 'particulier']) as never,
      verzendmethode: keuze(formData, 'verzendmethode', ['email', 'peppol', 'zelf']) as never,
      projectNumber: tekst(formData, 'projectnummer') || null,
      invoiceAttn: tekst(formData, 'tavfacturen') || null,
    })
    // Wordt het bedrijf nu klant, dan in Moneybird zetten (of koppelen als het er al staat).
    if (status === 'client' && voor && voor.status !== 'client') await probeerNaarMoneybird(organizationId)
    revalidatePath(`/beheer/klanten/${slug}`)
    revalidatePath('/beheer/klanten')
  })
}

/** Een datumveld uit de browser; op de middag om tijdzones te ontlopen. */
function datum(f: FormData, n: string): Date | null {
  const waarde = tekst(f, n)
  if (waarde === '') return null
  const d = new Date(`${waarde}T12:00:00`)
  return Number.isNaN(d.getTime()) ? null : d
}

/** Een bedrag in centen, of null. Een onleesbaar bedrag telt als niet ingevuld. */
function bedragOfNull(f: FormData, n: string): number | null {
  const waarde = tekst(f, n)
  if (waarde === '') return null
  return parseAmountToCents(waarde)
}

/* ---------------------------- Accountregister --------------------------- */

/**
 * De velden van een account uit een formulier.
 *
 * Let op het vangnet onderaan: er is geen wachtwoordveld, maar iemand kan er
 * een in de notities zetten. Dat is precies de gewoonte die dit register
 * moet voorkomen, dus die invoer wordt geweigerd.
 */
function leesAccount(
  formData: FormData,
):
  | { ok: true; patch: Omit<NewAccount, 'organizationId'> & { active: boolean } }
  | { ok: false; error: string } {
  const naam = tekst(formData, 'naam')
  if (naam.length < 2) return { ok: false, error: 'Vul een naam voor het account in.' }

  const eigenaar = tekst(formData, 'eigenaar')
  if (!['client', 'agency', 'shared'].includes(eigenaar)) {
    return { ok: false, error: 'Kies wie eigenaar van het account is.' }
  }

  const notities = tekst(formData, 'notities')
  if (/wachtwoord|password|pwd\s*[:=]/i.test(notities)) {
    return {
      ok: false,
      error:
        'Zet geen wachtwoord in de notities. Bewaar het in de wachtwoordmanager en vul hier alleen de verwijzing in.',
    }
  }

  return {
    ok: true,
    patch: {
      name: naam,
      system: tekst(formData, 'systeem') || null,
      url: tekst(formData, 'url') || null,
      loginHint: tekst(formData, 'inlognaam') || null,
      owner: eigenaar as 'client' | 'agency' | 'shared',
      vaultReference: tekst(formData, 'kluis') || null,
      hasMfa: formData.get('mfa') === 'on',
      mfaNotes: tekst(formData, 'mfaNotities') || null,
      notes: notities || null,
      active: formData.get('inactief') !== 'on',
    },
  }
}

export async function nieuwAccount(formData: FormData): Promise<ActionResult> {
  await requireStaff()

  const organizationId = tekst(formData, 'organizationId')
  const slug = tekst(formData, 'slug')
  if (!organizationId) return { ok: false, error: 'Onbekende klant.' }

  const gelezen = leesAccount(formData)
  if (!gelezen.ok) return gelezen

  return veilig(async () => {
    await createAccount({ organizationId, ...gelezen.patch })
    revalidatePath(`/beheer/klanten/${slug}`)
  })
}

export async function wijzigAccount(formData: FormData): Promise<ActionResult> {
  await requireStaff()

  const id = tekst(formData, 'accountId')
  const slug = tekst(formData, 'slug')
  if (!id) return { ok: false, error: 'Onbekend account.' }

  const gelezen = leesAccount(formData)
  if (!gelezen.ok) return gelezen

  return veilig(async () => {
    await updateAccount(id, gelezen.patch)
    revalidatePath(`/beheer/klanten/${slug}`)
  })
}

export async function verwijderAccount(formData: FormData): Promise<ActionResult> {
  await requireStaff()
  const id = tekst(formData, 'accountId')
  const slug = tekst(formData, 'slug')
  if (!id) return { ok: false, error: 'Onbekend account.' }

  return veilig(async () => {
    await deleteAccount(id)
    revalidatePath(`/beheer/klanten/${slug}`)
  })
}

/* ------------------------------- Partners ------------------------------- */

const PARTNER_TYPES = [
  'photographer', 'videographer', 'printer', 'developer',
  'copywriter', 'translator', 'designer', 'other',
]

export async function nieuwePartner(formData: FormData): Promise<ActionResult> {
  await requireStaff()

  const gelezen = leesPartner(formData)
  if (!gelezen.ok) return gelezen

  return veilig(async () => {
    await createPartner(gelezen.patch)
    revalidatePath('/beheer/partners')
  })
}

export async function wijzigPartner(formData: FormData): Promise<ActionResult> {
  await requireStaff()

  const id = tekst(formData, 'partnerId')
  if (!id) return { ok: false, error: 'Onbekende partner.' }

  const gelezen = leesPartner(formData)
  if (!gelezen.ok) return gelezen

  return veilig(async () => {
    await updatePartner(id, gelezen.patch)
    revalidatePath('/beheer/partners')
    // Het tarief van een partner staat ook op de klantpagina's.
    revalidatePath('/beheer/klanten', 'layout')
  })
}

/** Zet een partner aan of uit. Uit betekent: niet meer kiesbaar, wel in de cijfers. */
export async function wisselPartnerActief(formData: FormData): Promise<ActionResult> {
  await requireStaff()

  const id = tekst(formData, 'partnerId')
  if (!id) return { ok: false, error: 'Onbekende partner.' }

  return veilig(async () => {
    await setPartnerActive(id, tekst(formData, 'actief') === 'ja')
    revalidatePath('/beheer/partners')
  })
}

export async function verwijderPartner(formData: FormData): Promise<ActionResult> {
  await requireStaff()

  const id = tekst(formData, 'partnerId')
  if (!id) return { ok: false, error: 'Onbekende partner.' }

  return veilig(async () => {
    await deletePartner(id)
    revalidatePath('/beheer/partners')
  })
}

export async function koppelPartner(formData: FormData): Promise<ActionResult> {
  await requireStaff()

  const organizationId = tekst(formData, 'organizationId')
  const partnerId = tekst(formData, 'partnerId')
  const slug = tekst(formData, 'slug')
  const rol = tekst(formData, 'rol')

  if (!organizationId || !partnerId) return { ok: false, error: 'Kies een partner.' }
  if (rol.length < 2) {
    return { ok: false, error: 'Vul een rol in, bijvoorbeeld Huisfotograaf.' }
  }

  const tarief = optioneelBedrag(formData, 'tarief')
  if (!tarief.ok) return tarief

  return veilig(async () => {
    await linkPartner({
      organizationId,
      partnerId,
      role: rol,
      customHourlyRateCents: tarief.cents,
      notes: tekst(formData, 'notities') || null,
    })
    revalidatePath(`/beheer/klanten/${slug}`)
    revalidatePath('/beheer/partners')
  })
}

export async function wijzigKoppeling(formData: FormData): Promise<ActionResult> {
  await requireStaff()

  const linkId = tekst(formData, 'linkId')
  const slug = tekst(formData, 'slug')
  const rol = tekst(formData, 'rol')

  if (!linkId) return { ok: false, error: 'Onbekende koppeling.' }
  if (rol.length < 2) {
    return { ok: false, error: 'Vul een rol in, bijvoorbeeld Huisfotograaf.' }
  }

  const tarief = optioneelBedrag(formData, 'tarief')
  if (!tarief.ok) return tarief

  return veilig(async () => {
    await updatePartnerLink(linkId, {
      role: rol,
      customHourlyRateCents: tarief.cents,
      notes: tekst(formData, 'notities') || null,
    })
    revalidatePath(`/beheer/klanten/${slug}`)
    revalidatePath('/beheer/partners')
  })
}

export async function ontkoppelPartner(formData: FormData): Promise<ActionResult> {
  await requireStaff()
  const linkId = tekst(formData, 'linkId')
  const slug = tekst(formData, 'slug')
  if (!linkId) return { ok: false, error: 'Onbekende koppeling.' }

  return veilig(async () => {
    await unlinkPartner(linkId)
    revalidatePath(`/beheer/klanten/${slug}`)
    revalidatePath('/beheer/partners')
  })
}

/* --- Kinderen van een contactpersoon ------------------------------------- */

export async function nieuwKind(formData: FormData): Promise<ActionResult> {
  await requireStaff()

  const contactId = tekst(formData, 'contactId')
  const slug = tekst(formData, 'slug')
  if (!contactId) return { ok: false, error: 'Onbekende contactpersoon.' }

  const naam = tekst(formData, 'kindnaam')
  if (naam.length < 1) return { ok: false, error: 'Vul de naam van het kind in.' }

  return veilig(async () => {
    const { addKind } = await import('@/lib/crm')
    await addKind({
      contactId,
      name: naam,
      birthDay: getal(formData, 'kinddag'),
      birthMonth: getal(formData, 'kindmaand'),
      birthYear: getal(formData, 'kindjaar'),
      notes: tekst(formData, 'kindnotitie') || null,
    })
    revalidatePath(`/beheer/klanten/${slug}`)
  })
}

export async function wisKind(formData: FormData): Promise<ActionResult> {
  await requireStaff()

  const id = tekst(formData, 'kindId')
  const slug = tekst(formData, 'slug')
  if (!id) return { ok: false, error: 'Onbekend kind.' }

  return veilig(async () => {
    const { verwijderKind } = await import('@/lib/crm')
    await verwijderKind(id)
    revalidatePath(`/beheer/klanten/${slug}`)
  })
}

/* --- Vestigingen, concurrenten en doelen --------------------------------- */

export async function nieuweVestiging(formData: FormData): Promise<ActionResult> {
  await requireStaff()
  const organizationId = tekst(formData, 'organizationId')
  const slug = tekst(formData, 'slug')
  if (!organizationId) return { ok: false, error: 'Onbekende klant.' }

  return veilig(async () => {
    const { addVestiging } = await import('@/lib/crm')
    await addVestiging({
      organizationId,
      name: tekst(formData, 'vestigingnaam'),
      addressLine: tekst(formData, 'vestigingadres') || null,
      postalCode: tekst(formData, 'vestigingpostcode') || null,
      city: tekst(formData, 'vestigingplaats') || null,
      phone: tekst(formData, 'vestigingtelefoon') || null,
      notes: null,
    })
    revalidatePath(`/beheer/klanten/${slug}`)
  })
}

export async function wisVestiging(formData: FormData): Promise<ActionResult> {
  await requireStaff()
  const id = tekst(formData, 'vestigingId')
  const slug = tekst(formData, 'slug')
  if (!id) return { ok: false, error: 'Onbekende vestiging.' }
  return veilig(async () => {
    const { verwijderVestiging } = await import('@/lib/crm')
    await verwijderVestiging(id)
    revalidatePath(`/beheer/klanten/${slug}`)
  })
}

export async function nieuweConcurrent(formData: FormData): Promise<ActionResult> {
  const staff = await requireStaff()
  const organizationId = tekst(formData, 'organizationId')
  const slug = tekst(formData, 'slug')
  if (!organizationId) return { ok: false, error: 'Onbekende klant.' }

  return veilig(async () => {
    const { addConcurrent } = await import('@/lib/crm')
    await addConcurrent({
      organizationId,
      name: tekst(formData, 'concurrentnaam'),
      website: tekst(formData, 'concurrentwebsite') || null,
      notes: tekst(formData, 'concurrentnotitie') || null,
      createdByUserId: staff.id,
    })
    revalidatePath(`/beheer/klanten/${slug}`)
    revalidatePath('/beheer/concurrenten')
  })
}

export async function wisConcurrent(formData: FormData): Promise<ActionResult> {
  await requireStaff()
  const id = tekst(formData, 'concurrentId')
  const slug = tekst(formData, 'slug')
  if (!id) return { ok: false, error: 'Onbekende concurrent.' }
  return veilig(async () => {
    const { verwijderConcurrent } = await import('@/lib/crm')
    await verwijderConcurrent(id)
    revalidatePath(`/beheer/klanten/${slug}`)
    revalidatePath('/beheer/concurrenten')
  })
}

export async function nieuwDoel(formData: FormData): Promise<ActionResult> {
  const staff = await requireStaff()
  const organizationId = tekst(formData, 'organizationId')
  const slug = tekst(formData, 'slug')
  if (!organizationId) return { ok: false, error: 'Onbekende klant.' }

  return veilig(async () => {
    const { addDoel } = await import('@/lib/crm')
    await addDoel({
      organizationId,
      title: tekst(formData, 'doeltitel'),
      notes: tekst(formData, 'doelnotitie') || null,
      targetOn: datum(formData, 'doeldatum'),
      createdByUserId: staff.id,
    })
    revalidatePath(`/beheer/klanten/${slug}`)
  })
}

export async function wisselDoel(formData: FormData): Promise<ActionResult> {
  await requireStaff()
  const id = tekst(formData, 'doelId')
  const slug = tekst(formData, 'slug')
  if (!id) return { ok: false, error: 'Onbekend doel.' }
  return veilig(async () => {
    const { zetDoelBehaald } = await import('@/lib/crm')
    await zetDoelBehaald(id, tekst(formData, 'behaald') === 'ja')
    revalidatePath(`/beheer/klanten/${slug}`)
  })
}

export async function wisDoel(formData: FormData): Promise<ActionResult> {
  await requireStaff()
  const id = tekst(formData, 'doelId')
  const slug = tekst(formData, 'slug')
  if (!id) return { ok: false, error: 'Onbekend doel.' }
  return veilig(async () => {
    const { verwijderDoel } = await import('@/lib/crm')
    await verwijderDoel(id)
    revalidatePath(`/beheer/klanten/${slug}`)
  })
}

/* ------------------------------ Adresboek --------------------------------
   Contacten toevoegen en wijzigen zonder eerst een klant te openen. Een
   bedrijf kiezen mag, hoeft niet. Iedereen van het team kan dit. */

function leesBasis(formData: FormData) {
  const delen = {
    firstName: tekst(formData, 'voornaam') || null,
    infix: tekst(formData, 'tussenvoegsel') || null,
    lastName: tekst(formData, 'achternaam') || null,
  }
  const naam = volledigeNaam(delen)
  if (naam.length < 2) return { ok: false as const, error: 'Vul in elk geval een voor- of achternaam in.' }
  const email = tekst(formData, 'email')
  if (email !== '' && !email.includes('@')) return { ok: false as const, error: 'Vul een geldig e-mailadres in, of laat het leeg.' }
  return {
    ok: true as const,
    basis: {
      name: naam,
      ...delen,
      jobTitle: tekst(formData, 'functie') || null,
      companyName: tekst(formData, 'bedrijfsnaam') || null,
      email: email || null,
      phone: tekst(formData, 'telefoon') || null,
      mobile: tekst(formData, 'mobiel') || null,
      linkedinUrl: tekst(formData, 'linkedin') || null,
      notes: tekst(formData, 'notities') || null,
    },
    organizationId: tekst(formData, 'organizationId') || null,
  }
}

export async function nieuwContact(formData: FormData): Promise<ActionResult> {
  await requireStaff()
  const g = leesBasis(formData)
  if (!g.ok) return g
  let id: string | null = null
  const r = await veilig(async () => {
    const c = await createContact({ ...g.basis, organizationId: g.organizationId, companyName: g.organizationId ? null : g.basis.companyName })
    id = c.id
    revalidatePath('/beheer/crm')
  })
  if (r.ok && id) redirect(`/beheer/crm/${id}`)
  return r
}

export async function wijzigContact(formData: FormData): Promise<ActionResult> {
  await requireStaff()
  const id = tekst(formData, 'contactId')
  if (!id) return { ok: false, error: 'Onbekende contactpersoon.' }
  const g = leesBasis(formData)
  if (!g.ok) return g
  const kaart = await getContactKaart(id)
  if (!kaart) return { ok: false, error: 'Contactpersoon niet gevonden.' }
  return veilig(async () => {
    await wijzigContactBasis(id, {
      ...g.basis,
      // Een partnercontact houdt zijn partner; de keuze staat dan niet op het scherm.
      organizationId: kaart.partner ? undefined : g.organizationId,
      companyName: g.organizationId ? null : g.basis.companyName,
    })
    revalidatePath('/beheer/crm')
    revalidatePath(`/beheer/crm/${id}`)
    if (kaart.organisatie) revalidatePath(`/beheer/klanten/${kaart.organisatie.slug}`)
  })
}

export async function verwijderContact(formData: FormData): Promise<ActionResult> {
  await requireStaff()
  const id = tekst(formData, 'contactId')
  if (!id) return { ok: false, error: 'Onbekende contactpersoon.' }
  const r = await veilig(async () => {
    await deleteContact(id)
    revalidatePath('/beheer/crm')
  })
  if (r.ok) redirect('/beheer/crm')
  return r
}

/* ------------------- Een persoon bij meerdere bedrijven ------------------- */

function ververs(contactId: string) {
  revalidatePath(`/beheer/crm/${contactId}`)
  revalidatePath('/beheer/crm')
  revalidatePath('/beheer/klanten', 'layout')
}

export async function koppelAanBedrijf(formData: FormData): Promise<ActionResult> {
  await requireStaff()
  const contactId = tekst(formData, 'contactId')
  const organizationId = tekst(formData, 'organizationId')
  if (!contactId) return { ok: false, error: 'Kies een persoon.' }
  if (!organizationId) return { ok: false, error: 'Kies een bedrijf.' }
  return veilig(async () => {
    await koppelContactAanBedrijf(contactId, organizationId, tekst(formData, 'rol'))
    ververs(contactId)
  })
}

export async function wijzigRolBijBedrijfActie(formData: FormData): Promise<ActionResult> {
  await requireStaff()
  const contactId = tekst(formData, 'contactId')
  return veilig(async () => {
    await wijzigRolBijBedrijf(contactId, tekst(formData, 'organizationId'), tekst(formData, 'rol'))
    ververs(contactId)
  })
}

export async function ontkoppelVanBedrijf(formData: FormData): Promise<ActionResult> {
  await requireStaff()
  const contactId = tekst(formData, 'contactId')
  return veilig(async () => {
    await ontkoppelContactVanBedrijf(contactId, tekst(formData, 'organizationId'))
    ververs(contactId)
  })
}

/* ------------------------- Vertrekt bij een bedrijf ------------------------ */

export async function vertrekActie(formData: FormData): Promise<ActionResult> {
  const user = await requireStaff()
  const contactId = tekst(formData, 'contactId')
  const organizationId = tekst(formData, 'organizationId')
  if (!contactId) return { ok: false, error: 'Onbekende contactpersoon.' }
  if (!organizationId) return { ok: false, error: 'Kies het bedrijf waar ze weggaat.' }
  const naar = tekst(formData, 'naar')
  let bestemming: Bestemming
  if (naar === 'crm') {
    const id = tekst(formData, 'naarOrganizationId')
    if (!id) return { ok: false, error: 'Kies het nieuwe bedrijf, of kies een andere optie.' }
    bestemming = { soort: 'crm', organizationId: id }
  } else if (naar === 'tekst') {
    bestemming = { soort: 'tekst', naam: tekst(formData, 'naarNaam'), alsLead: formData.get('alsLead') !== null }
  } else bestemming = { soort: 'onbekend' }
  const d = tekst(formData, 'datum')
  const datum = d ? new Date(`${d}T12:00:00`) : undefined
  if (datum && Number.isNaN(datum.getTime())) return { ok: false, error: 'Die datum klopt niet.' }

  return veilig(async () => {
    await vertrekBijBedrijf(contactId, organizationId, { datum, bestemming }, user)
    ververs(contactId)
    revalidatePath('/beheer')
    revalidatePath('/beheer/pijplijn')
  })
}
