import { and, asc, eq, getTableColumns, isNull, sql } from 'drizzle-orm'
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core'
import { db } from '@/db'
import { activities, contacts, organizations, users } from '@/db/schema'
import { PG_UNIQUE_VIOLATION, readPostgresError } from './db-errors'

/* -------------------------------------------------------------------------
   Dubbele bedrijven, contactpersonen en klantaccounts samenvoegen.

   De afspraak: er raakt niets kwijt.
   - Alles wat naar het opgaande record wijst, gaat naar het blijvende. Welke
     tabellen dat zijn, lezen we uit de database zelf (de foreign keys), zodat
     een nieuwe tabel vanzelf meegaat in plaats van vergeten te worden.
   - Lege velden van het blijvende record worden aangevuld; gevulde velden
     blijven staan. Verschillen worden gemeld.
   - Botst een rij op een unieke regel (bijvoorbeeld één koppeling per bron),
     dan wint het blijvende record en blijft die rij bij het opgaande staan.
     Ook dat wordt gemeld.
   - Wat niet veilig samen kan (twee Moneybird-contacten, twee lopende
     abonnementen, twee wallets met boekingen), weigeren we met een reden.
   - Het opgaande record wordt niet verwijderd maar gearchiveerd, met
     samengevoegdIn als verwijzing. Zo kun je altijd terugzien wat er stond.
   - Collega's (staff en admin) worden nooit samengevoegd of verplaatst.

   De voorvertoning voert precies hetzelfde uit in een transactie die daarna
   wordt teruggedraaid. Wat je ziet, is dus wat er gebeurt.
   ------------------------------------------------------------------------- */

export type Soort = 'bedrijf' | 'contact' | 'account'
export const SOORTEN: Soort[] = ['bedrijf', 'contact', 'account']

export class SamenvoegFout extends Error {}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]
type Door = { id: string; role: string }

export type Kant = { id: string; naam: string; slug: string | null; organisatie: { id: string; naam: string; slug: string } | null }

export type Verslag = {
  soort: Soort
  blijft: Kant
  gaatOp: Kant
  /** Redenen waarom het niet kan. Leeg: het kan. */
  geweigerd: string[]
  /** Wat er naar het blijvende record gaat, per onderdeel. */
  verhuist: { wat: string; aantal: number }[]
  /** Wat bij het opgaande record blijft, omdat het blijvende er al een heeft. */
  achtergebleven: { wat: string; aantal: number }[]
  /** Lege velden van het blijvende record die worden aangevuld. */
  aangevuld: { veld: string; waarde: string }[]
  /** Velden die bij allebei gevuld zijn en verschillen: het blijvende wint. */
  verschillen: { veld: string; blijft: string; gaatOp: string }[]
  opmerkingen: string[]
}

/* ------------------------------ Labels ------------------------------ */

const TABEL_LABEL: Record<string, string> = {
  accounts: 'Accounts',
  activities: 'Tijdlijn',
  ai_meetsets: 'Meetsets AI-vindbaarheid',
  analytics_connections: 'Koppelingen (Analytics, Ads, Search Console)',
  brand_colors: 'Merkkleuren',
  brand_files: 'Merkbestanden',
  brand_fonts: 'Lettertypes',
  brand_stylesheets: 'Stylesheet',
  brand_text_styles: 'Tekststijlen',
  brand_voices: 'Tone of voice',
  business_profile_daily: 'Bedrijfsprofiel-cijfers per dag',
  campaign_contacts: 'Campagnes',
  campaigns: 'Campagnes',
  client_forms: 'Formulieren',
  client_journey_items: 'Klantreis (afgevinkt)',
  competitors: 'Concurrenten',
  contact_children: 'Kinderen',
  contact_organizations: 'Koppelingen met andere bedrijven',
  contacts: 'Contactpersonen',
  deals: 'Deals',
  employer_settings: 'Salarisadministratie-contact',
  invoices: 'Facturen',
  klant_afspraken: 'Afspraken',
  klant_merken: 'Merken',
  marketing_clients: 'Klant op de website',
  organization_audiences: 'Doelgroepen',
  organization_goals: 'Doelen',
  organization_locations: 'Vestigingen',
  organization_owners: 'Aanspreekpartners',
  organization_partners: 'Partners',
  organization_profiles: 'Klantprofiel',
  organization_tags: 'Labels',
  organizations: 'Eerder samengevoegde bedrijven',
  partner_aanvragen: 'Partneraanvragen',
  performance_daily: 'Performancecijfers per dag',
  portaal_uitnodigingen: 'Portaaluitnodigingen',
  proposals: 'Voorstellen',
  quotes: 'Offertes',
  report_actions: 'Acties uit rapportages',
  seo_daily: 'SEO-cijfers per dag',
  subscriptions: 'Abonnementen',
  uiting_checks: 'Uitingen',
  users: 'Klantaccounts',
  wallets: 'Wallets',
  website_aanvragen: 'Aanvragen van de website',
}

const STANDAARD_KOLOM: Record<string, string> = { organizations: 'organization_id', contacts: 'contact_id', users: 'user_id' }

