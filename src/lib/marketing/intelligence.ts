import { and, asc, desc, eq, gt, isNull, sql } from 'drizzle-orm'
import { db } from '@/db'
import { aiMeetsets, analyticsConnections, competitors, contacts, deals, organizations, portaalUitnodigingen, users, websiteAanvragen } from '@/db/schema'
import { createLoginToken } from '@/lib/auth'
import { sendUitnodigingEmail, verstuurMelding } from '@/lib/mail'
import { herkenOpnieuw, maandVan, maandenTot, metingenVan, PLATFORMEN, telMetingen, topConcurrenten, zorgVoorMeetset } from '@/lib/ai-vindbaarheid'
import { dealVanAanvraag } from './aanvraag-deal'
import { AanvraagFout, crmGegevens, domeinVan } from './aanvragen-regels'
import {
  UITNODIGING_GELDIG_MINUTEN,
  UITNODIGING_INTERVAL_MS,
  autoUitnodigen,
  besluitGebruiker,
  hulpMail,
  merknamenVoor,
  splitsConcurrenten,
  uitnodigingTekst,
  voornaamVan,
  websiteUrl,
  type IntelligenceStatus,
  type KoppelUitslag,
  type UitnodigingStatus,
} from './intelligence-regels'
import { magMarketing } from './registers'

/* -------------------------------------------------------------------------
   James Robinson Intelligence: alles wat de database raakt.

   Zodra een Intelligence-aanvraag van de website af is, koppelt
   koppelIntelligence hem in één transactie: bedrijf, contactpersoon en deal
   (via dezelfde ontdubbeling als de knop Maak een deal), de status
   Intelligence bij het bedrijf, de concurrenten, een meetset voor
   AI-vindbaarheid en een klantaccount voor het mailadres. Daarna gaat de
   uitnodiging, hooguit één per mailadres per 24 uur.

   Alles is herhaalbaar: wie het twee keer draait, krijgt niets dubbel.
   ------------------------------------------------------------------------- */

type Gebruiker = { id: string; role: string }

export function appUrl(): string | null {
  return process.env.APP_URL?.trim().replace(/\/+$/, '') || null
}

/** Wie een deal krijgt die vanzelf ontstaat: de eerste eigenaar van James Robinson, of niemand. */
async function vasteEigenaar(): Promise<string | null> {
  const [eigenaar] = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.isOwner, true), isNull(users.disabledAt), sql`${users.role} IN ('staff', 'admin')`))
    .orderBy(asc(users.createdAt))
    .limit(1)
  return eigenaar?.id ?? null
}

export type KoppelOpties = {
  /** Wie op de knop drukte. Leeg: vanzelf, bij het afronden. */
  door: Gebruiker | null
  /** auto: volgens INTELLIGENCE_AUTO_UITNODIGEN. ja: altijd (de knop). nee: geen uitnodiging. */
  uitnodigen: 'auto' | 'ja' | 'nee'
}