function tabelLabel(doel: string, tabel: string, kolom: string): string {
  if (tabel === doel) {
    return doel === 'organizations' ? 'Eerder samengevoegde bedrijven' : doel === 'contacts' ? 'Eerder samengevoegde contactpersonen' : 'Eerder samengevoegde accounts'
  }
  const basis = TABEL_LABEL[tabel] ?? tabel.replace(/_/g, ' ')
  return kolom === STANDAARD_KOLOM[doel] ? basis : `${basis} (${kolom.replace(/_/g, ' ')})`
}

const VELD_LABEL: Record<string, string> = {
  logoImageId: 'Logo',
  avatarImageId: 'Foto',
  clickupCompanyId: 'ClickUp-bedrijf',
  industry: 'Branche',
  kvkNumber: 'Kvk-nummer',
  vatNumber: 'Btw-nummer',
  website: 'Website',
  phone: 'Telefoon',
  mobile: 'Mobiel',
  email: 'E-mail',
  addressLine: 'Adres',
  postalCode: 'Postcode',
  city: 'Plaats',
  clientSince: 'Klant sinds',
  mainGoal: 'Hoofddoel',
  liveOn: 'Live sinds',
  notes: 'Notities',
  customerNumber: 'Klantnummer',
  klantType: 'Klanttype',
  moneybirdContactId: 'Moneybird-contact',
  walletFacturenVanaf: 'Wallet-facturen vanaf',
  walletClickupListId: 'ClickUp-lijst van de wallet',
  moneybirdRetainerFactuurIds: 'Retainerfacturen in Moneybird',
  verzendmethode: 'Verzendmethode',
  projectNumber: 'Projectnummer',
  invoiceEmail: 'Factuurmail',
  invoiceAddressLine: 'Factuuradres',
  invoicePostalCode: 'Factuurpostcode',
  invoiceCity: 'Factuurplaats',
  invoiceReference: 'Factuurreferentie',
  invoiceAttn: 'Factuur t.a.v.',
  paymentTermDays: 'Betaaltermijn',
  region: 'Regio',
  legalForm: 'Rechtsvorm',
  foundedOn: 'Opgericht',
  relationHealth: 'Gezondheid van de relatie',
  coreActivity: 'Kernactiviteit',
  employeeCount: 'Aantal medewerkers',
  annualRevenueCents: 'Jaaromzet',
  linkedinUrl: 'LinkedIn',
  facebookUrl: 'Facebook',
  instagramUrl: 'Instagram',
  youtubeUrl: 'YouTube',
  tiktokUrl: 'TikTok',
  previousAgencies: 'Vorige bureaus',
  alertOn: 'Let op',
  leadSource: 'Bron',
  nextActionOn: 'Volgende actie op',
  nextActionNote: 'Volgende actie',
  intelligenceStatus: 'Intelligence',
  intelligenceSinds: 'Intelligence sinds',
  companyName: 'Bedrijfsnaam',
  firstName: 'Voornaam',
  infix: 'Tussenvoegsel',
  lastName: 'Achternaam',
  aanhef: 'Aanhef',
  jobTitle: 'Functie',
  department: 'Afdeling',
  birthDay: 'Verjaardag (dag)',
  birthMonth: 'Verjaardag (maand)',
  birthYear: 'Geboortejaar',
  preferredChannel: 'Voorkeurskanaal',
  discType: 'DISC',
  drinkPreference: 'Drinkt graag',
  partnerName: 'Naam partner',
  background: 'Achtergrond',
  hobbies: 'Hobby’s',
  userId: 'Inlogaccount',
  name: 'Naam',
  emergencyContactName: 'Noodcontact',
  emergencyContactPhone: 'Telefoon noodcontact',
  emergencyContactRelation: 'Relatie noodcontact',
}

/* ------------------------------ Velden aanvullen ------------------------------ */

export function isLeeg(v: unknown): boolean {
  return v === null || v === undefined || (typeof v === 'string' && v.trim() === '') || (Array.isArray(v) && v.length === 0)
}

function gelijk(a: unknown, b: unknown): boolean {
  if (typeof a === 'string' && typeof b === 'string') return a.trim().toLowerCase() === b.trim().toLowerCase()
  return JSON.stringify(a) === JSON.stringify(b)
}

function alsTekst(v: unknown): string {
  if (v instanceof Date) return v.toISOString().slice(0, 10)
  if (Array.isArray(v)) return v.join(', ')
  if (v !== null && typeof v === 'object') return JSON.stringify(v)
  return String(v)
}

type VeldRegels = {
  /** Velden die nooit worden aangevuld (sleutels, namen, status, tijdstempels). */
  nooit: Set<string>
  /** Als dit gezet is: alleen deze velden. */
  alleen?: Set<string>
  /** Velden die alleen samen kloppen: alleen aanvullen als ze bij het blijvende allemaal leeg zijn. */
  groepen: string[][]
  /** Velden met een unieke index: eerst leeg bij het opgaande record, dan pas bij het blijvende. */
  uniek: Set<string>
}

/**
 * Welke velden het blijvende record krijgt, en waar de twee verschillen.
 * Puur: geen database. Het opgaande record verandert niet, behalve dat unieke
 * waarden die verhuizen daar leeg worden (anders kan het niet).
 */
export function vulAan(
  blijft: Record<string, unknown>,
  gaatOp: Record<string, unknown>,
  velden: string[],
  regels: VeldRegels,
): { set: Record<string, unknown>; leegBijOpgaand: Record<string, null>; aangevuld: Verslag['aangevuld']; verschillen: Verslag['verschillen'] } {
  const set: Record<string, unknown> = {}
  const leegBijOpgaand: Record<string, null> = {}
  const aangevuld: Verslag['aangevuld'] = []
  const verschillen: Verslag['verschillen'] = []
  const inGroep = new Set(regels.groepen.flat())
  const label = (k: string) => VELD_LABEL[k] ?? k

  for (const groep of regels.groepen) {
    const bijGaatOp = groep.some((k) => !isLeeg(gaatOp[k]))
    if (!bijGaatOp) continue
    if (groep.every((k) => isLeeg(blijft[k]))) {
      for (const k of groep) {
        if (isLeeg(gaatOp[k])) continue
        set[k] = gaatOp[k]
        aangevuld.push({ veld: label(k), waarde: alsTekst(gaatOp[k]) })
      }
    } else if (!groep.every((k) => gelijk(blijft[k] ?? null, gaatOp[k] ?? null))) {
      verschillen.push({
        veld: groep.map(label).join(', '),
        blijft: groep.map((k) => (isLeeg(blijft[k]) ? '' : alsTekst(blijft[k]))).filter(Boolean).join(' '),
        gaatOp: groep.map((k) => (isLeeg(gaatOp[k]) ? '' : alsTekst(gaatOp[k]))).filter(Boolean).join(' '),
      })
    }
  }

  for (const k of velden) {
    if (regels.nooit.has(k) || inGroep.has(k)) continue
    if (regels.alleen && !regels.alleen.has(k)) continue
    const nieuw = gaatOp[k]
    if (isLeeg(nieuw)) continue
    const oud = blijft[k]
    if (isLeeg(oud)) {
      set[k] = nieuw
      if (regels.uniek.has(k)) leegBijOpgaand[k] = null
      aangevuld.push({ veld: label(k), waarde: alsTekst(nieuw) })
    } else if (!gelijk(oud, nieuw)) {
      verschillen.push({ veld: label(k), blijft: alsTekst(oud), gaatOp: alsTekst(nieuw) })
    }
  }
  return { set, leegBijOpgaand, aangevuld, verschillen }
}

/** De sleutels van een tabel die je kunt aanvullen: alleen kolommen die leeg mogen zijn, plus lijsten. */
function aanvulbareVelden(tabel: PgTable): string[] {
  return Object.entries(getTableColumns(tabel) as Record<string, PgColumn>)
    .filter(([, c]) => !c.notNull || c.columnType === 'PgArray')
    .map(([k]) => k)
}

const ORG_REGELS: VeldRegels = {
  nooit: new Set(['id', 'slug', 'name', 'status', 'country', 'createdAt', 'updatedAt', 'archivedAt', 'samengevoegdIn']),
  groepen: [['intelligenceStatus', 'intelligenceSinds']],
  uniek: new Set(['customerNumber', 'moneybirdContactId', 'clickupCompanyId', 'walletClickupListId']),
}

const CONTACT_REGELS: VeldRegels = {
  nooit: new Set(['id', 'organizationId', 'partnerId', 'name', 'firstName', 'infix', 'lastName', 'isPrimary', 'receivesInvoices', 'active', 'createdAt', 'updatedAt', 'samengevoegdIn']),
  groepen: [['birthDay', 'birthMonth', 'birthYear']],
  uniek: new Set(['userId']),
}

/** Bij klantaccounts alleen wat over de persoon gaat; nooit inlog, rol of iets van collega's. */
const ACCOUNT_REGELS: VeldRegels = {
  nooit: new Set(),
  alleen: new Set([
    'name', 'jobTitle', 'department', 'phone', 'mobile', 'linkedinUrl', 'aanhef', 'avatarImageId',
    'addressLine', 'postalCode', 'city', 'emergencyContactName', 'emergencyContactPhone', 'emergencyContactRelation', 'notes',
  ]),
  groepen: [['firstName', 'infix', 'lastName'], ['birthDay', 'birthMonth', 'birthYear']],
  uniek: new Set(),
}

/* ------------------------------ Verwijzingen verhuizen ------------------------------ */

type Doel = 'organizations' | 'contacts' | 'users'

/** Alle kolommen die met een foreign key naar deze tabel wijzen, uit de database zelf. */
export async function verwijzingenNaar(uitvoerder: Pick<typeof db, 'execute'>, doel: Doel): Promise<{ tabel: string; kolom: string }[]> {
  const rijen = await uitvoerder.execute<{ tabel: string; kolom: string }>(sql`
    SELECT cl.relname AS tabel, a.attname AS kolom
    FROM pg_constraint c
    JOIN pg_class cl ON cl.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = cl.relnamespace
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
    WHERE c.contype = 'f'
      AND n.nspname = 'public'
      AND c.confrelid = ${`public.${doel}`}::regclass
      AND array_length(c.conkey, 1) = 1
    ORDER BY cl.relname, a.attname
  `)
  return rijen.map((r) => ({ tabel: r.tabel, kolom: r.kolom }))
}