export async function koppelIntelligence(
  aanvraagId: string,
  opties: KoppelOpties,
  nu = new Date(),
): Promise<{ koppeling: KoppelUitslag; uitnodiging: UitnodigingStatus | null; email: string }> {
  const eigenaar = opties.door?.id ?? (await vasteEigenaar())

  const { koppeling, herkennen, email, voornaam, gebruikerOk } = await db.transaction(async (tx) => {
    const [a] = await tx.select().from(websiteAanvragen).where(eq(websiteAanvragen.id, aanvraagId)).for('update').limit(1)
    if (!a) throw new AanvraagFout('Deze aanvraag bestaat niet meer. Herlaad de lijst.')
    if (a.soort !== 'intelligence') throw new AanvraagFout('Dit is geen Intelligence-aanvraag.')
    const g = crmGegevens(a.antwoorden, a.email)
    const waarschuwingen: string[] = []

    /* --- Het bedrijf: wat al gekoppeld is, anders via de ontdubbeling van Maak een deal --- */
    let orgId = a.organizationId
    let nieuwBedrijf = false
    let contactId: string | null = null
    if (!orgId && a.dealId) {
      const [d] = await tx.select({ organizationId: deals.organizationId }).from(deals).where(eq(deals.id, a.dealId)).limit(1)
      orgId = d?.organizationId ?? null
    }
    if (!orgId) {
      if (a.dealId) {
        // De deal is weg maar de koppeling niet: opnieuw beginnen.
        await tx.update(websiteAanvragen).set({ dealId: null }).where(eq(websiteAanvragen.id, a.id))
        a.dealId = null
      }
      const d = await dealVanAanvraag(tx, a, eigenaar, nu, { dealVerplicht: false })
      orgId = d.organisatie.id
      nieuwBedrijf = d.nieuwBedrijf
      contactId = d.contactId
    } else if (a.organizationId !== orgId) {
      await tx.update(websiteAanvragen).set({ organizationId: orgId, updatedAt: nu }).where(eq(websiteAanvragen.id, a.id))
    }
    if (!contactId) {
      const [c] = await tx
        .select({ id: contacts.id })
        .from(contacts)
        .where(and(eq(contacts.organizationId, orgId), sql`lower(${contacts.email}) = ${a.email}`, isNull(contacts.samengevoegdIn)))
        .limit(1)
      contactId = c?.id ?? null
    }

    /* --- Intelligence bij het bedrijf --- */
    const [org] = await tx
      .select({ id: organizations.id, name: organizations.name, slug: organizations.slug, website: organizations.website, status: organizations.intelligenceStatus })
      .from(organizations)
      .where(eq(organizations.id, orgId))
      .for('update')
      .limit(1)
    if (!org) throw new AanvraagFout('Het bedrijf van deze aanvraag bestaat niet meer.')
    const website = websiteUrl(g.website)
    await tx
      .update(organizations)
      .set({
        ...(org.status === null || org.status === 'gestopt' ? { intelligenceStatus: 'aangevraagd' as const, intelligenceSinds: nu } : {}),
        ...(!org.website && website ? { website } : {}),
        updatedAt: nu,
      })
      .where(eq(organizations.id, org.id))

    /* --- Concurrenten: alleen wat er nog niet staat --- */
    const bestaand = await tx.select({ name: competitors.name }).from(competitors).where(eq(competitors.organizationId, org.id))
    const bekend = new Set(bestaand.map((c) => c.name.trim().toLowerCase()))
    const nieuw = splitsConcurrenten(a.antwoorden.concurrenten).filter((n) => !bekend.has(n.toLowerCase()))
    if (nieuw.length) {
      await tx.insert(competitors).values(nieuw.map((name) => ({ organizationId: org.id, name, createdByUserId: opties.door?.id ?? null, createdAt: nu })))
    }
    const alle = [...bestaand.map((c) => c.name), ...nieuw]

    /* --- De meetset voor AI-vindbaarheid --- */
    const domein = domeinVan(g.website ?? org.website)
    const set = await zorgVoorMeetset(tx, org.id, {
      naam: org.name,
      merknamen: merknamenVoor(g.bedrijf ?? org.name, domein, a.antwoorden.naamvarianten).concat(g.bedrijf && g.bedrijf !== org.name ? [org.name] : []),
      concurrenten: alle,
    })

    /* --- Het klantaccount --- */
    const [account] = await tx
      .select({ id: users.id, role: users.role, organizationId: users.organizationId, disabledAt: users.disabledAt })
      .from(users)
      .where(eq(users.email, a.email))
      .limit(1)
    const besluit = besluitGebruiker(account ?? null, org.id)
    let userId: string | null = account?.id ?? null
    let gebruiker: KoppelUitslag['gebruiker']
    if (besluit.actie === 'nieuw') {
      const [u] = await tx.insert(users).values({ email: a.email, name: g.naam, role: 'client', organizationId: org.id }).returning({ id: users.id })
      userId = u!.id
      gebruiker = 'nieuw'
    } else if (besluit.actie === 'koppel') {
      await tx.update(users).set({ organizationId: org.id }).where(and(eq(users.id, userId!), eq(users.role, 'client'), isNull(users.organizationId)))
      gebruiker = 'gekoppeld'
    } else if (besluit.actie === 'hergebruik') {
      gebruiker = 'bestaand'
    } else {
      waarschuwingen.push(besluit.waarschuwing)
      userId = null
      gebruiker = 'niet'
    }

    // De contactpersoon wijst naar het account, als dat nog niet ergens anders aan hangt.
    if (contactId && userId) {
      const [alGekoppeld] = await tx.select({ id: contacts.id }).from(contacts).where(eq(contacts.userId, userId)).limit(1)
      if (!alGekoppeld) await tx.update(contacts).set({ userId, updatedAt: nu }).where(and(eq(contacts.id, contactId), isNull(contacts.userId)))
    }

    const koppeling: KoppelUitslag = {
      organisatie: { id: org.id, naam: org.name, slug: org.slug, nieuw: nieuwBedrijf },
      concurrenten: { nieuw, totaal: alle.length },
      meetsetId: set.id,
      gebruiker,
      waarschuwingen,
    }
    return { koppeling, herkennen: set.gewijzigd ? set.id : null, email: a.email, voornaam: voornaamVan(g.naam), gebruikerOk: gebruiker !== 'niet' }
  })

  if (herkennen) await herkenOpnieuw(herkennen)

  let uitnodiging: UitnodigingStatus | null = null
  if (opties.uitnodigen !== 'nee') {
    if (!gebruikerOk) uitnodiging = { status: 'geen_account' }
    else if (opties.uitnodigen === 'auto' && !autoUitnodigen()) uitnodiging = { status: 'uit' }
    else uitnodiging = await stuurUitnodiging({ email, organizationId: koppeling.organisatie.id, aanvraagId, doorUserId: opties.door?.id ?? null, voornaam }, nu)
  }
  return { koppeling, uitnodiging, email }
}