function isUniekFout(fout: unknown): boolean {
  return readPostgresError(fout)?.code === PG_UNIQUE_VIOLATION
}

/**
 * Zet in één tabel de verwijzing van het opgaande record om naar het
 * blijvende. Botst een rij op een unieke regel, dan blijft alleen die rij
 * staan (in een savepoint, zodat de rest van de transactie doorgaat).
 */
async function verhuis(tx: Tx, tabel: string, kolom: string, van: string, naar: string): Promise<{ verhuisd: number; bleef: number }> {
  const t = sql.identifier(tabel)
  const k = sql.identifier(kolom)
  try {
    const rijen = await tx.transaction((sp) => sp.execute(sql`UPDATE ${t} SET ${k} = ${naar} WHERE ${k} = ${van} RETURNING 1 AS x`))
    return { verhuisd: rijen.length, bleef: 0 }
  } catch (fout) {
    if (!isUniekFout(fout)) throw fout
  }
  // Rij voor rij: wat botst, blijft.
  const ctids = await tx.execute<{ r: string }>(sql`SELECT ctid::text AS r FROM ${t} WHERE ${k} = ${van}`)
  let verhuisd = 0
  let bleef = 0
  for (const { r } of ctids) {
    try {
      await tx.transaction((sp) => sp.execute(sql`UPDATE ${t} SET ${k} = ${naar} WHERE ctid = ${r}::tid`))
      verhuisd++
    } catch (fout) {
      if (!isUniekFout(fout)) throw fout
      bleef++
    }
  }
  return { verhuisd, bleef }
}

async function verhuisAlles(tx: Tx, doel: Doel, van: string, naar: string, verslag: Verslag, overslaan: Set<string> = new Set()) {
  for (const { tabel, kolom } of await verwijzingenNaar(tx, doel)) {
    if (overslaan.has(`${tabel}.${kolom}`)) continue
    const { verhuisd, bleef } = await verhuis(tx, tabel, kolom, van, naar)
    const wat = tabelLabel(doel, tabel, kolom)
    if (verhuisd > 0) verslag.verhuist.push({ wat, aantal: verhuisd })
    if (bleef > 0) verslag.achtergebleven.push({ wat, aantal: bleef })
  }
}

/* ------------------------------ Bedrijven ------------------------------ */

async function aantal(tx: Tx, query: ReturnType<typeof sql>): Promise<number> {
  const [r] = await tx.execute<{ n: number }>(query)
  return Number(r?.n ?? 0)
}

async function bedrijvenSamen(tx: Tx, blijftId: string, gaatOpId: string, door: Door, nu: Date): Promise<Verslag> {
  // Op slot, in een vaste volgorde: twee mensen die tegelijk samenvoegen,
  // wachten op elkaar in plaats van elkaar vast te zetten.
  const rijen = await tx
    .select()
    .from(organizations)
    .where(sql`${organizations.id} IN (${blijftId}, ${gaatOpId})`)
    .orderBy(asc(organizations.id))
    .for('update')
  const blijft = rijen.find((r) => r.id === blijftId)
  const gaatOp = rijen.find((r) => r.id === gaatOpId)
  if (!blijft || !gaatOp) throw new SamenvoegFout('Een van de twee bedrijven bestaat niet meer. Herlaad de pagina.')

  const verslag = leegVerslag(
    'bedrijf',
    { id: blijft.id, naam: blijft.name, slug: blijft.slug, organisatie: null },
    { id: gaatOp.id, naam: gaatOp.name, slug: gaatOp.slug, organisatie: null },
  )
  const w = verslag.geweigerd

  if (blijft.samengevoegdIn) w.push(`${blijft.name} is zelf al opgegaan in een ander bedrijf. Kies dat bedrijf als blijvend.`)
  if (gaatOp.samengevoegdIn) w.push(`${gaatOp.name} is al samengevoegd.`)
  if (blijft.moneybirdContactId && gaatOp.moneybirdContactId && blijft.moneybirdContactId !== gaatOp.moneybirdContactId) {
    w.push('Beide bedrijven hangen aan een ander contact in Moneybird. Voeg die eerst in Moneybird samen en ontkoppel er hier een.')
  }
  const dubbeleNummers = await tx.execute<{ number: string }>(sql`
    SELECT a.number FROM invoices a JOIN invoices b ON b.number = a.number
    WHERE a.organization_id = ${gaatOp.id} AND b.organization_id = ${blijft.id} ORDER BY a.number LIMIT 5`)
  if (dubbeleNummers.length > 0) {
    w.push(`Beide bedrijven hebben een factuur met hetzelfde nummer (${dubbeleNummers.map((r) => r.number).join(', ')}). Facturen voegen we niet stil samen; zoek eerst uit welke klopt.`)
  }
  const lopend = (id: string) => aantal(tx, sql`SELECT count(*)::int AS n FROM subscriptions WHERE organization_id = ${id} AND status = 'active'`)
  if ((await lopend(blijft.id)) > 0 && (await lopend(gaatOp.id)) > 0) {
    w.push('Beide bedrijven hebben een lopend abonnement. Zet er eerst een stop, anders wordt er dubbel gefactureerd.')
  }
  const walletMetBoekingen = (id: string) =>
    aantal(tx, sql`SELECT count(*)::int AS n FROM wallets w WHERE w.organization_id = ${id} AND w.status = 'active' AND EXISTS (SELECT 1 FROM ledger_entries l WHERE l.wallet_id = w.id)`)
  if ((await walletMetBoekingen(blijft.id)) > 0 && (await walletMetBoekingen(gaatOp.id)) > 0) {
    w.push('Beide bedrijven hebben een actieve wallet met boekingen. Zet het saldo eerst over en sluit een van de twee wallets.')
  }
  const collegas = await aantal(tx, sql`SELECT count(*)::int AS n FROM users WHERE organization_id = ${gaatOp.id} AND role <> 'client'`)
  if (collegas > 0) w.push('Aan het opgaande bedrijf hangt een account van een collega. Collega’s verplaatsen we nooit; haal dat eerst recht.')
  if (w.length > 0) return verslag

  /* --- Vaste contactpersoon en vaste aanspreekpartner: er kan er één zijn --- */
  const [vastBlijft] = await tx.select({ id: contacts.id }).from(contacts).where(and(eq(contacts.organizationId, blijft.id), eq(contacts.isPrimary, true)))
  if (vastBlijft) {
    const niet = await tx
      .update(contacts)
      .set({ isPrimary: false, updatedAt: nu })
      .where(and(eq(contacts.organizationId, gaatOp.id), eq(contacts.isPrimary, true)))
      .returning({ naam: contacts.name })
    for (const c of niet) verslag.opmerkingen.push(`${c.naam} verhuist mee, maar niet als vaste contactpersoon: ${blijft.name} heeft er al een.`)
  }
  const eigenaarBlijft = await aantal(tx, sql`SELECT count(*)::int AS n FROM organization_owners WHERE organization_id = ${blijft.id} AND is_primary`)
  if (eigenaarBlijft > 0) {
    await tx.execute(sql`UPDATE organization_owners SET is_primary = false WHERE organization_id = ${gaatOp.id} AND is_primary`)
  }

  /* --- Concurrenten: dezelfde naam staat er al, dan niet nog een keer --- */
  const conc = await tx.execute(sql`
    UPDATE competitors SET organization_id = ${blijft.id}
    WHERE organization_id = ${gaatOp.id}
      AND lower(trim(name)) NOT IN (SELECT lower(trim(name)) FROM competitors WHERE organization_id = ${blijft.id})
    RETURNING 1 AS x`)
  if (conc.length > 0) verslag.verhuist.push({ wat: 'Concurrenten', aantal: conc.length })
  const concBleef = await aantal(tx, sql`SELECT count(*)::int AS n FROM competitors WHERE organization_id = ${gaatOp.id}`)
  if (concBleef > 0) verslag.achtergebleven.push({ wat: 'Concurrenten', aantal: concBleef })

  /* --- Al het andere --- */
  await verhuisAlles(tx, 'organizations', gaatOp.id, blijft.id, verslag, new Set(['competitors.organization_id']))

  /* --- Velden --- */
  const v = vulAan(blijft, gaatOp, aanvulbareVelden(organizations), ORG_REGELS)
  verslag.aangevuld.push(...v.aangevuld)
  verslag.verschillen.push(...v.verschillen)

  await tx
    .update(organizations)
    .set({ ...v.leegBijOpgaand, samengevoegdIn: blijft.id, archivedAt: gaatOp.archivedAt ?? nu, updatedAt: nu })
    .where(eq(organizations.id, gaatOp.id))
  await tx
    .update(organizations)
    .set({ ...(v.set as Partial<typeof organizations.$inferInsert>), updatedAt: nu })
    .where(eq(organizations.id, blijft.id))

  const lijst = await tx.execute<{ name: string }>(sql`SELECT name FROM wallets WHERE organization_id = ${blijft.id} AND status = 'active' AND NOT EXISTS (SELECT 1 FROM ledger_entries l WHERE l.wallet_id = wallets.id)`)
  if (lijst.length > 1) verslag.opmerkingen.push(`${blijft.name} heeft nu ${lijst.length} lege actieve wallets. Sluit wat je niet nodig hebt.`)

  await logRegel(tx, blijft.id, door, nu, `${gaatOp.name} is samengevoegd met ${blijft.name}`, verslag)
  return verslag
}

/* ------------------------------ Contactpersonen ------------------------------ */