/**
 * Verstuurt de uitnodiging met een inloglink die drie dagen werkt. Hooguit
 * één per mailadres per 24 uur: een slot op het mailadres zorgt dat twee
 * tegelijk er niet allebei doorheen glippen. Lukt de mail niet, dan telt hij
 * niet mee, zodat je het meteen opnieuw kunt proberen.
 */
export async function stuurUitnodiging(
  u: { email: string; organizationId: string; aanvraagId: string | null; doorUserId: string | null; voornaam: string | null },
  nu = new Date(),
): Promise<UitnodigingStatus> {
  const email = u.email.trim().toLowerCase()
  const plek = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`portaal-uitnodiging:${email}`}))`)
    const [recent] = await tx
      .select({ op: portaalUitnodigingen.createdAt })
      .from(portaalUitnodigingen)
      .where(and(eq(portaalUitnodigingen.email, email), gt(portaalUitnodigingen.createdAt, new Date(nu.getTime() - UITNODIGING_INTERVAL_MS))))
      .orderBy(desc(portaalUitnodigingen.createdAt))
      .limit(1)
    if (recent) return { al: recent.op, id: null }
    const [rij] = await tx
      .insert(portaalUitnodigingen)
      .values({ email, organizationId: u.organizationId, aanvraagId: u.aanvraagId, doorUserId: u.doorUserId, createdAt: nu })
      .returning({ id: portaalUitnodigingen.id })
    return { al: null, id: rij!.id }
  })
  if (plek.al || !plek.id) return { status: 'al_verstuurd', op: plek.al ?? nu }
  const plekId = plek.id

  const terug = async (reden: string): Promise<UitnodigingStatus> => {
    await db.delete(portaalUitnodigingen).where(eq(portaalUitnodigingen.id, plekId))
    return { status: 'mislukt', reden }
  }

  const token = await createLoginToken(email, null, { geldigMinuten: UITNODIGING_GELDIG_MINUTEN })
  if (token.status === 'unknown_email') return terug('dit adres heeft geen (actief) account.')
  if (token.status === 'rate_limited') return terug('er zijn het afgelopen uur al te veel inloglinks voor dit adres aangevraagd.')

  const basis = appUrl() ?? 'http://localhost:3000'
  const loginUrl = `${basis}/auth/verify?token=${encodeURIComponent(token.token)}`
  const inhoud = uitnodigingTekst({
    voornaam: u.voornaam,
    loginUrl,
    loginPagina: `${basis}/login`,
    geldigDagen: Math.round(UITNODIGING_GELDIG_MINUTEN / (24 * 60)),
  })
  try {
    await sendUitnodigingEmail(email, { ...inhoud, loginUrl })
  } catch (fout) {
    console.warn('[intelligence] uitnodiging niet verstuurd:', fout instanceof Error ? fout.message : 'onbekend')
    return terug('de mail kon niet worden verstuurd. Probeer het later opnieuw.')
  }
  return { status: 'verstuurd' }
}

/* ------------------------------ Het team ------------------------------ */

/** De knop Stuur portaaltoegang bij een aanvraag: koppelt (als dat nog niet was) en verstuurt de uitnodiging. */
export async function stuurPortaaltoegang(aanvraagId: string, door: Gebruiker, nu = new Date()) {
  if (!magMarketing(door.role, 'bewerken')) throw new AanvraagFout('Alleen het team kan portaaltoegang versturen.')
  return koppelIntelligence(aanvraagId, { door, uitnodigen: 'ja' }, nu)
}

/** De Intelligence-status van een bedrijf zetten. Null: geen Intelligence. */
export async function zetIntelligenceStatus(organizationId: string, status: IntelligenceStatus | null, door: Gebruiker, nu = new Date()): Promise<void> {
  if (door.role !== 'staff' && door.role !== 'admin') throw new AanvraagFout('Alleen het team kan de Intelligence-status wijzigen.')
  const [rij] = await db
    .update(organizations)
    .set(
      status === null
        ? { intelligenceStatus: null, intelligenceSinds: null, updatedAt: nu }
        : { intelligenceStatus: status, intelligenceSinds: sql`coalesce(${organizations.intelligenceSinds}, ${nu.toISOString()}::timestamptz)`, updatedAt: nu },
    )
    .where(eq(organizations.id, organizationId))
    .returning({ id: organizations.id })
  if (!rij) throw new AanvraagFout('Dit bedrijf bestaat niet meer. Herlaad de pagina.')
}

/* ------------------------------ De klant ------------------------------ */

export type IntelligenceOverzicht = {
  status: IntelligenceStatus
  sinds: Date
  concurrenten: string[]
  gekoppeld: Set<string>
  ai: {
    maand: string
    platformen: { id: string; naam: string; genoemd: number; totaal: number; besteplek: number | null }[]
    concurrenten: { naam: string; aantal: number }[]
  } | null
}

/** Wat een klant met Intelligence op de startpagina ziet. Geen Intelligence: null. */
export async function leesIntelligence(organizationId: string, nu = new Date()): Promise<IntelligenceOverzicht | null> {
  const [org] = await db
    .select({ status: organizations.intelligenceStatus, sinds: organizations.intelligenceSinds })
    .from(organizations)
    .where(eq(organizations.id, organizationId))
    .limit(1)
  if (!org?.status || !org.sinds) return null

  const [concurrenten, koppelingen, [set]] = await Promise.all([
    db.select({ name: competitors.name }).from(competitors).where(eq(competitors.organizationId, organizationId)).orderBy(asc(competitors.name)),
    db.select({ source: analyticsConnections.source }).from(analyticsConnections).where(and(eq(analyticsConnections.organizationId, organizationId), eq(analyticsConnections.active, true))),
    db.select({ id: aiMeetsets.id }).from(aiMeetsets).where(eq(aiMeetsets.organizationId, organizationId)).orderBy(asc(aiMeetsets.createdAt)).limit(1),
  ])

  let ai: IntelligenceOverzicht['ai'] = null
  if (set) {
    const tot = maandVan(nu)
    const maanden = maandenTot(tot, 6)
    const metingen = await metingenVan(set.id, maanden[0]!, tot)
    const maand = [...new Set(metingen.map((m) => String(m.periode).slice(0, 7)))].sort().at(-1)
    if (maand) {
      const t = telMetingen(metingen)
      ai = {
        maand,
        platformen: PLATFORMEN.map((p) => ({ id: p.id, naam: p.naam, ...t.platform(p.id, maand) })).filter((p) => p.totaal > 0),
        concurrenten: topConcurrenten(metingen, maand),
      }
    }
  }

  return {
    status: org.status,
    sinds: org.sinds,
    concurrenten: concurrenten.map((c) => c.name),
    gekoppeld: new Set(koppelingen.map((k) => k.source)),
    ai,
  }
}

/** De knop Hulp nodig bij koppelen: een mail aan het team. */
export async function vraagHulpBijKoppelen(organizationId: string, email: string, bron: string | null): Promise<void> {
  const [org] = await db.select({ name: organizations.name, slug: organizations.slug }).from(organizations).where(eq(organizations.id, organizationId)).limit(1)
  if (!org) throw new AanvraagFout('Onbekend bedrijf.')
  const m = hulpMail({ bedrijf: org.name, email, bron, appUrl: appUrl(), slug: org.slug })
  const aan = process.env.AANVRAAG_MAIL_AAN?.trim() || 'sales@jamesrobinson.nl'
  await verstuurMelding({ aan, antwoordAan: email, onderwerp: m.onderwerp, tekst: m.tekst })
}