async function contactenSamen(tx: Tx, blijftId: string, gaatOpId: string, door: Door, nu: Date): Promise<Verslag> {
  const rijen = await tx
    .select()
    .from(contacts)
    .where(sql`${contacts.id} IN (${blijftId}, ${gaatOpId})`)
    .orderBy(asc(contacts.id))
    .for('update')
  const blijft = rijen.find((r) => r.id === blijftId)
  const gaatOp = rijen.find((r) => r.id === gaatOpId)
  if (!blijft || !gaatOp) throw new SamenvoegFout('Een van de twee contactpersonen bestaat niet meer. Herlaad de pagina.')
  const org = blijft.organizationId ? await orgKant(tx, blijft.organizationId) : null

  const verslag = leegVerslag(
    'contact',
    { id: blijft.id, naam: blijft.name, slug: null, organisatie: org },
    { id: gaatOp.id, naam: gaatOp.name, slug: null, organisatie: org },
  )
  const w = verslag.geweigerd
  if (!blijft.organizationId || blijft.organizationId !== gaatOp.organizationId) {
    w.push('Contactpersonen voegen we alleen samen binnen hetzelfde bedrijf.')
  }
  if (blijft.samengevoegdIn) w.push(`${blijft.name} is zelf al opgegaan in een andere contactpersoon.`)
  if (gaatOp.samengevoegdIn) w.push(`${gaatOp.name} is al samengevoegd.`)
  if (w.length > 0) return verslag

  // De vaste contactpersoon: gaat het opgaande record weg, dan neemt het blijvende die rol over.
  const wordtVast = gaatOp.isPrimary && !blijft.isPrimary
  // Eén inlogaccount per contactpersoon: verhuist het mee, dan eerst los van het opgaande record.
  const v = vulAan(blijft, gaatOp, aanvulbareVelden(contacts), CONTACT_REGELS)
  // De naam: delen alleen overnemen als het blijvende ze mist en het dezelfde naam is.
  const delen = ['firstName', 'infix', 'lastName'] as const
  if (delen.some((k) => !isLeeg(gaatOp[k]))) {
    if (delen.every((k) => isLeeg(blijft[k])) && gelijk(blijft.name, gaatOp.name)) {
      for (const k of delen) if (!isLeeg(gaatOp[k])) {
        v.set[k] = gaatOp[k]
        v.aangevuld.push({ veld: VELD_LABEL[k]!, waarde: gaatOp[k]! })
      }
    } else if (!gelijk(blijft.name, gaatOp.name)) {
      v.verschillen.push({ veld: 'Naam', blijft: blijft.name, gaatOp: gaatOp.name })
    }
  }
  if (gaatOp.receivesInvoices && !blijft.receivesInvoices) {
    v.set.receivesInvoices = true
    v.aangevuld.push({ veld: 'Krijgt facturen', waarde: 'ja' })
  }
  if (wordtVast) v.aangevuld.push({ veld: 'Vaste contactpersoon', waarde: 'ja' })
  if (blijft.userId && gaatOp.userId && blijft.userId !== gaatOp.userId) {
    verslag.opmerkingen.push(`Allebei hebben een inlogaccount. Dat van ${gaatOp.name} blijft aan de opgegane contactpersoon hangen; voeg de accounts samen als het dezelfde persoon is.`)
  }

  await tx
    .update(contacts)
    .set({ ...v.leegBijOpgaand, isPrimary: false, active: false, samengevoegdIn: blijft.id, updatedAt: nu })
    .where(eq(contacts.id, gaatOp.id))
  await verhuisAlles(tx, 'contacts', gaatOp.id, blijft.id, verslag)
  await tx
    .update(contacts)
    .set({ ...(v.set as Partial<typeof contacts.$inferInsert>), ...(wordtVast ? { isPrimary: true } : {}), updatedAt: nu })
    .where(eq(contacts.id, blijft.id))
  verslag.aangevuld.push(...v.aangevuld)
  verslag.verschillen.push(...v.verschillen)

  await logRegel(tx, blijft.organizationId!, door, nu, `Contactpersoon ${gaatOp.name} is samengevoegd met ${blijft.name}`, verslag, blijft.id)
  return verslag
}

/* ------------------------------ Klantaccounts ------------------------------ */

async function accountsSamen(tx: Tx, blijftId: string, gaatOpId: string, door: Door, nu: Date): Promise<Verslag> {
  const rijen = await tx
    .select()
    .from(users)
    .where(sql`${users.id} IN (${blijftId}, ${gaatOpId})`)
    .orderBy(asc(users.id))
    .for('update')
  const blijft = rijen.find((r) => r.id === blijftId)
  const gaatOp = rijen.find((r) => r.id === gaatOpId)
  if (!blijft || !gaatOp) throw new SamenvoegFout('Een van de twee accounts bestaat niet meer. Herlaad de pagina.')
  const org = blijft.organizationId ? await orgKant(tx, blijft.organizationId) : null

  const verslag = leegVerslag(
    'account',
    { id: blijft.id, naam: blijft.name ? `${blijft.name} (${blijft.email})` : blijft.email, slug: null, organisatie: org },
    { id: gaatOp.id, naam: gaatOp.name ? `${gaatOp.name} (${gaatOp.email})` : gaatOp.email, slug: null, organisatie: org },
  )
  const w = verslag.geweigerd
  if (blijft.role !== 'client' || gaatOp.role !== 'client') {
    // Hard: hier valt niets aan te kiezen of te bevestigen.
    throw new SamenvoegFout('Accounts van collega’s worden nooit samengevoegd. Alleen klantaccounts van hetzelfde bedrijf.')
  }
  if (!blijft.organizationId || blijft.organizationId !== gaatOp.organizationId) {
    w.push('Klantaccounts voegen we alleen samen binnen hetzelfde bedrijf.')
  }
  if (blijft.samengevoegdIn) w.push(`${blijft.email} is zelf al opgegaan in een ander account.`)
  if (gaatOp.samengevoegdIn) w.push(`${gaatOp.email} is al samengevoegd.`)
  if (w.length > 0) return verslag

  const v = vulAan(blijft, gaatOp, aanvulbareVelden(users), ACCOUNT_REGELS)
  verslag.aangevuld.push(...v.aangevuld)
  verslag.verschillen.push(...v.verschillen)

  await verhuisAlles(tx, 'users', gaatOp.id, blijft.id, verslag)
  await tx.update(users).set({ samengevoegdIn: blijft.id, disabledAt: gaatOp.disabledAt ?? nu }).where(eq(users.id, gaatOp.id))
  if (Object.keys(v.set).length > 0) await tx.update(users).set(v.set as Partial<typeof users.$inferInsert>).where(eq(users.id, blijft.id))
  verslag.opmerkingen.push(`${gaatOp.email} kan daarna niet meer inloggen; ${blijft.email} wel.`)

  await logRegel(tx, blijft.organizationId!, door, nu, `Account ${gaatOp.email} is samengevoegd met ${blijft.email}`, verslag)
  return verslag
}

/* ------------------------------ Samen ------------------------------ */

function leegVerslag(soort: Soort, blijft: Kant, gaatOp: Kant): Verslag {
  return { soort, blijft, gaatOp, geweigerd: [], verhuist: [], achtergebleven: [], aangevuld: [], verschillen: [], opmerkingen: [] }
}

async function orgKant(tx: Tx, id: string) {
  const [o] = await tx.select({ id: organizations.id, naam: organizations.name, slug: organizations.slug }).from(organizations).where(eq(organizations.id, id))
  return o ?? null
}

/** Een regel op de tijdlijn van het bedrijf: wie, wanneer en wat er verhuisde. */
async function logRegel(tx: Tx, organizationId: string, door: Door, nu: Date, onderwerp: string, v: Verslag, contactId: string | null = null) {
  const regels = [
    ...v.verhuist.map((x) => `Verhuisd: ${x.wat} (${x.aantal})`),
    ...v.aangevuld.map((x) => `Aangevuld: ${x.veld}: ${x.waarde}`),
    ...v.achtergebleven.map((x) => `Bleef bij het opgegane record: ${x.wat} (${x.aantal})`),
    ...v.verschillen.map((x) => `Bleef staan: ${x.veld}: ${x.blijft} (het andere had: ${x.gaatOp})`),
    ...v.opmerkingen,
  ]
  await tx.insert(activities).values({
    organizationId,
    kind: 'note',
    subject: onderwerp.slice(0, 200),
    body: regels.join('\n').slice(0, 10000) || null,
    contactId,
    userId: door.id,
    occurredAt: nu,
  })
}

function controleer(soort: string, blijftId: string, gaatOpId: string, door: Door): asserts soort is Soort {
  if (door.role !== 'staff' && door.role !== 'admin') throw new SamenvoegFout('Alleen het team kan samenvoegen.')
  if (!SOORTEN.includes(soort as Soort)) throw new SamenvoegFout('Onbekende soort.')
  const uuid = /^[0-9a-f-]{36}$/i
  if (!uuid.test(blijftId) || !uuid.test(gaatOpId)) throw new SamenvoegFout('Kies twee records om samen te voegen.')
  if (blijftId === gaatOpId) throw new SamenvoegFout('Kies twee verschillende records.')
}

function voer(tx: Tx, soort: Soort, blijftId: string, gaatOpId: string, door: Door, nu: Date): Promise<Verslag> {
  if (soort === 'bedrijf') return bedrijvenSamen(tx, blijftId, gaatOpId, door, nu)
  if (soort === 'contact') return contactenSamen(tx, blijftId, gaatOpId, door, nu)
  return accountsSamen(tx, blijftId, gaatOpId, door, nu)
}

class Proef extends Error {
  constructor(readonly verslag: Verslag) {
    super('voorvertoning')
  }
}

/** Wat er zou gebeuren: precies dezelfde stappen, daarna teruggedraaid. */
export async function voorvertoning(soort: string, blijftId: string, gaatOpId: string, door: Door, nu = new Date()): Promise<Verslag> {
  controleer(soort, blijftId, gaatOpId, door)
  try {
    await db.transaction(async (tx) => {
      throw new Proef(await voer(tx, soort, blijftId, gaatOpId, door, nu))
    })
  } catch (fout) {
    if (fout instanceof Proef) return fout.verslag
    throw fout
  }
  throw new Error('onbereikbaar')
}

/** Samenvoegen, in één transactie. Kan het niet, dan verandert er niets en hoor je waarom. */
export async function voegSamen(soort: string, blijftId: string, gaatOpId: string, door: Door, nu = new Date()): Promise<Verslag> {
  controleer(soort, blijftId, gaatOpId, door)
  return db.transaction(async (tx) => {
    const v = await voer(tx, soort, blijftId, gaatOpId, door, nu)
    if (v.geweigerd.length > 0) throw new SamenvoegFout(v.geweigerd.join(' '))
    return v
  })
}

/* ------------------------------ Kiezen en signaleren ------------------------------ */

export type Keuze = { id: string; naam: string; detail: string | null }

/** Waaruit je kunt kiezen: bedrijven, of contactpersonen en klantaccounts van één bedrijf. Nooit iets wat al is opgegaan. */
export async function keuzes(soort: Soort, organizationId: string | null): Promise<Keuze[]> {
  if (soort === 'bedrijf') {
    const r = await db
      .select({ id: organizations.id, naam: organizations.name, detail: organizations.website })
      .from(organizations)
      .where(isNull(organizations.samengevoegdIn))
      .orderBy(asc(sql`lower(${organizations.name})`))
    return r
  }
  if (!organizationId) return []
  if (soort === 'contact') {
    return db
      .select({ id: contacts.id, naam: contacts.name, detail: contacts.email })
      .from(contacts)
      .where(and(eq(contacts.organizationId, organizationId), isNull(contacts.samengevoegdIn)))
      .orderBy(asc(sql`lower(${contacts.name})`))
  }
  const r = await db
    .select({ id: users.id, naam: users.email, detail: users.name })
    .from(users)
    .where(and(eq(users.organizationId, organizationId), eq(users.role, 'client'), isNull(users.samengevoegdIn)))
    .orderBy(asc(users.email))
  return r
}

const DOMEIN = (kolom: ReturnType<typeof sql>) =>
  sql`split_part(regexp_replace(regexp_replace(lower(trim(coalesce(${kolom}, ''))), '^https?://', ''), '^www\\.', ''), '/', 1)`

export type MogelijkeDubbel = { id: string; naam: string; slug: string; waarom: string }

/**
 * Bedrijven die op dit bedrijf lijken: dezelfde naam, hetzelfde websitedomein,
 * hetzelfde algemene mailadres, of een contactpersoon met hetzelfde mailadres.
 * Een signaal, geen besluit: samenvoegen doe je zelf.
 */
export async function mogelijkeDubbelen(organizationId: string): Promise<MogelijkeDubbel[]> {
  const rijen = await db.execute<{ id: string; naam: string; slug: string; naam_gelijk: boolean; domein_gelijk: boolean; mail_gelijk: boolean; contact_gelijk: boolean }>(sql`
    SELECT o.id, o.name AS naam, o.slug,
      lower(trim(o.name)) = lower(trim(me.name)) AS naam_gelijk,
      (${DOMEIN(sql`me.website`)} <> '' AND ${DOMEIN(sql`o.website`)} = ${DOMEIN(sql`me.website`)}) AS domein_gelijk,
      (coalesce(trim(me.email), '') <> '' AND lower(trim(o.email)) = lower(trim(me.email))) AS mail_gelijk,
      EXISTS (
        SELECT 1 FROM contacts a JOIN contacts b ON lower(trim(a.email)) = lower(trim(b.email))
        WHERE a.organization_id = me.id AND b.organization_id = o.id AND coalesce(trim(a.email), '') <> ''
      ) AS contact_gelijk
    FROM organizations o, organizations me
    WHERE me.id = ${organizationId} AND o.id <> me.id AND o.samengevoegd_in IS NULL
    ORDER BY o.name
  `)
  return rijen
    .filter((r) => r.naam_gelijk || r.domein_gelijk || r.mail_gelijk || r.contact_gelijk)
    .slice(0, 5)
    .map((r) => ({
      id: r.id,
      naam: r.naam,
      slug: r.slug,
      waarom: r.naam_gelijk ? 'dezelfde naam' : r.domein_gelijk ? 'dezelfde website' : r.mail_gelijk ? 'hetzelfde mailadres' : 'een contactpersoon met hetzelfde mailadres',
    }))
}

/** Contactpersonen binnen een bedrijf met hetzelfde mailadres of dezelfde naam. */
export async function dubbeleContacten(organizationId: string): Promise<{ a: string; b: string; naam: string }[]> {
  const rijen = await db.execute<{ a: string; b: string; naam: string }>(sql`
    SELECT x.id AS a, y.id AS b, x.name AS naam
    FROM contacts x JOIN contacts y ON x.organization_id = y.organization_id AND x.id < y.id
    WHERE x.organization_id = ${organizationId}
      AND x.samengevoegd_in IS NULL AND y.samengevoegd_in IS NULL
      AND (
        (coalesce(trim(x.email), '') <> '' AND lower(trim(x.email)) = lower(trim(y.email)))
        OR lower(trim(x.name)) = lower(trim(y.name))
      )
    LIMIT 5
  `)
  return rijen.map((r) => ({ a: r.a, b: r.b, naam: r.naam }))
}

/** Het bedrijf waarin een opgegaan bedrijf is opgegaan, voor de melding op zijn pagina. */
export async function opgegaanIn(organizationId: string): Promise<{ naam: string; slug: string } | null> {
  const [o] = await db.select({ naam: organizations.name, slug: organizations.slug }).from(organizations).where(eq(organizations.id, organizationId))
  return o ?? null
}
