import {
  pgTable,
  text,
  timestamp,
  integer,
  bigint,
  real,
  uuid,
  pgEnum,
  index,
  uniqueIndex,
  check,
  boolean,
  primaryKey,
  jsonb,
  date,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core'
import { relations, sql } from 'drizzle-orm'

/* -------------------------------------------------------------------------
   Uitgangspunten van dit datamodel
   -------------------------------------------------------------------------
   1. Alle bedragen zijn HELE CENTEN (integer). Nooit floats: 0.1 + 0.2 is
      in binaire floats niet 0.3, en dat is bij geld onacceptabel.

   2. ledger_entries is APPEND-ONLY. Een boeking wordt nooit gewijzigd of
      verwijderd. Een fout corrigeer je met een tegenboeking die verwijst
      naar het origineel (reverses_entry_id). Zo is het saldo van een klant
      altijd te herleiden en verandert historie nooit achter hun rug om.

   3. Het saldo is nooit een kolom, altijd een som over de boekingen.
      Een saldo-kolom raakt op een dag uit sync met de boekingen en dan
      weet je niet meer welke van de twee liegt.

   4. ELKE boeking is zichtbaar voor de klant. Er is bewust geen manier om
      een boeking te verbergen: zodra een boeking het saldo raakt maar niet
      in het overzicht staat, telt het overzicht van de klant niet meer op
      tot het saldo dat erboven staat. Dan is het geen afschrift meer maar
      een verhaal. Moet er iets niet naar de klant, dan hoort het niet in
      de wallet.

   5. Een boeking legt het TARIEF VAN DAT MOMENT vast, niet alleen een
      verwijzing naar de dienst. Verhoog je "Social media post" van 100
      naar 120 euro, dan blijven oude boekingen op 100 staan. Een grootboek
      dat verandert als je een prijslijst aanpast, is geen grootboek.
   ------------------------------------------------------------------------- */

export const userRoleEnum = pgEnum('user_role', ['client', 'staff', 'admin'])

/** Soort boeking. Bepaalt ook het toegestane teken van het bedrag. */
export const entryKindEnum = pgEnum('entry_kind', [
  'topup', // bijschrijving: budget verhoogd, meestal via een factuur
  'spend', // afschrijving: afgenomen dienst
  'correction', // correctie op een eerdere boeking (beide richtingen)
])

export const entrySourceEnum = pgEnum('entry_source', [
  'clickup', // automatisch uit de ClickUp-sync
  'manual', // met de hand geboekt door het JR-team
  'invoice', // gekoppeld aan een factuur
  'abonnement', // maandbudget op basis van de CRM-afspraak
])

export const invoiceStatusEnum = pgEnum('invoice_status', [
  'draft',
  'open',
  'paid',
  'overdue',
  'credited',
])

export const walletStatusEnum = pgEnum('wallet_status', ['active', 'paused', 'closed'])

/** Waar een dienst per stuk in wordt afgerekend. */
export const serviceUnitEnum = pgEnum('service_unit', [
  'piece', // per stuk, bijv. een social post
  'hour', // per uur
  'month', // per maand, bijv. campagnebeheer
  'project', // vaste prijs voor een project
])

export const syncStatusEnum = pgEnum('sync_status', ['running', 'success', 'failed'])

/** Staat van een abonnement. Alleen 'active' wordt gefactureerd. */
/** Waar een klant in de relatie staat. */
/** Het hoofddoel van een klant: waar de rapportage op stuurt. */
export const mainGoalEnum = pgEnum('main_goal', ['aanvragen', 'reserveringen', 'omzet', 'naamsbekendheid'])

export const organizationStatusEnum = pgEnum('organization_status', [
  'lead', // binnengekomen, nog geen gesprek
  'prospect', // in gesprek, nog geen klant
  'client', // lopende samenwerking
  'former', // oud-klant
])

/** Waar een bedrijf staat met James Robinson Intelligence. Leeg: geen Intelligence. */
export const intelligenceStatusEnum = pgEnum('intelligence_status', [
  'aangevraagd', // aangemeld, de eerste meting volgt
  'actief', // er wordt gemeten en gerapporteerd
  'gestopt',
])

/** Waar een lead vandaan komt. Vrije tekst met suggesties zou ook kunnen,
 *  maar een vaste lijst maakt "wat levert het meeste op" beantwoordbaar. */
export const leadSourceEnum = pgEnum('lead_source', [
  'referral', // doorverwijzing van een klant of relatie
  'network', // eigen netwerk
  'inbound', // via de website of een formulier
  'outbound', // zelf benaderd
  'partner', // via een partner
  'event', // beurs, borrel, spreekbeurt
  'other',
])

/** Waar een deal in staat. De fase is apart; dit is de uitkomst. */
export const dealStatusEnum = pgEnum('deal_status', [
  'open', // loopt nog
  'won', // gewonnen
  'lost', // verloren
])

/**
 * Wat voor soort omzet een deal oplevert.
 *
 * Voor een bureau is dit het belangrijkste onderscheid dat er is. Een
 * retainer van 1.600 per maand en een project van 8.000 zijn niet bij elkaar
 * op te tellen: het eerste is 19.200 per jaar en komt elke maand terug, het
 * tweede is eenmalig. Ze in een pijplijntotaal bij elkaar gooien levert een
 * getal op dat niets betekent.
 */
export const dealKindEnum = pgEnum('deal_kind', [
  'retainer', // doorlopend, bedrag is per maand
  'project', // eenmalig, bedrag is het totaal
])

/** Wat er op de tijdlijn van een klant kan staan. */
export const activityKindEnum = pgEnum('activity_kind', [
  'note', // losse notitie
  'call', // telefoongesprek
  'meeting', // afspraak of bezoek
  'email', // mailwisseling
  'task', // afspraak met jezelf
])

/** Waar een offerte in het traject staat. */
export const quoteStatusEnum = pgEnum('quote_status', [
  'draft', // concept, nog niet naar de klant
  'awaiting_partner', // wachten op de offerte van een partner
  'sent', // bij de klant
  'accepted', // akkoord: dit is een opdracht
  'declined', // afgewezen
  'expired', // verlopen zonder reactie
])

/** Waar een offerteregel vandaan komt. */
export const quoteLineKindEnum = pgEnum('quote_line_kind', [
  'service', // een dienst uit onze eigen catalogus
  'partner', // werk dat een externe partner uitvoert
  'custom', // eenmalig, niet uit de catalogus
  'discount', // korting: een negatieve regel
])

/** Van wie een account is. Bepaalt wie het bij een breuk kan intrekken. */
export const accountOwnerEnum = pgEnum('account_owner', [
  'client', // de klant is eigenaar, wij hebben toegang gekregen
  'agency', // James Robinson is eigenaar
  'shared', // gezamenlijk, bijv. een account op naam van beiden
])

/** Soort externe partner. */
export const partnerTypeEnum = pgEnum('partner_type', [
  'photographer',
  'videographer',
  'printer',
  'developer',
  'copywriter',
  'translator',
  'designer',
  'animator',
  'other',
])

export const subscriptionStatusEnum = pgEnum('subscription_status', [
  'active', // loopt: wordt maandelijks gefactureerd
  'paused', // tijdelijk stil: geen facturen, wel bewaard
  'ended', // gestopt
])


/* ---------------------------- Personeelsdossier -------------------------- */

/**
 * Hoe je iemand aanspreekt.
 *
 * Dit veld bestaat om een brief of mail goed te laten beginnen, en daarom
 * staat er 'neutraal' bij naast heer en mevrouw. Bij honderd contactpersonen
 * weet je het lang niet altijd, en dan is "Geachte heer" gokken. Neutraal
 * levert "Beste <voornaam>" op, en dat kan altijd.
 */
export const aanhefEnum = pgEnum('aanhef', ['heer', 'mevrouw', 'neutraal'])

/**
 * Hoe iemand betaald wordt.
 *
 * Een management fee is geen salaris: er gaat geen vakantiegeld overheen en
 * er zitten geen werkgeverslasten op, want het is een factuur van een eigen
 * BV. Zou je het als salaris invoeren, dan reken je je maandlast structureel
 * een derde te hoog.
 */
export const beloningEnum = pgEnum('beloning_soort', ['loondienst', 'management_fee'])

/**
 * DISC-type: hoe iemand het liefst benaderd wordt.
 *
 * D wil de kern, I wil het gesprek, S wil de rust, C wil de onderbouwing.
 * Alleen de vier hoofdtypes; een combinatie zet je in de achtergrond, want
 * een keuzelijst met zestien vakjes vult niemand in.
 */
export const discEnum = pgEnum('disc_type', ['D', 'I', 'S', 'C'])

/** Wat iemand drinkt. Klein detail, groot effect als je het onthoudt. */
export const drinkEnum = pgEnum('drink_preference', [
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
])

/** Waarop iemand het liefst bereikt wordt. */
export const kanaalEnum = pgEnum('contact_channel', ['mail', 'telefoon', 'whatsapp', 'app'])

export const contractTypeEnum = pgEnum('contract_type', [
  'bepaalde_tijd',
  'onbepaalde_tijd',
  'oproep',
  'stage',
  'zzp',
])

/**
 * Wat er in een dossier terecht kan komen.
 *
 * Er staat met opzet geen 'ziekte' of 'verzuim' tussen. Een werkgever mag
 * wettelijk vastleggen DAT iemand ziek is, maar niet wat hij heeft; een vrij
 * tekstveld bij een verzuimregel is een uitnodiging om dat toch te doen.
 * Verzuim hoort daarom in een eigen vorm met vaste velden, niet hier.
 */
export const dossierKindEnum = pgEnum('dossier_kind', [
  'gesprek',
  'afspraak',
  'opleiding',
  'waarschuwing',
  'mijlpaal',
  'overig',
])

/* ------------------------------- Werving ---------------------------------
   Wat een vacature is, en waar een kandidaat staat.

   Er staat met opzet GEEN geboortedatum, leeftijd, foto of nationaliteit bij
   een kandidaat. Die heb je niet nodig om iemand aan te nemen, en zodra ze
   er staan worden ze gebruikt - bewust of niet. Bij de indiensttreding vul
   je ze in het personeelsdossier in.
   ------------------------------------------------------------------------- */

export const vacancyKindEnum = pgEnum('vacancy_kind', [
  'dienstverband',
  'stage',
  'freelance',
])

export const vacancyStatusEnum = pgEnum('vacancy_status', [
  'concept', // wordt nog geschreven
  'open', // staat uit, kandidaten welkom
  'gepauzeerd', // even niet, maar niet ingetrokken
  'vervuld', // iemand aangenomen
  'ingetrokken', // gaat niet door
])

/**
 * Waar een kandidaat staat.
 *
 * Drie eindstations en die zijn niet hetzelfde: afgewezen is onze keuze,
 * afgehaakt is die van de kandidaat. Gooi je dat op een hoop, dan kun je
 * niet meer zien of je te streng selecteert of dat mensen afhaken - en dat
 * vraagt om twee totaal verschillende maatregelen.
 */
export const candidateStatusEnum = pgEnum('candidate_status', [
  'nieuw',
  'in_gesprek',
  'tweede_gesprek',
  'aanbod', // een pro-formavoorstel ligt bij de kandidaat
  'contract', // akkoord op het voorstel: definitief contract ter ondertekening, gegevens aanleveren
  'aangenomen',
  'afgewezen',
  'afgehaakt',
])

/** Waar een kandidaat vandaan komt. Dit is het getal dat werving stuurt. */
export const candidateSourceEnum = pgEnum('candidate_source', [
  'website', // sollicitatieformulier op jamesrobinson.nl
  'linkedin',
  'indeed',
  'school', // via een opleiding of stagecoordinator
  'doorverwijzing', // iemand uit het team of het netwerk bracht hem aan
  'zelf_benaderd',
  'open_sollicitatie',
  'anders',
])

/* -------------------------------- Contracten -----------------------------
   Bepalingen die van de functie afhangen, en bepalingen die van de looptijd
   afhangen. Allebei staan ze als voorwaarde bij het artikel, zodat de tekst
   zelf geen keuzes hoeft te maken.
   ------------------------------------------------------------------------- */

/**
 * Wanneer een artikel in het contract komt.
 *
 * Een vaste lijst en geen vrije uitdrukking. Een taal waarin je zelf
 * voorwaarden kunt schrijven is krachtiger, maar dan staat er in de database
 * code die niemand nakijkt en die een juridisch document bepaalt. Deze
 * voorwaarden worden in de code uitgerekend en zijn daar getest.
 */
export const artikelVoorwaardeEnum = pgEnum('artikel_voorwaarde', [
  'altijd',
  'bepaalde_tijd',
  'onbepaalde_tijd',
  'proeftijd', // alleen als er een geldige proeftijd is
  'relatiebeding', // hangt aan het functieprofiel
  'op_toeslag', // geen pensioenregeling, wel compensatie
  'pensioenregeling',
  'vrijetijdsbudget',
  'extra_afspraken', // het functieprofiel heeft eigen bepalingen
])

/** Een concept dat je opstuurt, of het stuk dat getekend wordt. */
export const contractSoortEnum = pgEnum('contract_soort', ['proforma', 'definitief'])

export const candidateDocumentKindEnum = pgEnum('candidate_document_kind', [
  'cv',
  'motivatie',
  'overig',
])

export const assetKindEnum = pgEnum('asset_kind', [
  'laptop',
  'telefoon',
  'auto',
  'sleutel',
  'toegangspas',
  'overig',
])

/** Bedrijf of particulier, zoals Moneybird het onderscheidt. */
export const klantTypeEnum = pgEnum('klant_type', ['bedrijf', 'particulier'])

/** Hoe de factuur de deur uit gaat. Dezelfde keuzes als in Moneybird. */
export const verzendmethodeEnum = pgEnum('verzendmethode', ['email', 'peppol', 'zelf'])

/** Rechtsvorm. Bepaalt wie er tekent en wie aansprakelijk is. */
export const legalFormEnum = pgEnum('legal_form', [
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
])

/**
 * Hoe de relatie ervoor staat, met de hand ingevuld.
 *
 * Bewust een oordeel van een mens en geen berekening. Een klant kan keurig
 * betalen en toch op het punt staan te vertrekken; dat weet de marketing
 * manager en dat weet geen enkele query.
 */
export const relationHealthEnum = pgEnum('relation_health', [
  'uitstekend',
  'goed',
  'aandacht',
  'zorgelijk',
])

/* ------------------------------- Klanten -------------------------------- */

export const organizations = pgTable(
  'organizations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** URL-veilige naam, gebruikt in links. */
    slug: text('slug').notNull(),
    name: text('name').notNull(),
    /** Logo van de klant. Leeg laat de initialen zien. */
    logoImageId: uuid('logo_image_id'),
    /** Task-id van het bedrijf in de ClickUp CRM-lijst. */
    clickupCompanyId: text('clickup_company_id'),

    /* --- Bedrijfsgegevens --- */
    status: organizationStatusEnum('status').notNull().default('client'),
    /** Branche, bijv. Horeca of Makelaardij. Vrije tekst met een suggestielijst. */
    industry: text('industry'),
    kvkNumber: text('kvk_number'),
    vatNumber: text('vat_number'),
    website: text('website'),
    phone: text('phone'),
    /** Algemeen e-mailadres van het bedrijf, niet van een persoon. */
    email: text('email'),
    addressLine: text('address_line'),
    postalCode: text('postal_code'),
    city: text('city'),
    country: text('country').notNull().default('Nederland'),
    clientSince: timestamp('client_since', { withTimezone: true }),
    /** Waar de rapportage op stuurt. Leeg: nog niet vastgelegd. */
    mainGoal: mainGoalEnum('main_goal'),
    /** De dag dat de eerste campagne live ging. Maand 1 tot en met 3 daarna is de leerfase. */
    liveOn: date('live_on', { mode: 'string' }),
    notes: text('notes'),

    /* --- Moneybird ---
       Dezelfde velden als in de boekhouding, zodat we die kant op kunnen
       synchroniseren zonder eerst alles opnieuw te moeten invoeren.

       Het klantnummer is het belangrijkste veld van dit hele blok: daar hangt
       de koppeling met ClickUp aan. Een dubbel klantnummer laat die
       automatisering stilletjes naar de verkeerde klant wijzen, en daarom
       staat er een unieke index op.

       Wat hier NIET staat is de IBAN. Die heeft de boekhouding nodig om te
       incasseren en daar staat hij al; vanuit dit systeem wordt niets
       afgeschreven. Zodra dat verandert is het één kolom erbij. */
    customerNumber: text('customer_number'),
    klantType: klantTypeEnum('klant_type'),
    /** Id van dit contact in Moneybird, voor de koppeling. */
    moneybirdContactId: text('moneybird_contact_id'),
    /** Handmatige retainerindeling voor facturen uit het gekoppelde Moneybird-contact. */
    walletFacturenVanaf: date('wallet_facturen_vanaf', { mode: 'string' }),
    walletClickupListId: text('wallet_clickup_list_id'),
    moneybirdRetainerFactuurIds: text('moneybird_retainer_factuur_ids').array().notNull().default(sql`ARRAY[]::text[]`),
    /** Het laatst berekende retainerbudget (Moneybird en ClickUp), voor de bedrijvenlijst. Live berekenen per klant is te traag. */
    retainerSaldoCents: bigint('retainer_saldo_cents', { mode: 'number' }),
    retainerSaldoOp: timestamp('retainer_saldo_op', { withTimezone: true }),
    verzendmethode: verzendmethodeEnum('verzendmethode'),
    /**
     * Betaalt via automatische incasso (SEPA). Levert 1% extra korting op het
     * klantniveau op. Na een storno zet het team dit uit.
     */
    automatischeIncasso: boolean('automatische_incasso').notNull().default(false),
    /** Projectnummer zoals dat in Moneybird als extra veld staat. */
    projectNumber: text('project_number'),

    /* --- Facturatie ---
       Apart van het bezoekadres, want de post gaat vaak ergens anders heen
       dan waar je op de koffie komt. Leeg laten betekent: gebruik het adres
       hierboven. */
    invoiceEmail: text('invoice_email'),
    invoiceAddressLine: text('invoice_address_line'),
    invoicePostalCode: text('invoice_postal_code'),
    invoiceCity: text('invoice_city'),
    /** Klantnummer of referentie die op de factuur moet. */
    invoiceReference: text('invoice_reference'),
    /** T.a.v. op de factuur, als die naar een specifiek persoon moet. */
    invoiceAttn: text('invoice_attn'),
    paymentTermDays: integer('payment_term_days'),

    /* --- Profiel ---
       Waarmee je klanten met elkaar kunt vergelijken en filteren: waar zitten
       ze, wat doen ze, hoe groot zijn ze, en hoe staat de relatie ervoor. */

    /** Regio, bijv. Zuid-Limburg. Los van de stad: daarop filter je. */
    region: text('region'),
    legalForm: legalFormEnum('legal_form'),
    /** Wanneer het bedrijf is opgericht. Levert ook jubilea op. */
    foundedOn: timestamp('founded_on', { withTimezone: true }),
    relationHealth: relationHealthEnum('relation_health'),
    /** Eén zin: waar verdienen ze hun geld mee. */
    coreActivity: text('core_activity'),
    employeeCount: integer('employee_count'),
    /**
     * Jaaromzet bij benadering, in centen.
     *
     * Bigint omdat centen bij een omzet boven 21 miljoen niet meer in een
     * gewone integer passen, en dat is precies het soort grens waar je pas
     * tegenaan loopt als het misgaat.
     */
    annualRevenueCents: bigint('annual_revenue_cents', { mode: 'number' }),

    /* --- Online ---
       Waar ze te vinden zijn. Handig bij een audit en bij het opstellen van
       een voorstel: je ziet in één blik welke kanalen ze wel en niet hebben. */
    linkedinUrl: text('linkedin_url'),
    facebookUrl: text('facebook_url'),
    instagramUrl: text('instagram_url'),
    youtubeUrl: text('youtube_url'),
    tiktokUrl: text('tiktok_url'),

    /** Bij welk bureau zaten ze hiervoor, en waarom zijn ze weg. */
    previousAgencies: text('previous_agencies'),
    /** Waar je bij deze klant op moet letten. Kort en concreet. */
    alertOn: text('alert_on'),

    /* --- Commercieel --- */
    /** Waar deze lead vandaan kwam. Blijft staan als hij klant wordt; dat is
        precies wat je wilt weten als je vraagt wat het meeste oplevert. */
    leadSource: leadSourceEnum('lead_source'),
    /** Wat de volgende stap is, en wanneer. Dit is de pijplijn zonder bord. */
    nextActionOn: timestamp('next_action_on', { withTimezone: true }),
    nextActionNote: text('next_action_note'),

    /* --- Intelligence ---
       Inzicht in hoe het bedrijf ervoor staat in AI (later ook social en
       search). Leeg: geen Intelligence. Een aanmelding via de website zet
       dit op aangevraagd; het team zet het op actief of gestopt. */
    intelligenceStatus: intelligenceStatusEnum('intelligence_status'),
    intelligenceSinds: timestamp('intelligence_sinds', { withTimezone: true }),

    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    /**
     * Opgegaan in een ander bedrijf (samenvoegen van dubbelen). Alles wat kon
     * verhuizen, staat bij dat bedrijf; deze rij blijft bewaard zoals hij was,
     * met wat er niet mee kon. Zo raakt er bij samenvoegen niets kwijt.
     */
    samengevoegdIn: uuid('samengevoegd_in').references((): AnyPgColumn => organizations.id, { onDelete: 'set null' }),
    /**
     * Voor het klantniveau één groep met een ander bedrijf, het hoofd van de
     * groep (zoals een hotel en een restaurant van dezelfde eigenaar). De
     * omzet telt samen en alle bedrijven in de groep krijgen hetzelfde niveau.
     */
    niveauGroep: uuid('niveau_groep').references((): AnyPgColumn => organizations.id, { onDelete: 'set null' }),
  },
  (t) => [
    check('organization_niet_in_zichzelf', sql`${t.samengevoegdIn} IS NULL OR ${t.samengevoegdIn} <> ${t.id}`),
    check('organization_groep_niet_zichzelf', sql`${t.niveauGroep} IS NULL OR ${t.niveauGroep} <> ${t.id}`),
    index('organizations_niveau_groep_idx').on(t.niveauGroep),
    uniqueIndex('organizations_slug_idx').on(t.slug),
    uniqueIndex('organizations_clickup_idx').on(t.clickupCompanyId),
    index('organizations_status_idx').on(t.status),
    index('organizations_industry_idx').on(t.industry),
    index('organizations_region_idx').on(t.region),
    // Een dubbel klantnummer laat de ClickUp-automatisering stilletjes naar
    // de verkeerde klant wijzen. Dat vangt de database af.
    uniqueIndex('organizations_customer_number_idx').on(t.customerNumber),
    uniqueIndex('organizations_moneybird_idx').on(t.moneybirdContactId),
    uniqueIndex('organizations_wallet_clickup_list_idx').on(t.walletClickupListId),
    index('organizations_health_idx').on(t.relationHealth),
    check(
      'organization_employee_count_valid',
      sql`${t.employeeCount} IS NULL OR ${t.employeeCount} >= 0`,
    ),
    check(
      'organization_revenue_not_negative',
      sql`${t.annualRevenueCents} IS NULL OR ${t.annualRevenueCents} >= 0`,
    ),
    // Om "wat staat er deze week open" te kunnen vragen zonder alles te lezen.
    index('organizations_next_action_idx').on(t.nextActionOn),
    check(
      'organization_payment_term_positive',
      sql`${t.paymentTermDays} IS NULL OR ${t.paymentTermDays} > 0`,
    ),
    check('organization_intelligence_compleet', sql`(${t.intelligenceStatus} IS NULL) = (${t.intelligenceSinds} IS NULL)`),
  ],
)

/* ---------------------------- Contactpersonen --------------------------- */

/**
 * Een contactpersoon bij een klant.
 *
 * Dit is met opzet iets anders dan een rij in `users`. Een contactpersoon is
 * CRM-gegeven: wie bel je, wie tekent, wie krijgt de factuur. Een user is een
 * identiteit die kan inloggen. De meeste contactpersonen hoeven nooit in te
 * loggen, en niet elke inlogger is een contactpersoon. Wil je iemand beide
 * geven, dan wijst userId naar het account.
 */
export const contacts = pgTable(
  'contacts',
  {
    id: uuid('id').primaryKey().defaultRandom(),

    /* --- Bij wie hoort deze persoon ---
       Precies een van de twee is gevuld. Een contactpersoon hoort bij een
       klant OF bij een partner, nooit bij allebei en nooit bij geen van
       beide; de check onderaan houdt dat tegen.

       Waarom partners hier en niet in een eigen tabel: het is dezelfde soort
       mens met dezelfde soort gegevens. Een tweede tabel betekent twee
       formulieren, twee zoekfuncties en een verjaardagsoverzicht dat de
       halve wereld mist. */
    organizationId: uuid('organization_id').references(() => organizations.id, {
      onDelete: 'cascade',
    }),
    partnerId: uuid('partner_id').references(() => partners.id, { onDelete: 'cascade' }),
    /**
     * Waar iemand werkt, als tekst. Voor een los contact in het adresboek:
     * "Jan, Rabobank" zonder dat de Rabobank een klant in het portaal wordt.
     */
    companyName: text('company_name'),

    /**
     * De volledige naam zoals je hem toont.
     *
     * De app stelt hem samen uit de delen hieronder. Zo staat er nooit een
     * naam op het scherm die iets anders zegt dan de velden waarop je
     * sorteert of waarmee je een aanhef maakt.
     */
    name: text('name').notNull(),
    firstName: text('first_name'),
    /** Tussenvoegsel: van, de, van der. Apart, want je sorteert er niet op. */
    infix: text('infix'),
    lastName: text('last_name'),
    aanhef: aanhefEnum('aanhef'),
    /** Profielfoto. Leeg laat de initialen zien. */
    avatarImageId: uuid('avatar_image_id'),
    /** Functie binnen het bedrijf, bijv. Eigenaar of Marketing manager. */
    jobTitle: text('job_title'),
    email: text('email'),
    phone: text('phone'),
    mobile: text('mobile'),
    linkedinUrl: text('linkedin_url'),
    /** Afdeling, bijv. Marketing of Directie. */
    department: text('department'),

    /* --- Verjaardag ---
       Dag en maand apart, want lang niet iedereen deelt zijn geboortejaar en
       een verzonnen jaartal is erger dan geen jaartal. Ze horen wel bij
       elkaar: een dag zonder maand zegt niets. */
    birthDay: integer('birth_day'),
    birthMonth: integer('birth_month'),
    birthYear: integer('birth_year'),

    /* --- Attentiewaarde ---
       Dit deel maakt het verschil tussen een adresboek en iemand kennen. Het
       is allemaal optioneel: een half ingevuld profiel is beter dan een leeg
       profiel dat niemand durft aan te raken. */

    /** Hoe je hem het makkelijkst bereikt. */
    preferredChannel: kanaalEnum('preferred_channel'),
    /** D, I, S of C: hoe iemand het liefst benaderd wordt. */
    discType: discEnum('disc_type'),
    drinkPreference: drinkEnum('drink_preference'),
    /** Naam van de partner. Eén veld: we bouwen geen stamboom. */
    partnerName: text('partner_name'),
    /** Waar hij vandaan komt, waar we hem van kennen, wat zijn verhaal is. */
    background: text('background'),
    /** Vrij veld: voetbal, wielrennen, koken. Kommagescheiden leest prima. */
    hobbies: text('hobbies'),

    /** De vaste contactpersoon. Er kan er maar één per klant zijn. */
    isPrimary: boolean('is_primary').notNull().default(false),
    /** Krijgt de facturen. Meerdere mensen mogen dit zijn. */
    receivesInvoices: boolean('receives_invoices').notNull().default(false),
    /** (Mede-)eigenaar van het bedrijf. Meerdere mensen mogen dit zijn. */
    isEigenaar: boolean('is_eigenaar').notNull().default(false),

    /** Optioneel gekoppeld aan een account dat kan inloggen. */
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),

    notes: text('notes'),
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    /** Opgegaan in een andere contactpersoon van hetzelfde bedrijf. Blijft bewaard, op niet-actief. */
    samengevoegdIn: uuid('samengevoegd_in').references((): AnyPgColumn => contacts.id, { onDelete: 'set null' }),
  },
  (t) => [
    check('contact_niet_in_zichzelf', sql`${t.samengevoegdIn} IS NULL OR ${t.samengevoegdIn} <> ${t.id}`),
    index('contacts_org_idx').on(t.organizationId),
    index('contacts_partner_idx').on(t.partnerId),
    // Een contactpersoon hangt aan een klant, aan een partner of aan niets:
    // het adresboek (Contacten) is voor iedereen die we kennen, ook zonder
    // bedrijf. Wel nooit aan allebei, anders weet niemand waar hij hoort.
    check(
      'contact_niet_bij_allebei',
      sql`${t.organizationId} IS NULL OR ${t.partnerId} IS NULL`,
    ),
    // Om "wie is er deze maand jarig" te kunnen vragen.
    index('contacts_birthday_idx').on(t.birthMonth, t.birthDay),
    check(
      'contact_birthday_complete',
      sql`(${t.birthDay} IS NULL) = (${t.birthMonth} IS NULL)`,
    ),
    check(
      'contact_birth_day_valid',
      sql`${t.birthDay} IS NULL OR (${t.birthDay} >= 1 AND ${t.birthDay} <= 31)`,
    ),
    check(
      'contact_birth_month_valid',
      sql`${t.birthMonth} IS NULL OR (${t.birthMonth} >= 1 AND ${t.birthMonth} <= 12)`,
    ),
    check(
      'contact_birth_year_valid',
      sql`${t.birthYear} IS NULL OR (${t.birthYear} >= 1900 AND ${t.birthYear} <= 2100)`,
    ),
    index('contacts_name_idx').on(t.name),
    uniqueIndex('contacts_user_idx').on(t.userId),
    // Twee vaste contactpersonen bij dezelfde klant betekent dat niemand
    // weet wie je moet bellen. De index staat alleen op de primaire rijen,
    // zodat er wel meerdere niet-primaire contacten mogen bestaan.
    uniqueIndex('contacts_one_primary_idx')
      .on(t.organizationId)
      .where(sql`${t.isPrimary}`),
    // Hetzelfde voor een partner: bij de drukker bel je een vaste persoon.
    uniqueIndex('contacts_one_primary_partner_idx')
      .on(t.partnerId)
      .where(sql`${t.isPrimary}`),
  ],
)

/* ------------------------------- Offertes ------------------------------- */

/**
 * Een offerte aan een klant.
 *
 * Een offerte kan werk van onszelf bevatten, werk dat een partner uitvoert,
 * of allebei. Bij een doorzetopdracht koop je bij de partner in en zet je er
 * je eigen marge en uren bovenop; de klant ziet één voorstel.
 *
 * De bedragen staan op de regels, niet hier. Een totaal dat als kolom wordt
 * bijgehouden loopt vroeg of laat uit de pas met de regels waar het uit
 * hoort te volgen.
 */
/* -------------------------------------------------------------------------
   Accountmanagers.

   Normaal is er één per klant, maar het kunnen er meer zijn — bij een klant
   waar zowel een strateeg als een performance-specialist op zit. Daarom een
   eigen tabel en geen kolom op het bedrijf: een kolom dwingt je tot één, en
   dan ga je de tweede in een notitieveld zetten.
   ------------------------------------------------------------------------- */

export const organizationOwners = pgTable(
  'organization_owners',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** Waarvoor deze persoon aanspreekpunt is, bijv. Strategie of SEA. */
    role: text('role'),
    /** De eerste aanspreekpartner. Er kan er maar één zijn. */
    isPrimary: boolean('is_primary').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // Dezelfde collega twee keer op dezelfde klant is een vergissing.
    uniqueIndex('organization_owners_pair_idx').on(t.organizationId, t.userId),
    index('organization_owners_user_idx').on(t.userId),
    // Eén eerste aanspreekpartner per klant, afgedwongen door de database.
    uniqueIndex('organization_owners_primary_idx')
      .on(t.organizationId)
      .where(sql`${t.isPrimary}`),
  ],
)

/* -------------------------------------------------------------------------
   Labels.

   Post-its op een bedrijf: "heeft webshop", "seizoensgebonden", "Limburg".
   Dit is de ontsnapping voor alles wat we niet als veld hebben voorzien,
   zonder dat er voor elke inval een migratie nodig is.
   ------------------------------------------------------------------------- */

export const tags = pgTable(
  'tags',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    /** Kleur uit de huisstijl, voor herkenbaarheid in een lange lijst. */
    color: text('color'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // Twee keer hetzelfde label is twee halve groepen.
    uniqueIndex('tags_name_idx').on(sql`lower(${t.name})`),
  ],
)

export const organizationTags = pgTable(
  'organization_tags',
  {
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    tagId: uuid('tag_id')
      .notNull()
      .references(() => tags.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.organizationId, t.tagId] }),
    index('organization_tags_tag_idx').on(t.tagId),
  ],
)

/* -------------------------------------------------------------------------
   Tijdlijn.

   Hier staat alleen wat iemand met de hand vastlegt: een gesprek, een
   bezoek, een notitie. Offertes, facturen en boekingen staan al ergens
   anders en worden bij het tonen door de tijdlijn gemengd. Ze hier nog eens
   overschrijven zou betekenen dat er twee waarheden zijn die uit elkaar
   kunnen lopen, en dat is precies wat dit systeem niet moet doen.
   ------------------------------------------------------------------------- */

export const activities = pgTable(
  'activities',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    /** Met wie, als het om een persoon ging. */
    contactId: uuid('contact_id').references(() => contacts.id, { onDelete: 'set null' }),
    /**
     * Bij welke deal het hoorde, als het een verkoopgesprek was.
     *
     * Leeg is normaal: het meeste contact gaat niet over een lopende deal.
     * Staat het er wel, dan verschijnt het gesprek zowel op de tijdlijn van
     * de klant als op de dealkaart, zonder dat het twee keer is vastgelegd.
     */
    dealId: uuid('deal_id').references(() => deals.id, { onDelete: 'set null' }),
    /** Wie het vastlegde. Blijft leeg als die collega later vertrekt. */
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),

    kind: activityKindEnum('kind').notNull().default('note'),
    subject: text('subject').notNull(),
    body: text('body'),

    /** Wanneer het gebeurde — niet wanneer het werd ingevoerd. */
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('activities_org_idx').on(t.organizationId, t.occurredAt),
    index('activities_contact_idx').on(t.contactId),
    index('activities_deal_idx').on(t.dealId),
    check('activity_subject_not_empty', sql`length(trim(${t.subject})) > 0`),
  ],
)

export const quotes = pgTable(
  'quotes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict' }),

    /** Offertenummer zoals de klant het ziet, bijv. OFF-2026-014. */
    number: text('number').notNull(),
    title: text('title').notNull(),
    status: quoteStatusEnum('status').notNull().default('draft'),

    /** Contactpersoon aan wie de offerte is gericht. */
    contactId: uuid('contact_id').references(() => contacts.id, { onDelete: 'set null' }),

    /** Inleidende tekst boven de regels. */
    introText: text('intro_text'),
    /** Voorwaarden onder de regels. */
    termsText: text('terms_text'),

    vatRatePercent: integer('vat_rate_percent').notNull().default(21),

    issuedOn: timestamp('issued_on', { withTimezone: true }).notNull().defaultNow(),
    validUntil: timestamp('valid_until', { withTimezone: true }),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    decidedAt: timestamp('decided_at', { withTimezone: true }),

    /** Waarom afgewezen; leerzaam bij het volgende voorstel. */
    declineReason: text('decline_reason'),

    notes: text('notes'),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('quotes_org_idx').on(t.organizationId),
    index('quotes_status_idx').on(t.status),
    uniqueIndex('quotes_number_idx').on(t.number),
    check(
      'quote_vat_valid',
      sql`${t.vatRatePercent} >= 0 AND ${t.vatRatePercent} <= 100`,
    ),
  ],
)

/**
 * Een regel op een offerte.
 *
 * Elke regel kent TWEE bedragen: wat de klant betaalt (unitPriceCents) en wat
 * het ons kost (unitCostCents). Bij een partnerregel is de kostprijs wat de
 * partner ons factureert; bij een eigen dienst de interne kostprijs. Daaruit
 * volgt de marge per regel, per offerte en per partner, zonder dat daar een
 * aparte administratie voor nodig is.
 */
export const quoteLines = pgTable(
  'quote_lines',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    quoteId: uuid('quote_id')
      .notNull()
      .references(() => quotes.id, { onDelete: 'cascade' }),

    /** Volgorde op de offerte. */
    sortOrder: integer('sort_order').notNull().default(0),
    kind: quoteLineKindEnum('kind').notNull().default('custom'),

    /** Bij kind 'service': welke dienst uit de catalogus. */
    serviceId: uuid('service_id').references(() => services.id, { onDelete: 'set null' }),
    /** Bij kind 'partner': wie het uitvoert. */
    partnerId: uuid('partner_id').references(() => partners.id, { onDelete: 'restrict' }),

    description: text('description').notNull(),
    /** Toelichting die de klant leest. */
    detail: text('detail'),

    /** Aantal in honderdsten, zodat 1,5 uur ook kan. */
    quantityHundredths: integer('quantity_hundredths').notNull().default(100),
    /** Wat de klant per eenheid betaalt, in centen. */
    unitPriceCents: integer('unit_price_cents').notNull(),
    /** Wat het ons per eenheid kost, in centen. Leeg = onbekend. */
    unitCostCents: integer('unit_cost_cents'),

    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('quote_lines_quote_idx').on(t.quoteId, t.sortOrder),
    index('quote_lines_partner_idx').on(t.partnerId),
    index('quote_lines_service_idx').on(t.serviceId),
    // Een aantal van nul levert een regel op die niets doet maar wel
    // meetelt in het overzicht.
    check('quote_line_quantity_positive', sql`${t.quantityHundredths} > 0`),
    // Een kortingsregel is negatief; alle andere regels positief.
    check(
      'quote_line_price_sign',
      sql`(${t.kind} = 'discount' AND ${t.unitPriceCents} < 0)
       OR (${t.kind} <> 'discount' AND ${t.unitPriceCents} > 0)`,
    ),
    check(
      'quote_line_cost_not_negative',
      sql`${t.unitCostCents} IS NULL OR ${t.unitCostCents} >= 0`,
    ),
    // Een partnerregel zonder partner is niet terug te voeren op wie het
    // uitvoert, en valt dus buiten de partnerrapportage.
    check(
      'partner_line_needs_partner',
      sql`(${t.kind} <> 'partner') OR (${t.partnerId} IS NOT NULL)`,
    ),
  ],
)

/* ---------------------------- Accountregister --------------------------- */

/**
 * WELKE systemen een klant heeft en wie erbij kan. Bewust GEEN wachtwoorden.
 *
 * Er is met opzet geen kolom voor een wachtwoord, sleutel of token, ook niet
 * versleuteld. De reden: zodra de inloggegevens van tientallen klanten in
 * deze database staan, is één lek geen incident meer maar een sleutelbos
 * naar alle klantomgevingen tegelijk. Dat risico hoort bij een
 * wachtwoordmanager die daarvoor gebouwd en gecontroleerd is.
 *
 * Wat hier wel staat is het overzicht: welk systeem, van wie het account is,
 * of er tweestapsverificatie op zit, en WAAR het wachtwoord te vinden is
 * (vaultReference). Daarmee kun je in een oogopslag zien wat er bij een
 * klant hoort, zonder dat dit bestand zelf een doelwit wordt.
 *
 * Er staat een test op die faalt zodra iemand hier alsnog een
 * wachtwoordkolom aan toevoegt.
 */
export const accounts = pgTable(
  'accounts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),

    /** Hoe wij het noemen, bijv. "WordPress admin". */
    name: text('name').notNull(),
    /** Het systeem: WordPress, Google Ads, Meta Business Manager, ... */
    system: text('system'),
    url: text('url'),

    /**
     * Waarmee je inlogt: meestal een e-mailadres. Dit is geen geheim, maar
     * wel de helft van de sleutel, dus het staat alleen in het beheer.
     */
    loginHint: text('login_hint'),

    owner: accountOwnerEnum('owner').notNull().default('client'),

    /**
     * Waar het wachtwoord staat, bijv. de naam van het item in 1Password.
     * Een verwijzing, geen inhoud.
     */
    vaultReference: text('vault_reference'),
    /**
     * Directe link naar het item in de wachtwoordmanager (Bitwarden).
     * Dit is een verwijzing, geen geheim: wie de link opent moet nog steeds
     * zelf in Bitwarden kunnen. Het scheelt alleen het zoeken.
     */
    vaultUrl: text('vault_url'),

    hasMfa: boolean('has_mfa').notNull().default(false),
    /** Wie de tweestapscode kan geven. */
    mfaNotes: text('mfa_notes'),

    notes: text('notes'),
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('accounts_org_idx').on(t.organizationId),
    index('accounts_system_idx').on(t.system),
  ],
)

/* ------------------------------- Partners ------------------------------- */

/**
 * Een externe partner: fotograaf, drukker, videograaf, freelance developer.
 * Hier staan de afspraken die met hen gelden, los van een specifieke klant.
 */
export const partners = pgTable(
  'partners',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    type: partnerTypeEnum('type').notNull().default('other'),

    contactName: text('contact_name'),
    email: text('email'),
    phone: text('phone'),
    website: text('website'),

    kvkNumber: text('kvk_number'),
    vatNumber: text('vat_number'),

    /* --- Tariefafspraken --- */
    /** Uurtarief in centen. */
    hourlyRateCents: integer('hourly_rate_cents'),
    /** Dagtarief in centen. */
    dayRateCents: integer('day_rate_cents'),
    /** Betaaltermijn in dagen. */
    paymentTermDays: integer('payment_term_days'),
    /** Wat er verder is afgesproken: staffels, reiskosten, voorwaarden. */
    agreementNotes: text('agreement_notes'),

    notes: text('notes'),

    /* --- Het matchprofiel: waarmee een aanvraag bij de juiste partner komt --- */
    /** Wat de partner maakt: Video, Fotografie, Drone, Animatie, ... (SPECIALISMEN in partneraanvragen.ts). */
    specialismen: text('specialismen').array().notNull().default(sql`ARRAY[]::text[]`),
    /** De branches waar de partner graag en goed voor werkt. */
    branches: text('branches').array().notNull().default(sql`ARRAY[]::text[]`),
    /** Waar de partner werkt en tegen welke reiskosten. */
    werkgebied: text('werkgebied'),
    /** Stijl, uitrusting, sterke punten: waarom je deze partner kiest. */
    sterktes: text('sterktes'),

    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('partners_name_idx').on(t.name),
    index('partners_type_idx').on(t.type),
    index('partners_active_idx').on(t.active),
    check(
      'partner_hourly_positive',
      sql`${t.hourlyRateCents} IS NULL OR ${t.hourlyRateCents} > 0`,
    ),
    check('partner_day_positive', sql`${t.dayRateCents} IS NULL OR ${t.dayRateCents} > 0`),
    check(
      'partner_term_positive',
      sql`${t.paymentTermDays} IS NULL OR ${t.paymentTermDays} > 0`,
    ),
  ],
)

/**
 * Welke partner bij welke klant hoort, en in welke rol.
 * Dit is waar "de huisfotograaf van Hotel Voncken" vandaan komt.
 */
export const organizationPartners = pgTable(
  'organization_partners',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    partnerId: uuid('partner_id')
      .notNull()
      .references(() => partners.id, { onDelete: 'cascade' }),

    /** De rol bij deze klant, bijv. Huisfotograaf of Vaste drukker. */
    role: text('role').notNull(),
    /** Afwijkend uurtarief voor deze klant, in centen. Leeg = het standaardtarief. */
    customHourlyRateCents: integer('custom_hourly_rate_cents'),
    since: timestamp('since', { withTimezone: true }),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('org_partners_org_idx').on(t.organizationId),
    index('org_partners_partner_idx').on(t.partnerId),
    // Dezelfde partner twee keer aan dezelfde klant hangen levert alleen
    // verwarring op over welke afspraak geldt.
    uniqueIndex('org_partners_pair_idx').on(t.organizationId, t.partnerId),
    check(
      'org_partner_rate_positive',
      sql`${t.customHourlyRateCents} IS NULL OR ${t.customHourlyRateCents} > 0`,
    ),
  ],
)

/**
 * Extra bedrijven waar een contactpersoon bij hoort.
 *
 * Het hoofdbedrijf blijft contacts.organizationId: daar hangen de vaste
 * contactpersoon, de facturen en alles wat al bestond aan. Deze tabel is voor
 * de rest: de eigenaar van drie zaken, de adviseur die bij twee klanten in
 * het bestuur zit. Op elk van die bedrijven staat hij dan bij de contacten.
 * Vertrekt hij ergens, dan blijft de rij staan met een einddatum.
 */
export const contactOrganizations = pgTable(
  'contact_organizations',
  {
    contactId: uuid('contact_id')
      .notNull()
      .references(() => contacts.id, { onDelete: 'cascade' }),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    /** Wat hij bij dit bedrijf doet, bijv. Eigenaar of Bestuurslid. */
    role: text('role'),
    /**
     * Gevuld als hij er niet meer werkt. De rij blijft staan als geschiedenis:
     * "werkte tot december bij Hotel X". Leeg is een lopende koppeling.
     */
    endedOn: timestamp('ended_on', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ name: 'contact_organizations_pk', columns: [t.contactId, t.organizationId] }), index('contact_organizations_org_idx').on(t.organizationId)],
)

/* ------------------------------ Gebruikers ------------------------------ */

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    email: text('email').notNull(),
    name: text('name'),
    role: userRoleEnum('role').notNull().default('client'),
    /** Verplicht voor klanten, leeg voor JR-medewerkers. */
    organizationId: uuid('organization_id').references(() => organizations.id, {
      onDelete: 'cascade',
    }),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),

    /* --- Portfolio ---
       Niet elke collega draagt een klantportfolio. Wie dat wel doet krijgt
       een eigen kolom op het portfoliobord, met een maandelijks doel om de
       belasting tegen af te zetten. */
    isMarketingManager: boolean('is_marketing_manager').notNull().default(false),
    /**
     * Eigenaar van James Robinson. Eigenaren tekenen standaard elk contract
     * namens de werkgever; bij het opstellen kun je iemand uitvinken.
     */
    isOwner: boolean('is_owner').notNull().default(false),
    /** Maanddoel in centen, bijv. 2000000 voor 20.000 euro. */
    monthlyTargetCents: integer('monthly_target_cents'),

    /* --- Wie is dit --- */
    jobTitle: text('job_title'),
    /** Afdeling: Marketing, Web, Managed Services, Content Creatie. */
    department: text('department'),
    phone: text('phone'),
    mobile: text('mobile'),
    linkedinUrl: text('linkedin_url'),

    /* --- Verjaardag ---
       Zelfde afspraak als bij contactpersonen: dag en maand horen bij elkaar,
       het jaar mag je weglaten. Collega's staan hierdoor in hetzelfde
       attentieoverzicht als klanten; dat is waar het om begonnen was. */
    birthDay: integer('birth_day'),
    birthMonth: integer('birth_month'),
    birthYear: integer('birth_year'),

    /* --- In dienst --- */
    startedOn: timestamp('started_on', { withTimezone: true }),
    endedOn: timestamp('ended_on', { withTimezone: true }),
    /** Contracturen per week, in kwartieren: 3200 is 32 uur. */
    contractHoursPerWeekQuarters: integer('contract_hours_week_quarters'),
    /**
     * Wat een uur van deze collega ons kost, in centen.
     *
     * Alleen zichtbaar voor beheerders: dit ligt dicht tegen salaris aan en
     * hoort niet op een scherm dat het hele team openslaat.
     */
    hourlyCostCents: integer('hourly_cost_cents'),
    /**
     * Wat een uur van deze collega een klant kost, in centen: het verkooptarief
     * voor consultancy op uurbasis. Anders dan de kostprijs hierboven mag het
     * hele team dit zien, want het staat in voorstellen.
     */
    sellRateCents: integer('sell_rate_cents'),
    /**
     * Het profiel voor voorstellen: intro, expertise, ervaring, quote
     * en de rest van wat op een cv staat. Eén document, omdat het in de
     * onepager als geheel terugkomt en de velden nog zullen groeien. Wat erin
     * mag, staat in src/lib/voorstel-profiel.ts.
     */
    voorstelProfiel: jsonb('voorstel_profiel'),

    firstName: text('first_name'),
    infix: text('infix'),
    lastName: text('last_name'),
    aanhef: aanhefEnum('aanhef'),
    avatarImageId: uuid('avatar_image_id'),

    /**
     * Bcrypt-hash van het wachtwoord, gemaakt door pgcrypto.
     *
     * Dit is geen bewaard geheim: uit een bcrypt-hash valt het wachtwoord niet
     * terug te rekenen, en er zit een salt in zodat twee mensen met hetzelfde
     * wachtwoord een andere hash krijgen.
     *
     * Het hashen én het vergelijken gebeurt in de database met pgcrypto. Dat
     * scheelt een extra pakket, en het betekent dat een wachtwoord ook met één
     * regel SQL te zetten is — precies wat je nodig hebt als niemand kan
     * inloggen en de mail het niet doet.
     *
     * Leeg betekent: deze gebruiker logt in met een inloglink. Dat blijft de
     * standaard voor klanten.
     */
    passwordHash: text('password_hash'),

    /* Adres en noodcontact: wat je nodig hebt als er iets misgaat of als er
       post heen moet. Geen BSN en geen IBAN — zie de toelichting bij het
       personeelsdossier verderop. */
    addressLine: text('address_line'),
    postalCode: text('postal_code'),
    city: text('city'),
    emergencyContactName: text('emergency_contact_name'),
    emergencyContactPhone: text('emergency_contact_phone'),
    emergencyContactRelation: text('emergency_contact_relation'),

    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    disabledAt: timestamp('disabled_at', { withTimezone: true }),
    /** Klantaccount dat is opgegaan in een ander account van hetzelfde bedrijf. Blijft bewaard, geblokkeerd. */
    samengevoegdIn: uuid('samengevoegd_in').references((): AnyPgColumn => users.id, { onDelete: 'set null' }),
  },
  (t) => [
    check('user_niet_in_zichzelf', sql`${t.samengevoegdIn} IS NULL OR ${t.samengevoegdIn} <> ${t.id}`),
    uniqueIndex('users_email_idx').on(t.email),
    index('users_department_idx').on(t.department),
    index('users_birthday_idx').on(t.birthMonth, t.birthDay),
    check(
      'user_birthday_complete',
      sql`(${t.birthDay} IS NULL) = (${t.birthMonth} IS NULL)`,
    ),
    check(
      'user_birth_day_valid',
      sql`${t.birthDay} IS NULL OR (${t.birthDay} >= 1 AND ${t.birthDay} <= 31)`,
    ),
    check(
      'user_birth_month_valid',
      sql`${t.birthMonth} IS NULL OR (${t.birthMonth} >= 1 AND ${t.birthMonth} <= 12)`,
    ),
    check(
      'user_contract_hours_valid',
      sql`${t.contractHoursPerWeekQuarters} IS NULL OR (${t.contractHoursPerWeekQuarters} > 0 AND ${t.contractHoursPerWeekQuarters} <= 8000)`,
    ),
    check(
      'user_hourly_cost_not_negative',
      sql`${t.hourlyCostCents} IS NULL OR ${t.hourlyCostCents} >= 0`,
    ),
    // Uit dienst voordat je begon kan niet.
    check(
      'user_employment_order',
      sql`${t.endedOn} IS NULL OR ${t.startedOn} IS NULL OR ${t.endedOn} >= ${t.startedOn}`,
    ),
    check(
      'user_target_positive',
      sql`${t.monthlyTargetCents} IS NULL OR ${t.monthlyTargetCents} > 0`,
    ),
    // Een doel zonder portfolio zegt niets; het hoort bij de rol.
    check(
      'user_target_needs_manager',
      sql`${t.monthlyTargetCents} IS NULL OR ${t.isMarketingManager}`,
    ),
    index('users_org_idx').on(t.organizationId),
    // Een klant zonder organisatie zou nergens bij horen en dus alles of
    // niets kunnen zien. De database weigert dat.
    check(
      'client_needs_org',
      sql`(${t.role} <> 'client') OR (${t.organizationId} IS NOT NULL)`,
    ),
  ],
)

/* ------------------------------- Sessies -------------------------------- */

/** Eenmalige inloglink. Wordt na gebruik ongeldig gemaakt. */
export const loginTokens = pgTable(
  'login_tokens',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** SHA-256 van het token. De klare waarde staat alleen in de e-mail. */
    tokenHash: text('token_hash').notNull(),
    email: text('email').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    consumedAt: timestamp('consumed_at', { withTimezone: true }),
    requestedIp: text('requested_ip'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('login_tokens_hash_idx').on(t.tokenHash),
    index('login_tokens_email_idx').on(t.email),
  ],
)

/* ------------------------------- Wallets -------------------------------- */

export const wallets = pgTable(
  'wallets',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    /** Bijv. "Marketing abonnement" of "Strippenkaart 2026". */
    name: text('name').notNull(),
    /** Task-id van het abonnement in ClickUp, als die er is. */
    clickupSubscriptionId: text('clickup_subscription_id'),
    status: walletStatusEnum('status').notNull().default('active'),
    /**
     * Optionele ondergrens waarbij de klant en het team een signaal krijgen.
     * In centen. Leeg = geen signaal.
     */
    lowBalanceThresholdCents: integer('low_balance_threshold_cents'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    closedAt: timestamp('closed_at', { withTimezone: true }),
  },
  (t) => [
    index('wallets_org_idx').on(t.organizationId),
    uniqueIndex('wallets_clickup_idx').on(t.clickupSubscriptionId),
  ],
)

/* ------------------------------- Diensten ------------------------------- */

/**
 * De dienstencatalogus: wat James Robinson levert en wat het kost.
 *
 * Het tarief hier is het TARIEF VAN NU. Bij het boeken wordt het naar de
 * boeking gekopieerd, zodat een prijswijziging nooit oude boekingen raakt.
 */
export const services = pgTable(
  'services',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** Korte code voor intern gebruik, bijv. SOC-POST. */
    code: text('code'),
    name: text('name').notNull(),
    description: text('description'),
    /** Productgroep zoals in ClickUp: SEA, SEO, Social Management, ... */
    category: text('category'),
    /** Afdeling: Marketing, Web, Managed Services, Content Creatie. */
    department: text('department'),
    unit: serviceUnitEnum('unit').notNull().default('piece'),
    /** Verkooptarief per eenheid, in centen. */
    unitPriceCents: integer('unit_price_cents').notNull(),
    /**
     * Kostprijs per eenheid in centen: inkoop of interne uurkosten.
     * Alleen voor de marge in het financiele overzicht; klanten zien dit
     * nooit.
     */
    costPriceCents: integer('cost_price_cents'),
    /** Verwachte tijd per eenheid in minuten, voor capaciteitsplanning. */
    estimatedMinutes: integer('estimated_minutes'),
    /** Interne notities, bijv. wat er wel en niet bij hoort. */
    notes: text('notes'),
    /**
     * Telt mee voor het klantniveau (Brons, Zilver, Goud, Blue). Alles wat
     * aan James Robinson betaald wordt telt mee, behalve doorbelast
     * advertentiebudget.
     */
    countsTowardStatus: boolean('counts_toward_status').notNull().default(true),
    /**
     * Krijgt de procentuele korting van het klantniveau. Alleen eigen werk;
     * licenties, drukwerk en hosting krijgen vaste extra's in plaats van een
     * percentage.
     */
    statusDiscount: boolean('status_discount').notNull().default(true),
    /** De vanafprijs die iemand zonder login ziet, in centen. Leeg = niet tonen. */
    fromPriceCents: integer('from_price_cents'),
    /** Het grootboek in Moneybird waarop deze dienst gefactureerd wordt. */
    moneybirdLedgerId: text('moneybird_ledger_id'),
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('services_name_idx').on(t.name),
    uniqueIndex('services_code_idx').on(t.code),
    index('services_active_idx').on(t.active),
    // Een dienst van nul euro is geen dienst maar een vergissing.
    check('service_price_positive', sql`${t.unitPriceCents} > 0`),
    check(
      'service_cost_not_negative',
      sql`${t.costPriceCents} IS NULL OR ${t.costPriceCents} >= 0`,
    ),
    check(
      'service_from_price_positive',
      sql`${t.fromPriceCents} IS NULL OR ${t.fromPriceCents} > 0`,
    ),
  ],
)

/* ------------------------------ Abonnementen ---------------------------- */

/**
 * Een doorlopend abonnement van een klant.
 *
 * Zolang de staat 'active' is, wordt op de facturatiedag van elke maand een
 * factuur aangemaakt en het bedrag als budget bijgeschreven op de wallet.
 * Dat gebeurt door de dagelijkse run in src/lib/billing.ts.
 *
 * Dat een maand niet twee keer gefactureerd kan worden, is geen kwestie van
 * goed opletten: op invoices staat een unieke index op (abonnement, periode).
 * De database weigert de tweede poging, ook als de run dubbel draait.
 */
export const subscriptions = pgTable(
  'subscriptions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    /**
     * De wallet waar het budget op komt.
     * ON DELETE RESTRICT: een wallet met een abonnement eraan verdwijnt niet
     * zomaar, want dan zou het budget nergens meer heen kunnen.
     */
    walletId: uuid('wallet_id')
      .notNull()
      .references(() => wallets.id, { onDelete: 'restrict' }),

    name: text('name').notNull(),
    description: text('description'),

    /**
     * Het maandbudget exclusief btw, in centen: wat de klant aan diensten
     * krijgt en wat er in zijn wallet wordt bijgeschreven.
     */
    amountExclVatCents: integer('amount_excl_vat_cents').notNull(),
    /**
     * Korting in centen: wat er van de factuur af gaat.
     *
     * Het budget blijft heel — de klant krijgt waar hij recht op heeft — maar
     * hij betaalt minder. Zo staat de korting als getal in de administratie
     * in plaats van verstopt in een lager budget, en kun je zien hoeveel we
     * per maand weggeven.
     *
     * Nul bij iedereen die geen korting heeft, en dat is het gewone geval.
     */
    discountCents: integer('discount_cents').notNull().default(0),
    /** Btw-percentage voor de factuur. Het budget is altijd exclusief btw. */
    vatRatePercent: integer('vat_rate_percent').notNull().default(21),

    status: subscriptionStatusEnum('status').notNull().default('active'),

    /**
     * Dag van de maand waarop gefactureerd wordt. Maximaal 28, zodat de
     * dag in februari ook bestaat.
     */
    billingDay: integer('billing_day').notNull().default(2),

    /** Eerste maand die gefactureerd wordt. */
    startedOn: timestamp('started_on', { withTimezone: true }).notNull(),
    /** Laatste maand die gefactureerd wordt. Leeg = doorlopend. */
    endsOn: timestamp('ends_on', { withTimezone: true }),

    /** Optioneel: bij welke dienst uit de catalogus dit abonnement hoort. */
    serviceId: uuid('service_id').references(() => services.id, {
      onDelete: 'set null',
    }),

    /** De status van de koppeling met de terugkerende factuur in Moneybird. */
    moneybirdState: text('moneybird_state', {
      enum: ['wacht', 'maken', 'gekoppeld', 'stoppen', 'gestopt'],
    }),
    moneybirdRecurringId: text('moneybird_recurring_id'),
    moneybirdContactId: text('moneybird_contact_id'),
    moneybirdEersteFactuur: date('moneybird_eerste_factuur', { mode: 'string' }),
    moneybirdSyncFout: text('moneybird_sync_fout'),

    /** Task-id van het abonnement in ClickUp, voor de koppeling. */
    clickupTaskId: text('clickup_task_id'),

    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('subscriptions_org_idx').on(t.organizationId),
    index('subscriptions_wallet_idx').on(t.walletId),
    index('subscriptions_status_idx').on(t.status),
    uniqueIndex('subscriptions_clickup_idx').on(t.clickupTaskId),
    uniqueIndex('subscriptions_moneybird_recurring_idx').on(t.moneybirdRecurringId),
    check('subscription_amount_positive', sql`${t.amountExclVatCents} > 0`),
    check('subscription_discount_not_negative', sql`${t.discountCents} >= 0`),
    // De korting mag het budget niet opeten: dan zou er een factuur van nul
    // of minder uitgaan, en dat is geen factuur meer.
    check(
      'subscription_discount_below_amount',
      sql`${t.discountCents} < ${t.amountExclVatCents}`,
    ),
    check(
      'subscription_billing_day_valid',
      sql`${t.billingDay} >= 1 AND ${t.billingDay} <= 28`,
    ),
    check(
      'subscription_vat_valid',
      sql`${t.vatRatePercent} >= 0 AND ${t.vatRatePercent} <= 100`,
    ),
    // Een einddatum voor de startdatum zou betekenen dat er nooit
    // gefactureerd wordt; dat is bijna zeker een typefout.
    check(
      'subscription_ends_after_start',
      sql`${t.endsOn} IS NULL OR ${t.endsOn} >= ${t.startedOn}`,
    ),
  ],
)

/* ------------------------------- Facturen ------------------------------- */

export const invoices = pgTable(
  'invoices',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    /** Factuurnummer zoals de klant het op de factuur ziet. */
    number: text('number').notNull(),
    description: text('description'),
    /** Bedrag exclusief btw, in centen. De wallet rekent altijd excl. btw. */
    amountExclVatCents: integer('amount_excl_vat_cents').notNull(),
    vatCents: integer('vat_cents').notNull().default(0),
    status: invoiceStatusEnum('status').notNull().default('open'),
    issuedOn: timestamp('issued_on', { withTimezone: true }).notNull(),
    dueOn: timestamp('due_on', { withTimezone: true }),
    paidOn: timestamp('paid_on', { withTimezone: true }),
    /** Id in Moneybird, voor latere koppeling. */
    moneybirdId: text('moneybird_id'),
    pdfUrl: text('pdf_url'),

    /**
     * Gevuld als deze factuur uit een abonnement komt.
     *
     * ON DELETE RESTRICT: een abonnement met facturen kan niet verwijderd
     * worden. Dat is met opzet en om twee redenen. Financiele historie
     * verdwijnt niet, en met SET NULL zou de periode achterblijven zonder
     * abonnement, waardoor de check hieronder zou breken en dezelfde maand
     * opnieuw gefactureerd kon worden. Een abonnement dat afloopt zet je op
     * 'ended'; verwijderen hoort niet.
     */
    subscriptionId: uuid('subscription_id').references(() => subscriptions.id, {
      onDelete: 'restrict',
    }),
    /**
     * De maand waarover deze abonnementsfactuur gaat, als 'JJJJ-MM'.
     * Samen met subscriptionId uniek: dat maakt dubbel factureren
     * onmogelijk in plaats van onwaarschijnlijk.
     */
    period: text('period'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('invoices_org_idx').on(t.organizationId),
    uniqueIndex('invoices_org_number_idx').on(t.organizationId, t.number),
    uniqueIndex('invoices_moneybird_idx').on(t.moneybirdId),
    // De sluitsteen onder de maandelijkse run: een abonnement kan per
    // periode maar een factuur hebben.
    uniqueIndex('invoices_subscription_period_idx').on(t.subscriptionId, t.period),
    index('invoices_subscription_idx').on(t.subscriptionId),
    // Een periode zonder abonnement, of een abonnement zonder periode, zou
    // buiten die unieke index vallen en dus dubbel kunnen.
    check(
      'subscription_needs_period',
      sql`(${t.subscriptionId} IS NULL) = (${t.period} IS NULL)`,
    ),
    check('period_format', sql`${t.period} IS NULL OR ${t.period} ~ '^[0-9]{4}-[0-9]{2}$'`),
  ],
)

/* ------------------------------ Grootboek ------------------------------- */

export const ledgerEntries = pgTable(
  'ledger_entries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    walletId: uuid('wallet_id')
      .notNull()
      .references(() => wallets.id, { onDelete: 'restrict' }),

    kind: entryKindEnum('kind').notNull(),

    /**
     * Bedrag in centen, MET teken:
     *   positief = bijschrijving (budget erbij)
     *   negatief = afschrijving (budget eraf)
     * Het saldo is simpelweg de som van deze kolom.
     */
    amountCents: integer('amount_cents').notNull(),

    /** Wat de klant leest, bijv. "Website wijzigingen". */
    description: text('description').notNull(),
    /** Optionele toelichting, bijv. wat er precies is aangepast. */
    detail: text('detail'),
    /** Productgroep uit ClickUp: SEA, SEO, Social Ads, ... */
    category: text('category'),

    /** Datum waarop het werk is gedaan of het budget is bijgeschreven. */
    bookedOn: timestamp('booked_on', { withTimezone: true }).notNull(),

    source: entrySourceEnum('source').notNull().default('manual'),
    /** Bijv. het ClickUp task-id. Houdt de sync idempotent. */
    sourceRef: text('source_ref'),

    invoiceId: uuid('invoice_id').references(() => invoices.id, { onDelete: 'set null' }),

    /* --- Geleverde dienst (bij afschrijvingen) --- */

    /**
     * Welke dienst er is geleverd. Blijft leeg bij bijschrijvingen en bij
     * losse boekingen zonder dienst uit de catalogus.
     * ON DELETE RESTRICT: een dienst die is geboekt kan niet verdwijnen,
     * anders is niet meer te zien wat er geleverd is.
     */
    serviceId: uuid('service_id').references(() => services.id, {
      onDelete: 'restrict',
    }),
    /** Aantal eenheden, in honderdsten zodat 1,5 uur ook kan (= 150). */
    quantityHundredths: integer('quantity_hundredths'),
    /**
     * Het tarief per eenheid op het moment van boeken, in centen.
     * Bewust gekopieerd van de dienst: een prijswijziging mag oude
     * boekingen niet veranderen.
     */
    unitPriceCents: integer('unit_price_cents'),
    /**
     * De kostprijs per eenheid op het moment van boeken, in centen.
     * Om dezelfde reden gekopieerd: anders verandert de marge van vorig
     * jaar zodra je een inkoopprijs bijwerkt. Klanten zien dit nooit.
     */
    unitCostCents: integer('unit_cost_cents'),

    /**
     * Wie de dienst heeft geleverd. Dit is de basis voor het overzicht per
     * medewerker en is iets anders dan created_by_user_id (wie het invoerde).
     */
    deliveredByUserId: uuid('delivered_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),

    /** Bij een correctie: welke boeking wordt teruggedraaid. */
    reversesEntryId: uuid('reverses_entry_id'),

    createdByUserId: uuid('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('ledger_wallet_booked_idx').on(t.walletId, t.bookedOn),
    index('ledger_kind_idx').on(t.kind),
    index('ledger_service_idx').on(t.serviceId),
    index('ledger_delivered_by_idx').on(t.deliveredByUserId),
    index('ledger_booked_on_idx').on(t.bookedOn),
    // Dezelfde ClickUp-taak mag nooit twee keer worden afgeboekt.
    uniqueIndex('ledger_source_ref_idx').on(t.source, t.sourceRef),
    // Een boeking van 0 zegt niets en vervuilt het overzicht.
    check('amount_not_zero', sql`${t.amountCents} <> 0`),
    // Tekens moeten bij het soort boeking passen. Alleen een correctie
    // mag beide kanten op.
    check(
      'sign_matches_kind',
      sql`(${t.kind} = 'topup' AND ${t.amountCents} > 0)
       OR (${t.kind} = 'spend' AND ${t.amountCents} < 0)
       OR (${t.kind} = 'correction')`,
    ),
    // Alleen een correctie mag naar een andere boeking verwijzen.
    check(
      'only_corrections_reverse',
      sql`(${t.reversesEntryId} IS NULL) OR (${t.kind} = 'correction')`,
    ),
    // Een aantal van nul of negatief levert een bedrag op dat niet bij de
    // boeking past.
    check(
      'quantity_positive',
      sql`${t.quantityHundredths} IS NULL OR ${t.quantityHundredths} > 0`,
    ),
    // Staat er een dienst op de boeking, dan horen aantal en tarief er ook
    // bij: anders is het bedrag niet na te rekenen.
    check(
      'service_needs_quantity_and_price',
      sql`(${t.serviceId} IS NULL)
       OR (${t.quantityHundredths} IS NOT NULL AND ${t.unitPriceCents} IS NOT NULL)`,
    ),
  ],
)

/* ---------------------------- Sync-geschiedenis ------------------------- */

export const syncRuns = pgTable(
  'sync_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    source: text('source').notNull().default('clickup'),
    status: syncStatusEnum('status').notNull().default('running'),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    organizationsSeen: integer('organizations_seen').notNull().default(0),
    walletsSeen: integer('wallets_seen').notNull().default(0),
    entriesCreated: integer('entries_created').notNull().default(0),
    entriesSkipped: integer('entries_skipped').notNull().default(0),
    /** Vrije tekst met wat er misging of wat er is overgeslagen. */
    notes: text('notes'),
  },
  (t) => [index('sync_runs_started_idx').on(t.startedAt)],
)

/* ------------------------------- Relaties ------------------------------- */

export const organizationsRelations = relations(organizations, ({ many }) => ({
  users: many(users),
  wallets: many(wallets),
  invoices: many(invoices),
  subscriptions: many(subscriptions),
  contacts: many(contacts),
  partners: many(organizationPartners),
  accounts: many(accounts),
  quotes: many(quotes),
}))

export const quotesRelations = relations(quotes, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [quotes.organizationId],
    references: [organizations.id],
  }),
  contact: one(contacts, { fields: [quotes.contactId], references: [contacts.id] }),
  lines: many(quoteLines),
}))

export const quoteLinesRelations = relations(quoteLines, ({ one }) => ({
  quote: one(quotes, { fields: [quoteLines.quoteId], references: [quotes.id] }),
  service: one(services, { fields: [quoteLines.serviceId], references: [services.id] }),
  partner: one(partners, { fields: [quoteLines.partnerId], references: [partners.id] }),
}))

export const accountsRelations = relations(accounts, ({ one }) => ({
  organization: one(organizations, {
    fields: [accounts.organizationId],
    references: [organizations.id],
  }),
}))

export const contactsRelations = relations(contacts, ({ one }) => ({
  organization: one(organizations, {
    fields: [contacts.organizationId],
    references: [organizations.id],
  }),
  user: one(users, { fields: [contacts.userId], references: [users.id] }),
}))

export const partnersRelations = relations(partners, ({ many }) => ({
  organizations: many(organizationPartners),
}))

export const organizationPartnersRelations = relations(organizationPartners, ({ one }) => ({
  organization: one(organizations, {
    fields: [organizationPartners.organizationId],
    references: [organizations.id],
  }),
  partner: one(partners, {
    fields: [organizationPartners.partnerId],
    references: [partners.id],
  }),
}))

export const subscriptionsRelations = relations(subscriptions, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [subscriptions.organizationId],
    references: [organizations.id],
  }),
  wallet: one(wallets, {
    fields: [subscriptions.walletId],
    references: [wallets.id],
  }),
  service: one(services, {
    fields: [subscriptions.serviceId],
    references: [services.id],
  }),
  invoices: many(invoices),
}))

export const usersRelations = relations(users, ({ one }) => ({
  organization: one(organizations, {
    fields: [users.organizationId],
    references: [organizations.id],
  }),
}))

export const walletsRelations = relations(wallets, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [wallets.organizationId],
    references: [organizations.id],
  }),
  entries: many(ledgerEntries),
}))

export const ledgerEntriesRelations = relations(ledgerEntries, ({ one }) => ({
  wallet: one(wallets, { fields: [ledgerEntries.walletId], references: [wallets.id] }),
  invoice: one(invoices, { fields: [ledgerEntries.invoiceId], references: [invoices.id] }),
  service: one(services, {
    fields: [ledgerEntries.serviceId],
    references: [services.id],
  }),
  createdBy: one(users, {
    fields: [ledgerEntries.createdByUserId],
    references: [users.id],
  }),
  deliveredBy: one(users, {
    fields: [ledgerEntries.deliveredByUserId],
    references: [users.id],
  }),
}))

export const servicesRelations = relations(services, ({ many }) => ({
  entries: many(ledgerEntries),
}))

export const invoicesRelations = relations(invoices, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [invoices.organizationId],
    references: [organizations.id],
  }),
  subscription: one(subscriptions, {
    fields: [invoices.subscriptionId],
    references: [subscriptions.id],
  }),
  entries: many(ledgerEntries),
}))

/**
 * De kinderen van een contactpersoon.
 *
 * Een eigen tabel omdat er meerdere zijn en je ze los wilt kunnen bijwerken.
 *
 * Hou dit klein. Dit zijn gegevens van kinderen van iemand anders, en die
 * bewaar je niet omdat het kan maar omdat je er iets mee doet: een naam
 * noemen, een kaartje sturen. Een naam, een verjaardag en een zin is genoeg;
 * meer heb je niet nodig en wil je niet verantwoorden.
 */
export const contactChildren = pgTable(
  'contact_children',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    contactId: uuid('contact_id')
      .notNull()
      .references(() => contacts.id, { onDelete: 'cascade' }),

    name: text('name').notNull(),
    birthDay: integer('birth_day'),
    birthMonth: integer('birth_month'),
    birthYear: integer('birth_year'),
    /** Eén zin: voetbalt, zit in de examenklas, heet naar zijn opa. */
    notes: text('notes'),

    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('contact_children_contact_idx').on(t.contactId),
    check('child_name_not_empty', sql`length(trim(${t.name})) > 0`),
    check('child_birthday_complete', sql`(${t.birthDay} IS NULL) = (${t.birthMonth} IS NULL)`),
    check(
      'child_birth_day_valid',
      sql`${t.birthDay} IS NULL OR (${t.birthDay} >= 1 AND ${t.birthDay} <= 31)`,
    ),
    check(
      'child_birth_month_valid',
      sql`${t.birthMonth} IS NULL OR (${t.birthMonth} >= 1 AND ${t.birthMonth} <= 12)`,
    ),
  ],
)

/* -------------------------------------------------------------------------
   Rondom de klant: vestigingen, concurrenten en doelen.

   Alle drie eigen tabellen omdat er meerdere van kunnen zijn. Een lijstje in
   een tekstveld leest prima tot je erop wilt filteren of er een datum aan
   wilt hangen, en dan moet je alsnog opnieuw beginnen.
   ------------------------------------------------------------------------- */

/** Vestigingen. De hoofdvestiging staat als adres op de klant zelf. */
export const organizationLocations = pgTable(
  'organization_locations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),

    name: text('name').notNull(),
    addressLine: text('address_line'),
    postalCode: text('postal_code'),
    city: text('city'),
    phone: text('phone'),
    notes: text('notes'),

    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('organization_locations_org_idx').on(t.organizationId),
    check('location_name_not_empty', sql`length(trim(${t.name})) > 0`),
  ],
)

/**
 * Concurrenten van een klant.
 *
 * Per klant vastgelegd en niet als eigen bedrijvenlijst. Dezelfde partij kan
 * bij de ene klant een concurrent zijn en bij de andere niet, en wat je erover
 * noteert gaat over díe verhouding. Eén gedeelde concurrentenlijst zou die
 * context weggooien.
 */
export const competitors = pgTable(
  'competitors',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),

    name: text('name').notNull(),
    website: text('website'),
    /** Waarom zij: wat doen ze beter, waar zitten ze in de weg. */
    notes: text('notes'),

    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
  },
  (t) => [
    index('competitors_org_idx').on(t.organizationId),
    index('competitors_name_idx').on(t.name),
    check('competitor_name_not_empty', sql`length(trim(${t.name})) > 0`),
  ],
)

/**
 * De doelen van een klant.
 *
 * Met een streefdatum en een vinkje, want een doel zonder datum is een wens.
 * Wat er gebeurd is om het te halen staat op de tijdlijn.
 */
export const organizationGoals = pgTable(
  'organization_goals',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),

    title: text('title').notNull(),
    notes: text('notes'),
    targetOn: timestamp('target_on', { withTimezone: true }),
    achievedOn: timestamp('achieved_on', { withTimezone: true }),

    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
  },
  (t) => [
    index('organization_goals_org_idx').on(t.organizationId),
    check('goal_title_not_empty', sql`length(trim(${t.title})) > 0`),
  ],
)

/**
 * Mislukte inlogpogingen, om brute kracht af te remmen.
 *
 * Een wachtwoordveld op een openbare URL is een uitnodiging om te raden. Met
 * een inloglink was dat geen probleem — daar valt niets te raden — maar met
 * een wachtwoord wel. Na te veel misser op hetzelfde adres gaat de deur een
 * kwartier op slot.
 *
 * Alleen mislukte pogingen worden bewaard. Een geslaagde inlog laat geen
 * spoor achter dat je later nog nodig hebt.
 */
export const loginAttempts = pgTable(
  'login_attempts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    email: text('email').notNull(),
    attemptedAt: timestamp('attempted_at', { withTimezone: true }).notNull().defaultNow(),
    ip: text('ip'),
  },
  (t) => [index('login_attempts_email_idx').on(t.email, t.attemptedAt)],
)

/* -------------------------------------------------------------------------
   Afbeeldingen: logo's en profielfoto's.

   Ze staan in de database en niet in een aparte opslagdienst. Dat is een
   bewuste afweging: het gaat om honderd logo's en tien pasfoto's van hooguit
   een paar honderd kilobyte, en dat weegt niet op tegen een extra dienst met
   eigen sleutels, een eigen bucket en een eigen manier om stuk te gaan.
   Groeit dit uit tot documenten of veel grotere bestanden, dan is het tijd om
   het te verhuizen — en dan hoeft alleen dit bestand mee.

   Een eigen tabel, zodat de bytes niet in elke query over klanten of
   contactpersonen meekomen en het weggooien van een foto één regel is.

   SVG wordt bewust geweigerd. Een SVG kan script bevatten, en een plaatje dat
   iemand kan uploaden en dat daarna in de browser van een collega draait, is
   een gat dat je niet wilt.
   ------------------------------------------------------------------------- */

export const images = pgTable(
  'images',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** image/png, image/jpeg of image/webp. */
    contentType: text('content_type').notNull(),
    bytes: integer('bytes').notNull(),
    data: text('data').notNull(),
    /** Oorspronkelijke bestandsnaam, puur om te tonen. */
    filename: text('filename'),
    uploadedByUserId: uuid('uploaded_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // Een megabyte is ruim voor een logo en krap genoeg om te voorkomen dat
    // iemand een foto van zijn telefoon rechtstreeks in de database zet.
    check('image_size_reasonable', sql`${t.bytes} > 0 AND ${t.bytes} <= 1048576`),
    check(
      'image_type_allowed',
      sql`${t.contentType} IN ('image/png', 'image/jpeg', 'image/webp')`,
    ),
  ],
)

/* -------------------------------------------------------------------------
   Personeelsdossier

   Wat hier NIET in staat, en waarom:

   - Geen BSN en geen kopie identiteitsbewijs. Die heeft de salarisadministratie
     nodig en die staan daar al. Ze hier ook bewaren verdubbelt het risico
     zonder dat er iets bij komt.
   - Geen IBAN, om dezelfde reden: er wordt vanuit dit systeem niet uitbetaald.
   - Geen medische gegevens. Een werkgever mag vastleggen dat iemand ziek is,
     niet wat hij heeft. Daarom is er hier geen veld waar dat in zou passen.

   Wat er wel in staat is wat we met iemand hebben afgesproken en hoe dat in
   de loop van de tijd veranderd is.
   ------------------------------------------------------------------------- */

/**
 * De contracten van een collega, op volgorde.
 *
 * Eén regel per contract, ook bij een verlenging. Dat is niet alleen
 * geschiedenis: de ketenregeling telt het aantal tijdelijke contracten en de
 * tijd ertussen, en dat kun je niet berekenen uit één rij die je steeds
 * overschrijft.
 */
export const employmentContracts = pgTable(
  'employment_contracts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),

    type: contractTypeEnum('type').notNull(),
    startedOn: timestamp('started_on', { withTimezone: true }).notNull(),
    /** Leeg bij een contract voor onbepaalde tijd. */
    endsOn: timestamp('ends_on', { withTimezone: true }),

    /** Contracturen per week in kwartieren: 3200 is 32 uur. */
    hoursPerWeekQuarters: integer('hours_week_quarters'),
    jobTitle: text('job_title'),
    signedOn: timestamp('signed_on', { withTimezone: true }),
    notes: text('notes'),

    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
  },
  (t) => [
    index('employment_contracts_user_idx').on(t.userId, t.startedOn),
    check(
      'contract_ends_after_start',
      sql`${t.endsOn} IS NULL OR ${t.endsOn} >= ${t.startedOn}`,
    ),
    // Een contract voor onbepaalde tijd met een einddatum is geen contract
    // voor onbepaalde tijd. Dit is precies het soort fout dat je pas merkt
    // als de ketenregeling verkeerd rekent.
    check(
      'contract_permanent_has_no_end',
      sql`${t.type} <> 'onbepaalde_tijd' OR ${t.endsOn} IS NULL`,
    ),
    check(
      'contract_hours_valid',
      sql`${t.hoursPerWeekQuarters} IS NULL OR (${t.hoursPerWeekQuarters} > 0 AND ${t.hoursPerWeekQuarters} <= 8000)`,
    ),
  ],
)

/**
 * Het salaris van een collega, per ingangsdatum.
 *
 * Net als het grootboek: je overschrijft niets, je zet er een regel bij. Het
 * huidige salaris is de regel met de laatste ingangsdatum die al verstreken
 * is. Zo kun je een verhoging vooruit invoeren en blijft zichtbaar wat er
 * wanneer is afgesproken.
 *
 * Alleen zichtbaar voor beheerders.
 */
export const salaryRecords = pgTable(
  'salary_records',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),

    /** Bruto per maand in centen, bij het aantal uren hieronder. */
    grossMonthlyCents: integer('gross_monthly_cents').notNull(),
    /**
     * De contracturen waarbij dit bedrag is afgesproken, in kwartieren.
     *
     * Staat er bewust bij in plaats van dat het uit het contract wordt
     * gehaald: gaat iemand later minder werken, dan zou hetzelfde bedrag
     * ineens iets anders betekenen.
     */
    basedOnHoursQuarters: integer('based_on_hours_quarters'),
    soort: beloningEnum('soort').notNull().default('loondienst'),
    /** Vakantiegeld in procenten; wettelijk minimaal 8. Nul bij een fee. */
    holidayAllowancePercent: integer('holiday_allowance_percent').notNull().default(8),
    /**
     * OP-toeslag per maand in centen: compensatie omdat er geen
     * pensioenregeling is. Wordt maandelijks uitbetaald bovenop het bruto,
     * zonder vakantiegeld erover.
     *
     * Een eigen veld en niet opgeteld bij het bruto: dan zou het vakantiegeld
     * er ten onrechte overheen worden gerekend, en zou het bedrag niet meer
     * overeenkomen met de schaal waar het uit komt.
     */
    opAllowanceCents: integer('op_allowance_cents').notNull().default(0),
    /**
     * Werkgeverslasten in procenten bovenop het brutoloon inclusief
     * vakantiegeld: sociale premies, pensioen, verzekeringen.
     *
     * Dit veld bestaat omdat brutoloon niet is wat iemand kost. Reken je met
     * bruto, dan zie je ongeveer driekwart van je grootste kostenpost. Bij een
     * management fee staat hier nul: die lasten zitten er niet op.
     */
    employerCostPercent: integer('employer_cost_percent').notNull().default(28),

    effectiveFrom: timestamp('effective_from', { withTimezone: true }).notNull(),
    /** Waarom: indiensttreding, periodiek, promotie, urenwijziging. */
    reason: text('reason'),

    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
  },
  (t) => [
    // Twee salarissen op dezelfde ingangsdatum: dan is niet te zeggen welke
    // geldt. De database laat dat niet toe in plaats van dat een query
    // willekeurig kiest.
    uniqueIndex('salary_records_user_date_idx').on(t.userId, t.effectiveFrom),
    check('salary_positive', sql`${t.grossMonthlyCents} > 0`),
    check('salary_op_allowance_valid', sql`${t.opAllowanceCents} >= 0`),
    check(
      'salary_holiday_allowance_valid',
      sql`${t.holidayAllowancePercent} >= 0 AND ${t.holidayAllowancePercent} <= 100`,
    ),
    check(
      'salary_hours_valid',
      sql`${t.basedOnHoursQuarters} IS NULL OR (${t.basedOnHoursQuarters} > 0 AND ${t.basedOnHoursQuarters} <= 8000)`,
    ),
    check(
      'salary_employer_cost_valid',
      sql`${t.employerCostPercent} >= 0 AND ${t.employerCostPercent} <= 200`,
    ),
    // Op een management fee zitten geen werkgeverslasten en geen
    // vakantiegeld. Zou dat wel mogen, dan telt hetzelfde bedrag bij de ene
    // eigenaar anders mee dan bij de andere.
    check(
      'fee_has_no_employer_cost',
      sql`${t.soort} <> 'management_fee' OR (${t.employerCostPercent} = 0 AND ${t.holidayAllowancePercent} = 0)`,
    ),
  ],
)

/** Wat er met iemand is besproken of afgesproken. Alleen voor beheerders. */
export const dossierEntries = pgTable(
  'dossier_entries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),

    kind: dossierKindEnum('kind').notNull(),
    subject: text('subject').notNull(),
    body: text('body'),
    happenedOn: timestamp('happened_on', { withTimezone: true }).notNull(),

    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
  },
  (t) => [
    index('dossier_entries_user_idx').on(t.userId, t.happenedOn),
    check('dossier_subject_not_empty', sql`length(trim(${t.subject})) > 0`),
  ],
)

/** Wat een collega van ons in beheer heeft: laptop, telefoon, auto, sleutel. */
export const companyAssets = pgTable(
  'company_assets',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),

    kind: assetKindEnum('kind').notNull(),
    label: text('label').notNull(),
    serial: text('serial'),
    handedOutOn: timestamp('handed_out_on', { withTimezone: true }).notNull(),
    /** Leeg zolang iemand het nog heeft. */
    returnedOn: timestamp('returned_on', { withTimezone: true }),
    notes: text('notes'),

    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('company_assets_user_idx').on(t.userId),
    check('asset_label_not_empty', sql`length(trim(${t.label})) > 0`),
    check(
      'asset_returned_after_handout',
      sql`${t.returnedOn} IS NULL OR ${t.returnedOn} >= ${t.handedOutOn}`,
    ),
  ],
)

/* -------------------------------------------------------------------------
   De salespijplijn.

   Twee keuzes waar de rest uit volgt.

   1. Een deal hangt ALTIJD aan een bedrijf. Er is geen aparte leads-tabel
      naast de bedrijven die we al hebben. Een bedrijf heeft immers al een
      status: lead, prospect, klant of oud-klant. Een tweede lijst met
      half-klanten ernaast betekent twee plekken waar dezelfde naam staat, en
      dan is binnen een maand niet meer te zeggen welke van de twee klopt.
      Krijg je een naam op een borrel, dan maak je het bedrijf aan met status
      lead; dat kost een regel en levert meteen een plek op om alles aan te
      hangen.

   2. Elke open deal hoort een volgende actie met een datum te hebben. Dat is
      geen administratieve netheid maar de hele reden dat een pijplijn werkt:
      een deal zonder afgesproken vervolgstap is een deal die niemand meer
      aanraakt. De database dwingt het niet af — dan zou je hem niet even snel
      kunnen invoeren — maar het overzicht zet ze bovenaan, en dat is
      vervelender.
   ------------------------------------------------------------------------- */

/**
 * Een fase in de pijplijn.
 *
 * Een tabel en geen enum, omdat je de naam van een fase wilt kunnen wijzigen
 * zonder database-migratie. "Gekwalificeerd" heet over een jaar misschien
 * "Intake gehad", en dat mag geen deploy kosten.
 *
 * De kans hangt aan de fase en niet aan de deal. Dat is het hele punt van
 * fases: ze zeggen iets over hoe waarschijnlijk het is. Kun je per deal een
 * eigen percentage invullen, dan gaat iedereen zijn eigen inschatting maken
 * en is het gewogen totaal niet meer te vergelijken tussen collega's.
 */
export const pipelineStages = pgTable(
  'pipeline_stages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    /** Volgorde op het bord, van links naar rechts. */
    sortOrder: integer('sort_order').notNull().default(0),
    /** Hoe groot de kans is dat een deal in deze fase doorgaat. */
    probabilityPercent: integer('probability_percent').notNull().default(50),
    /** Korte uitleg: wat moet er gebeurd zijn om hier te staan. */
    description: text('description'),
    /** Een gearchiveerde fase blijft bestaan voor oude deals. */
    active: boolean('active').notNull().default(true),

    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('pipeline_stages_order_idx').on(t.sortOrder),
    uniqueIndex('pipeline_stages_name_idx').on(t.name),
    check('stage_name_not_empty', sql`length(trim(${t.name})) > 0`),
    check(
      'stage_probability_valid',
      sql`${t.probabilityPercent} >= 0 AND ${t.probabilityPercent} <= 100`,
    ),
  ],
)

/**
 * Een kans bij een bedrijf.
 *
 * Het bedrag betekent iets anders per soort: bij een retainer is het het
 * maandbedrag, bij een project het totaal. Ze worden daarom nooit bij elkaar
 * opgeteld — zie de toelichting bij dealKindEnum.
 */
export const deals = pgTable(
  'deals',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    /** Met wie je praat. Leeg mag: soms weet je het bedrijf eerder. */
    contactId: uuid('contact_id').references(() => contacts.id, { onDelete: 'set null' }),
    stageId: uuid('stage_id')
      .notNull()
      .references(() => pipelineStages.id, { onDelete: 'restrict' }),

    title: text('title').notNull(),
    kind: dealKindEnum('kind').notNull().default('retainer'),
    /**
     * Bij een retainer het maandbedrag, bij een project het totaal. Leeg mag:
     * in het begin weet je het bedrag vaak nog niet, en een verzonnen bedrag
     * is erger dan geen bedrag.
     */
    valueCents: integer('value_cents'),

    /** Wanneer je verwacht dat het rond is. */
    expectedCloseOn: timestamp('expected_close_on', { withTimezone: true }),
    /** Wie hem trekt. */
    ownerUserId: uuid('owner_user_id').references(() => users.id, { onDelete: 'set null' }),
    /** Waar hij vandaan komt; hiermee kun je zeggen wat het meeste oplevert. */
    source: leadSourceEnum('source'),

    /* --- De volgende stap ---
       Dit is het mechanisme waar de pijplijn op draait. Wat spreek je af, en
       wanneer. Staat het er niet, of is de datum voorbij, dan komt de deal
       bovenaan in het overzicht te staan. */
    nextAction: text('next_action'),
    nextActionOn: timestamp('next_action_on', { withTimezone: true }),

    status: dealStatusEnum('status').notNull().default('open'),
    /**
     * Waarom verloren. Verplicht bij status lost.
     *
     * Een verloren deal zonder reden leert je niets, en aan het eind van het
     * jaar is de vraag "waarom lopen we die af" dan niet te beantwoorden.
     */
    lostReason: text('lost_reason'),
    /** Wanneer hij dicht ging. Leeg zolang hij open staat. */
    closedAt: timestamp('closed_at', { withTimezone: true }),

    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('deals_org_idx').on(t.organizationId),
    index('deals_stage_idx').on(t.stageId),
    index('deals_owner_idx').on(t.ownerUserId),
    index('deals_status_idx').on(t.status),
    // Om "wat moet ik deze week doen" te kunnen vragen.
    index('deals_next_action_idx').on(t.nextActionOn),

    check('deal_title_not_empty', sql`length(trim(${t.title})) > 0`),
    check('deal_value_not_negative', sql`${t.valueCents} IS NULL OR ${t.valueCents} >= 0`),

    // Open betekent open: geen sluitdatum. Dicht betekent dicht: wel een.
    // Zonder deze regel raakt het onderscheid zoek en kloppen de cijfers
    // over doorlooptijd en scoringskans niet meer.
    check(
      'deal_closed_matches_status',
      sql`(${t.status} = 'open') = (${t.closedAt} IS NULL)`,
    ),
    // Een verloren deal zonder reden leert je niets.
    check(
      'deal_lost_has_reason',
      sql`${t.status} <> 'lost' OR length(trim(COALESCE(${t.lostReason}, ''))) > 0`,
    ),
    // En een reden bij een deal die niet verloren is, klopt niet.
    check(
      'deal_reason_only_when_lost',
      sql`${t.status} = 'lost' OR ${t.lostReason} IS NULL`,
    ),
    // Een vervolgstap zonder datum verdwijnt uit beeld; een datum zonder
    // afspraak zegt niet wat je moet doen. Ze horen bij elkaar.
    check(
      'deal_next_action_complete',
      sql`(length(trim(COALESCE(${t.nextAction}, ''))) > 0) = (${t.nextActionOn} IS NOT NULL)`,
    ),
  ],
)

/* ------------------------------- Salarishuis -----------------------------
   Het salarishuis: schalen, tredes en wat daaruit volgt.

   Waarom dit een tabel is en geen constante in de code: het huis wordt
   geindexeerd. Doe je dat door de getallen te overschrijven, dan verandert
   met terugwerkende kracht wat er vorig jaar is afgesproken en klopt geen
   enkel contract uit het verleden meer. Elke indexering is daarom een NIEUW
   huis met een eigen ingangsdatum, en het oude blijft staan.

   Een contract bewaart bovendien het BEDRAG en niet alleen de verwijzing
   naar schaal en trede. Dezelfde reden: het bedrag van toen is een feit,
   de verwijzing is een berekening die morgen anders uitpakt.
   ------------------------------------------------------------------------- */

/**
 * Een versie van het salarishuis, geldig vanaf een datum.
 *
 * Alle bedragen zijn fulltime en in centen. Wat iemand in deeltijd krijgt is
 * een berekening, geen opgeslagen getal.
 */
export const salaryHouses = pgTable(
  'salary_houses',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** Vanaf wanneer dit huis geldt. Het laatste huis op of voor een datum wint. */
    effectiveFrom: timestamp('effective_from', { withTimezone: true }).notNull(),

    /** De grondslag: schaal 1 trede 1, fulltime, in centen. */
    baseCents: integer('base_cents').notNull(),
    /**
     * Verhoging per trede in basispunten. 150 is 1,50%.
     *
     * Basispunten en geen kommagetal, want de tredes stapelen: trede 20 is
     * de grondslag maal 1,015 tot de macht 19. Een afrondingsfoutje in het
     * percentage groeit daarin mee.
     */
    stepIncreaseBp: integer('step_increase_bp').notNull(),
    /** OP-toeslag in basispunten, bij geen pensioenregeling. 1000 is 10%. */
    pensionAllowanceBp: integer('pension_allowance_bp').notNull().default(1000),
    /** Vakantietoeslag in basispunten. 800 is 8%, het wettelijk minimum. */
    holidayAllowanceBp: integer('holiday_allowance_bp').notNull().default(800),

    /** Wat hier fulltime is, in kwartieren. 4000 is 40 uur per week. */
    fulltimeHoursWeekQuarters: integer('fulltime_hours_week_quarters').notNull().default(4000),
    /** Vakantie-uren per kalenderjaar bij fulltime. 200 uur is 25 dagen. */
    holidayHoursFulltime: integer('holiday_hours_fulltime').notNull().default(200),

    /**
     * Het wettelijk minimumuurloon in centen op dit moment.
     *
     * Staat hier om een contract tegen te kunnen toetsen. De onderste trede
     * zit daar dicht bij: de bodem gaat elk halfjaar omhoog en het huis niet
     * automatisch mee. Zonder deze toets merk je dat pas als het te laat is.
     */
    minimumHourlyCents: integer('minimum_hourly_cents'),

    note: text('note'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
  },
  (t) => [
    // Twee huizen op dezelfde dag: dan is niet te zeggen welke geldt.
    uniqueIndex('salary_houses_date_idx').on(t.effectiveFrom),
    check('salary_house_base_positive', sql`${t.baseCents} > 0`),
    check(
      'salary_house_step_valid',
      sql`${t.stepIncreaseBp} >= 0 AND ${t.stepIncreaseBp} <= 10000`,
    ),
    check(
      'salary_house_pension_valid',
      sql`${t.pensionAllowanceBp} >= 0 AND ${t.pensionAllowanceBp} <= 10000`,
    ),
    check(
      'salary_house_holiday_valid',
      sql`${t.holidayAllowanceBp} >= 0 AND ${t.holidayAllowanceBp} <= 10000`,
    ),
    check(
      'salary_house_fulltime_valid',
      sql`${t.fulltimeHoursWeekQuarters} > 0 AND ${t.fulltimeHoursWeekQuarters} <= 8000`,
    ),
    check(
      'salary_house_holiday_hours_valid',
      sql`${t.holidayHoursFulltime} >= 0 AND ${t.holidayHoursFulltime} <= 2000`,
    ),
    check(
      'salary_house_minimum_valid',
      sql`${t.minimumHourlyCents} IS NULL OR ${t.minimumHourlyCents} > 0`,
    ),
  ],
)

/**
 * Een schaal binnen een huis: Junior, Medior, Senior.
 *
 * LET OP, en dit is de val waar dit hele bestand om draait: de opslag is
 * TEN OPZICHTE VAN DE VORIGE SCHAAL, niet ten opzichte van de grondslag.
 * Senior staat op 125%, maar dat is 125% van Medior en niet van de
 * grondslag. Lees je het als het laatste, dan zit elk seniorcontract er
 * bijna vijfhonderd euro per maand naast en ziet niemand dat aan de
 * formule. De volgorde bepaalt dus de uitkomst; vandaar dat sortOrder
 * verplicht en uniek is.
 */
export const salaryScales = pgTable(
  'salary_scales',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    houseId: uuid('house_id')
      .notNull()
      .references(() => salaryHouses.id, { onDelete: 'cascade' }),

    /** Functiegroep: Junior, Medior, Senior. */
    name: text('name').notNull(),
    /** 1 is de onderste schaal. Bepaalt op welke schaal de opslag stapelt. */
    sortOrder: integer('sort_order').notNull(),
    /**
     * Opslag ten opzichte van de VORIGE schaal, in basispunten.
     * 10000 is gelijk aan de vorige, 11500 is 15% erbovenop.
     */
    multiplierBp: integer('multiplier_bp').notNull(),
    /** Hoeveel tredes deze schaal heeft. */
    steps: integer('steps').notNull(),
  },
  (t) => [
    uniqueIndex('salary_scales_order_idx').on(t.houseId, t.sortOrder),
    uniqueIndex('salary_scales_name_idx').on(t.houseId, t.name),
    check('salary_scale_name_not_empty', sql`length(trim(${t.name})) > 0`),
    check('salary_scale_order_positive', sql`${t.sortOrder} > 0`),
    check(
      'salary_scale_multiplier_valid',
      sql`${t.multiplierBp} > 0 AND ${t.multiplierBp} <= 100000`,
    ),
    check('salary_scale_steps_valid', sql`${t.steps} > 0 AND ${t.steps} <= 100`),
  ],
)

/* -------------------------------- Werving --------------------------------
   Vacatures en kandidaten.

   Het mechanisme is hetzelfde als bij de salespijplijn: niet het bord met
   fases maar de VOLGENDE ACTIE. Met een verschil dat zwaarder weegt. Een
   deal die blijft liggen kost geld; een kandidaat die blijft liggen zit
   drie weken op een antwoord te wachten en vertelt dat door. Voor een
   bureau dat zijn eigen marketing als visitekaartje ziet is stilte het
   duurste wat er is.

   Daarom staat er bij een kandidaat naast de volgende actie ook wanneer hij
   gesolliciteerd heeft. Daarmee is te zien hoe lang iemand al wacht, en dat
   is het enige getal dat er in de eerste week toe doet.
   ------------------------------------------------------------------------- */

export const vacancies = pgTable(
  'vacancies',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    title: text('title').notNull(),
    kind: vacancyKindEnum('kind').notNull().default('dienstverband'),
    status: vacancyStatusEnum('status').notNull().default('concept'),

    /** Hoeveel mensen we hiervoor zoeken. Twee marketing managers is een vacature. */
    positions: integer('positions').notNull().default(1),
    /** Wie hem trekt. Zonder eigenaar blijft een vacature liggen. */
    ownerUserId: uuid('owner_user_id').references(() => users.id, { onDelete: 'set null' }),

    /* --- Wat we bieden ---
       Schaal en tredes uit het salarishuis, als tekst en getal en niet als
       verwijzing. Het huis wordt geindexeerd en krijgt dan een nieuwe versie;
       wat er in de vacature stond blijft dan staan zoals het er stond. */
    salaryScaleName: text('salary_scale_name'),
    salaryStepMin: integer('salary_step_min'),
    salaryStepMax: integer('salary_step_max'),
    /** Uren per week in kwartieren. 3200 is 32 uur. */
    hoursPerWeekQuarters: integer('hours_week_quarters'),

    /** Waarom deze vacature er is: een capaciteitsgat of groei. */
    reason: text('reason'),
    description: text('description'),

    openedOn: timestamp('opened_on', { withTimezone: true }),
    /** Wanneer hij dicht ging, ongeacht of dat vervuld of ingetrokken was. */
    closedOn: timestamp('closed_on', { withTimezone: true }),

    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('vacancies_status_idx').on(t.status),
    index('vacancies_owner_idx').on(t.ownerUserId),
    check('vacancy_title_not_empty', sql`length(trim(${t.title})) > 0`),
    check('vacancy_positions_valid', sql`${t.positions} > 0 AND ${t.positions} <= 100`),
    check(
      'vacancy_hours_valid',
      sql`${t.hoursPerWeekQuarters} IS NULL OR (${t.hoursPerWeekQuarters} > 0 AND ${t.hoursPerWeekQuarters} <= 8000)`,
    ),
    // Een tredebereik dat achterstevoren staat betekent iets anders dan
    // bedoeld en valt op het scherm niet op.
    check(
      'vacancy_steps_ordered',
      sql`${t.salaryStepMin} IS NULL OR ${t.salaryStepMax} IS NULL OR ${t.salaryStepMax} >= ${t.salaryStepMin}`,
    ),
    check(
      'vacancy_steps_positive',
      sql`(${t.salaryStepMin} IS NULL OR ${t.salaryStepMin} > 0) AND (${t.salaryStepMax} IS NULL OR ${t.salaryStepMax} > 0)`,
    ),
    check(
      'vacancy_closed_after_opened',
      sql`${t.closedOn} IS NULL OR ${t.openedOn} IS NULL OR ${t.closedOn} >= ${t.openedOn}`,
    ),
  ],
)

/**
 * Een kandidaat.
 *
 * De bewaartermijn is geen administratief veldje maar het hart van dit
 * onderdeel. Sollicitatiegegevens mogen vier weken na afloop van de
 * procedure bewaard worden, of een jaar als de kandidaat daar expliciet
 * toestemming voor geeft. Die termijn staat daarom als datum in de tabel en
 * niet als regel in iemands hoofd, en er is een taak die er ook echt naar
 * kijkt.
 *
 * Gespreksnotities zijn een vrij tekstveld, en dat is een bewuste afweging.
 * Je hebt ze nodig, en laat je het veld weg dan komen ze in een Word-bestand
 * te staan waar helemaal geen termijn op zit. De bescherming zit hier dus in
 * de korte bewaartermijn die echt draait, niet in een ontbrekend veld.
 */
export const candidates = pgTable(
  'candidates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** Leeg bij een open sollicitatie: die hoort nergens specifiek bij. */
    vacancyId: uuid('vacancy_id').references(() => vacancies.id, { onDelete: 'set null' }),

    /** Samengesteld uit de delen hieronder, net als bij contactpersonen. */
    name: text('name').notNull(),
    firstName: text('first_name'),
    infix: text('infix'),
    lastName: text('last_name'),
    /** Alle voornamen zoals in het paspoort, voor het contract. De roepnaam staat in firstName. */
    officialFirstNames: text('official_first_names'),
    email: text('email'),
    phone: text('phone'),
    linkedinUrl: text('linkedin_url'),
    /**
     * Waar het cv vandaan kwam bij een sollicitatie via de website.
     *
     * Elementor zet het bestand op de WordPress-server en stuurt ons een
     * link. Wij halen het bestand op en slaan het hier op, maar de link
     * blijft staan: daarmee is te zien welk bestand op jamesrobinson.nl nog
     * opgeruimd moet worden, en als het ophalen mislukte kun je er alsnog
     * bij. Hij verdwijnt mee als de kandidaat wordt gewist.
     */
    cvSourceUrl: text('cv_source_url'),

    source: candidateSourceEnum('source').notNull().default('website'),
    /** Wie hem heeft aangebracht. Doorverwijzing uit het team is goud waard. */
    referredByUserId: uuid('referred_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    /** School en opleiding, bij een stage. */
    school: text('school'),
    study: text('study'),

    status: candidateStatusEnum('status').notNull().default('nieuw'),
    /** Wanneer hij solliciteerde. Hiermee zie je hoe lang iemand wacht. */
    appliedOn: timestamp('applied_on', { withTimezone: true }).notNull().defaultNow(),
    /** Wanneer wij voor het eerst geantwoord hebben. Leeg is stilte. */
    respondedOn: timestamp('responded_on', { withTimezone: true }),

    /** De volgende stap, en wanneer. Samen of geen van beide. */
    nextAction: text('next_action'),
    nextActionOn: timestamp('next_action_on', { withTimezone: true }),

    notes: text('notes'),

    /* --- Afloop --- */
    /** Wanneer de procedure eindigde. Vanaf hier loopt de bewaartermijn. */
    closedOn: timestamp('closed_on', { withTimezone: true }),
    /** Waarom afgewezen of waarom afgehaakt. Hier leer je van. */
    closedReason: text('closed_reason'),
    /** Bij aangenomen: de medewerker die hij geworden is. */
    hiredUserId: uuid('hired_user_id').references(() => users.id, { onDelete: 'set null' }),

    /* --- Bewaartermijn --- */
    /**
     * Tot wanneer we deze gegevens mogen bewaren. Leeg zolang de procedure
     * loopt; dan is er een lopend belang en telt de termijn niet.
     */
    retentionUntil: timestamp('retention_until', { withTimezone: true }),
    /** Wanneer de kandidaat toestemming gaf om hem langer te bewaren. */
    retentionConsentOn: timestamp('retention_consent_on', { withTimezone: true }),

    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('candidates_vacancy_idx').on(t.vacancyId, t.status),
    index('candidates_status_idx').on(t.status),
    // Waarop de opruimtaak zoekt. Zonder index loopt die elke nacht over alles.
    index('candidates_retention_idx').on(t.retentionUntil),
    check('candidate_name_not_empty', sql`length(trim(${t.name})) > 0`),
    // Een volgende actie zonder datum is een voornemen, een datum zonder
    // actie is een herinnering aan niets. Allebei of geen van beide.
    check(
      'candidate_next_action_complete',
      sql`(length(trim(COALESCE(${t.nextAction}, ''))) > 0) = (${t.nextActionOn} IS NOT NULL)`,
    ),
    // De drie eindstations hebben een einddatum, de rest niet. Zonder deze
    // regel loopt de bewaartermijn nooit af voor wie vergeten is af te sluiten.
    check(
      'candidate_closed_matches_status',
      sql`(${t.status} IN ('aangenomen', 'afgewezen', 'afgehaakt')) = (${t.closedOn} IS NOT NULL)`,
    ),
    // Bewaartermijn en einddatum horen bij elkaar: zolang de procedure loopt
    // is er een belang, daarna telt de klok.
    check(
      'candidate_retention_matches_closed',
      sql`(${t.closedOn} IS NULL) = (${t.retentionUntil} IS NULL)`,
    ),
    check(
      'candidate_retention_after_closed',
      sql`${t.retentionUntil} IS NULL OR ${t.retentionUntil} >= ${t.closedOn}`,
    ),
    // Alleen wie is aangenomen kan een medewerker zijn geworden.
    check(
      'candidate_hired_only_when_hired',
      sql`${t.hiredUserId} IS NULL OR ${t.status} = 'aangenomen'`,
    ),
    check(
      'candidate_responded_after_applied',
      sql`${t.respondedOn} IS NULL OR ${t.respondedOn} >= ${t.appliedOn}`,
    ),
  ],
)

/**
 * Bestanden bij een kandidaat: het cv, een motivatiebrief.
 *
 * Los van de kandidaat en met ON DELETE CASCADE, en dat is hier geen
 * detail: als de bewaartermijn afloopt en de kandidaat wordt gewist, gaat
 * het cv vanzelf mee. Zou het bestand ergens anders staan, dan is er een
 * tweede opruiming nodig die iemand vergeet.
 *
 * Opgeslagen in de database en niet op een schijf, net als bij de logo's.
 * Een serverless functie heeft geen schijf die blijft bestaan, en een extra
 * dienst voor dertig cv's per jaar is meer onderhoud dan het oplevert.
 */
export const candidateDocuments = pgTable(
  'candidate_documents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    candidateId: uuid('candidate_id')
      .notNull()
      .references(() => candidates.id, { onDelete: 'cascade' }),

    kind: candidateDocumentKindEnum('kind').notNull().default('cv'),
    /** application/pdf, of een Word-bestand. */
    contentType: text('content_type').notNull(),
    bytes: integer('bytes').notNull(),
    /** Het bestand zelf, als base64. Zelfde aanpak als bij afbeeldingen. */
    data: text('data').notNull(),
    /** Oorspronkelijke bestandsnaam, puur om te tonen. */
    filename: text('filename'),

    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('candidate_documents_candidate_idx').on(t.candidateId),
    // Vijf megabyte is ruim voor een cv en krap genoeg om te voorkomen dat
    // iemand zijn portfolio van tweehonderd megabyte in de database zet.
    check('candidate_document_size_reasonable', sql`${t.bytes} > 0 AND ${t.bytes} <= 5242880`),
    /* Geen SVG en geen HTML: daar kan script in zitten dat daarna in de
       browser van een collega draait. Geen zip: dan weet je niet wat erin
       zit. Alleen de formaten waarin een cv daadwerkelijk wordt gestuurd. */
    check(
      'candidate_document_type_allowed',
      sql`${t.contentType} IN (
        'application/pdf',
        'application/msword',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      )`,
    ),
  ],
)

/**
 * Wat er over een kandidaat is vastgelegd: gespreksnotities, en vanzelf elke
 * statuswijziging. Eén tijdlijn in plaats van één tekstveld dat steeds wordt
 * overschreven. Gaat mee als de kandidaat wordt gewist.
 */
export const candidateNoteKindEnum = pgEnum('candidate_note_kind', ['notitie', 'gesprek', 'status'])

export const candidateNotes = pgTable(
  'candidate_notes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    candidateId: uuid('candidate_id')
      .notNull()
      .references(() => candidates.id, { onDelete: 'cascade' }),
    kind: candidateNoteKindEnum('kind').notNull().default('notitie'),
    body: text('body').notNull(),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('candidate_notes_candidate_idx').on(t.candidateId, t.createdAt),
    check('candidate_note_not_empty', sql`length(trim(${t.body})) > 0`),
  ],
)

/* ----------------------------- Persoonsgegevens --------------------------
   Wat er nodig is voor het contract en de salarisadministratie: naam zoals
   in het paspoort, adres, geboortedatum, IBAN, een kopie van het ID en het
   ingevulde loonheffingsformulier.

   Pas vanaf de fase "contract", niet bij een sollicitant: wie niet bij ons
   komt werken, hoeft ons zijn paspoort niet te geven. Het hoort eerst bij de
   kandidaat en gaat bij aanname mee naar de medewerker; wordt de kandidaat
   gewist, dan gaat het mee.

   Het IBAN en de documenten staan versleuteld in de database (AES-256-GCM,
   sleutel in GEGEVENS_SLEUTEL). Wie een document opent, wordt vastgelegd.
   ------------------------------------------------------------------------- */

export const personalDocumentKindEnum = pgEnum('personal_document_kind', ['id_kopie', 'loonheffing', 'overig', 'contract', 'avg_verklaring'])

export const personalRecords = pgTable(
  'personal_records',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    candidateId: uuid('candidate_id').references(() => candidates.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),

    officialFirstNames: text('official_first_names'),
    infix: text('infix'),
    lastName: text('last_name'),
    birthDate: timestamp('birth_date', { withTimezone: true }),
    birthPlace: text('birth_place'),
    addressLine: text('address_line'),
    postalCode: text('postal_code'),
    city: text('city'),
    /** man, vrouw of x. Bepaalt de aanhef in het contract. */
    gender: text('gender'),
    nationality: text('nationality'),
    /** Privé: het werkadres krijgt iemand bij de aanname. */
    privateEmail: text('private_email'),
    privatePhone: text('private_phone'),
    /** Wie we bellen als er iets is. */
    emergencyName: text('emergency_name'),
    emergencyRelation: text('emergency_relation'),
    emergencyPhone: text('emergency_phone'),
    /** Versleuteld. Alleen de laatste vier cijfers staan leesbaar, om te tonen. */
    ibanEnc: text('iban_enc'),
    ibanLast4: text('iban_last4'),
    accountHolder: text('account_holder'),

    /* De invullink voor de kandidaat: geen token in de database, net als bij
       de vragenlijst. Een nieuwe versie maakt de oude link ongeldig. */
    linkVersie: integer('link_versie').notNull().default(0),
    linkVerlooptOp: timestamp('link_verloopt_op', { withTimezone: true }),
    /** Wanneer de kandidaat het formulier instuurde. */
    aangeleverdOp: timestamp('aangeleverd_op', { withTimezone: true }),
    /** Wanneer het is doorgegeven aan de salarisadministratie. */
    doorgegevenOp: timestamp('doorgegeven_op', { withTimezone: true }),
    doorgegevenDoorUserId: uuid('doorgegeven_door_user_id').references(() => users.id, { onDelete: 'set null' }),

    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('personal_records_candidate_uniq').on(t.candidateId),
    uniqueIndex('personal_records_user_uniq').on(t.userId),
    check('personal_record_belongs_to_someone', sql`${t.candidateId} IS NOT NULL OR ${t.userId} IS NOT NULL`),
    check('personal_record_gender_valid', sql`${t.gender} IS NULL OR ${t.gender} IN ('man', 'vrouw', 'x')`),
  ],
)

export const personalDocuments = pgTable(
  'personal_documents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    recordId: uuid('record_id')
      .notNull()
      .references(() => personalRecords.id, { onDelete: 'cascade' }),
    kind: personalDocumentKindEnum('kind').notNull(),
    contentType: text('content_type').notNull(),
    bytes: integer('bytes').notNull(),
    /** Het bestand, versleuteld. */
    dataEnc: text('data_enc').notNull(),
    filename: text('filename'),
    /** Leeg als de kandidaat het zelf aanleverde via de link. */
    uploadedByUserId: uuid('uploaded_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('personal_documents_record_idx').on(t.recordId),
    check('personal_document_size_reasonable', sql`${t.bytes} > 0 AND ${t.bytes} <= 5242880`),
    check(
      'personal_document_type_allowed',
      sql`${t.contentType} IN ('application/pdf', 'image/jpeg', 'image/png')`,
    ),
  ],
)

/** Wie wanneer een persoonsdocument opende. Bij een kopie paspoort wil je dat kunnen laten zien. */
export const personalDocumentViews = pgTable(
  'personal_document_views',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    documentId: uuid('document_id')
      .notNull()
      .references(() => personalDocuments.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    viewedAt: timestamp('viewed_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('personal_document_views_document_idx').on(t.documentId)],
)

/* -------------------------------- Contracten -----------------------------
   Een contract wordt opgebouwd uit drie dingen: een sjabloon met artikelen,
   een functieprofiel met wat per functie verschilt, en de gegevens van deze
   ene persoon.

   Wat er NIET gebeurt: het sjabloon wordt niet opgezocht als je een oud
   contract opent. Het contract bewaart zijn eigen uitgeschreven tekst. Een
   arbeidsovereenkomst is een afspraak tussen twee partijen; die verandert
   niet omdat iemand later een zin in een sjabloon heeft bijgewerkt.
   ------------------------------------------------------------------------- */

/**
 * De gegevens van de werkgever zoals ze in een contract komen.
 *
 * Eén rij. Staat in de database en niet in de code omdat er een verhuizing
 * aan zit te komen: het bezoekadres wordt per 1 oktober 2026 een ander, en
 * dat wil je aanpassen zonder een nieuwe versie uit te rollen.
 *
 * Het vestigingsadres en de werkplek staan apart. In het contract van
 * Voncken stonden twee verschillende adressen in dezelfde overeenkomst - de
 * kop zei Klimmenerweg, artikel 4 zei Aalbekerweg. Als het twee velden zijn
 * kan dat niet meer per ongeluk.
 */
export const employerSettings = pgTable(
  'employer_settings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** De juridische naam, zoals in de KvK: James Robinson B.V. */
    legalName: text('legal_name').notNull(),
    /** De naam in de kop van elk document: James Robinson. */
    tradeName: text('trade_name').notNull().default('James Robinson'),
    /** De regel onder de naam: Performance Agency. */
    tagline: text('tagline'),
    /*
     * Verouderd: het adres staat sinds 0041 bij de vestigingen (de
     * hoofdvestiging). Deze kolommen worden niet meer gelezen en gaan er in
     * een latere migratie uit.
     */
    registeredAddress: text('registered_address'),
    registeredPostalCode: text('registered_postal_code'),
    registeredCity: text('registered_city'),
    workAddress: text('work_address'),
    workPostalCode: text('work_postal_code'),
    workCity: text('work_city'),
    /** Wie tekent als er niets gekozen is, zoals het onder het contract komt te staan. */
    signatories: text('signatories').notNull(),
    kvkNumber: text('kvk_number'),
    vatNumber: text('vat_number'),
    email: text('email'),
    phone: text('phone'),
    website: text('website'),
    /** Het logo in de bestandsopslag (png of jpg: dat kan een pdf tonen). */
    logoKey: text('logo_key'),
    logoContentType: text('logo_content_type'),
    /** De tekst van de AVG-verklaring voor medewerkers, met {{plaatshouders}}. */
    avgText: text('avg_text'),
    /**
     * Wat bedrijfsbreed geregeld is, als vaste sleutels (zie REGELINGEN in
     * lib/sjablonen): verzekeringen, arbodienst, pensioenregeling. Een
     * contractsjabloon kan er met {{#als ...}} op reageren.
     */
    regelingen: text('regelingen').array().notNull().default(sql`'{}'::text[]`),
    /** Wie bij de salarisadministratie de gegevens van nieuwe collega's krijgt: iemand uit Contacten. */
    payrollContactId: uuid('payroll_contact_id').references(() => contacts.id, { onDelete: 'set null' }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('employer_name_not_empty', sql`length(trim(${t.legalName})) > 0`),
    check('employer_signatories_not_empty', sql`length(trim(${t.signatories})) > 0`),
  ],
)

/**
 * Een standaardtekst die in het portaal te wijzigen is, zoals de mail
 * waarmee een contract wordt verstuurd. Zonder rij geldt de tekst uit de
 * code; zo krijg je verbeteringen in de standaard vanzelf mee tot je zelf
 * iets aanpast.
 */
export const textTemplates = pgTable('text_templates', {
  key: text('key').primaryKey(),
  subject: text('subject'),
  body: text('body').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedByUserId: uuid('updated_by_user_id').references(() => users.id, { onDelete: 'set null' }),
})

/**
 * Een vestiging: de hoofdvestiging staat in de kop van elk contract, en elke
 * actieve vestiging kan een standplaats zijn.
 */
export const companyLocations = pgTable(
  'company_locations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** Hoe je hem noemt: Hulsberg. */
    name: text('name').notNull(),
    addressLine: text('address_line').notNull(),
    postalCode: text('postal_code').notNull(),
    city: text('city').notNull(),
    phone: text('phone'),
    email: text('email'),
    /** Bijvoorbeeld 09.00 tot 17.30 uur. Komt in een contract met bereikbaarheid. */
    officeHours: text('office_hours'),
    isMain: boolean('is_main').notNull().default(false),
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('location_name_not_empty', sql`length(trim(${t.name})) > 0`),
    check('location_address_not_empty', sql`length(trim(${t.addressLine})) > 0 AND length(trim(${t.city})) > 0`),
    // Er is precies een hoofdvestiging; twee zou betekenen dat de kop van een contract afhangt van toeval.
    uniqueIndex('company_locations_one_main').on(t.isMain).where(sql`${t.isMain}`),
  ],
)

/**
 * Documenten van het bedrijf zelf, zoals het personeelshandboek. Elke upload
 * is een nieuwe versie; de laatste geldt. Een contract onthoudt welke versie
 * erbij hoorde, want dat is de versie die de werknemer heeft ontvangen.
 */
export const companyDocuments = pgTable(
  'company_documents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    kind: text('kind').notNull(),
    filename: text('filename').notNull(),
    contentType: text('content_type').notNull(),
    bytes: integer('bytes').notNull(),
    /** Waar de bytes staan in de bestandsopslag. */
    storageKey: text('storage_key').notNull(),
    /** Het geheime deel van de deelbare link. Wie hem heeft, kan alleen deze versie lezen. */
    token: text('token').notNull(),
    /** Bijvoorbeeld "versie oktober 2026". */
    note: text('note'),
    uploadedByUserId: uuid('uploaded_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('company_documents_kind_idx').on(t.kind, t.createdAt),
    uniqueIndex('company_documents_token_idx').on(t.token),
    check('company_document_kind_valid', sql`${t.kind} IN ('personeelshandboek', 'loonheffingsformulier')`),
    check('company_document_size_reasonable', sql`${t.bytes} > 0 AND ${t.bytes} <= 15728640`),
  ],
)

/**
 * Wat er per functie verschilt in een contract.
 *
 * Dit bestaat vanwege een concreet probleem in het bestaande contract. De
 * motivering onder het relatiebeding is daar geschreven voor een marketing
 * manager met een eigen portefeuille opdrachtgevers. Bij een tijdelijk
 * contract is een relatiebeding zonder zo'n motivering nietig - en die
 * motivering klopt niet voor een junior ontwerper of een stagiair. Zonder
 * dit profiel zou die alinea worden hergebruikt en valt het beding om
 * precies op het moment dat je het nodig hebt.
 */
export const jobProfiles = pgTable(
  'job_profiles',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    title: text('title').notNull(),
    active: boolean('active').notNull().default(true),

    /** De schaal uit het salarishuis die hier normaal bij hoort. */
    defaultScaleName: text('default_scale_name'),
    defaultHoursWeekQuarters: integer('default_hours_week_quarters'),

    /** Krijgt deze functie een relatiebeding? */
    hasRelationClause: boolean('has_relation_clause').notNull().default(false),
    /**
     * De schriftelijke motivering van het zwaarwegend bedrijfsbelang.
     *
     * Verplicht zodra er een relatiebeding is: zonder motivering is het
     * beding bij een tijdelijk contract nietig. De database dwingt dat af.
     */
    relationClauseMotivation: text('relation_clause_motivation'),
    /** Hoeveel maanden het relatiebeding na afloop doorloopt. */
    relationClauseMonths: integer('relation_clause_months').notNull().default(12),

    /** Bepalingen die alleen voor deze functie gelden. */
    extraClauses: text('extra_clauses'),

    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('job_profiles_title_idx').on(t.title),
    check('job_profile_title_not_empty', sql`length(trim(${t.title})) > 0`),
    // Een relatiebeding zonder motivering is bij een tijdelijk contract
    // nietig. Dan is het er dus niet, en dan moet het er ook niet staan.
    check(
      'job_profile_relation_needs_motivation',
      sql`${t.hasRelationClause} = false OR length(trim(COALESCE(${t.relationClauseMotivation}, ''))) > 0`,
    ),
    check(
      'job_profile_relation_months_valid',
      sql`${t.relationClauseMonths} >= 0 AND ${t.relationClauseMonths} <= 60`,
    ),
  ],
)

/** Een sjabloon, met een ingangsdatum zodat je het kunt bijwerken. */
export const contractTemplates = pgTable(
  'contract_templates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    /** Welke soort overeenkomst dit is; sluit aan op contract_type. */
    kind: contractTypeEnum('kind').notNull(),
    effectiveFrom: timestamp('effective_from', { withTimezone: true }).notNull(),
    active: boolean('active').notNull().default(true),
    /** De begeleidende tekst boven het contract, met plaatshouders. */
    intro: text('intro'),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('contract_templates_kind_idx').on(t.kind, t.effectiveFrom),
    check('contract_template_name_not_empty', sql`length(trim(${t.name})) > 0`),
  ],
)

/**
 * Eén artikel uit een sjabloon.
 *
 * Artikelen als rijen en niet als één lap tekst met opmaak erin. Zo kun je
 * een artikel laten vervallen zonder de nummering met de hand bij te werken,
 * en staat de voorwaarde bij het artikel in plaats van in de tekst.
 */
export const contractTemplateArticles = pgTable(
  'contract_template_articles',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    templateId: uuid('template_id')
      .notNull()
      .references(() => contractTemplates.id, { onDelete: 'cascade' }),
    sortOrder: integer('sort_order').notNull(),
    title: text('title').notNull(),
    /** De leden, gescheiden door een lege regel. Met {{plaatshouders}}. */
    body: text('body').notNull(),
    voorwaarde: artikelVoorwaardeEnum('voorwaarde').notNull().default('altijd'),
  },
  (t) => [
    uniqueIndex('contract_template_articles_order_idx').on(t.templateId, t.sortOrder),
    check('contract_article_title_not_empty', sql`length(trim(${t.title})) > 0`),
    check('contract_article_body_not_empty', sql`length(trim(${t.body})) > 0`),
  ],
)

/**
 * Een uitgeschreven contract voor één persoon.
 *
 * De tekst staat hier voluit. Het sjabloon wordt niet opnieuw opgezocht als
 * je dit later opent: een arbeidsovereenkomst is een afspraak, en die
 * verandert niet omdat iemand een zin in een sjabloon heeft bijgewerkt.
 *
 * De geboortedatum staat hier wel en bij een kandidaat niet. Dat is geen
 * inconsistentie: voor een arbeidsovereenkomst heb je hem nodig, voor het
 * beoordelen van een sollicitatie niet.
 */
export const generatedContracts = pgTable(
  'generated_contracts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    soort: contractSoortEnum('soort').notNull().default('proforma'),

    templateId: uuid('template_id').references(() => contractTemplates.id, {
      onDelete: 'set null',
    }),
    jobProfileId: uuid('job_profile_id').references(() => jobProfiles.id, {
      onDelete: 'set null',
    }),
    /** Een concept voor een kandidaat, of een contract voor een collega. */
    /* Set null, geen cascade: wist de bewaartermijn een aangenomen kandidaat,
       dan blijft zijn contract staan (dat hangt dan aan de collega). Een
       concept zonder collega wist wisVerlopenKandidaten zelf eerst. */
    candidateId: uuid('candidate_id').references(() => candidates.id, {
      onDelete: 'set null',
    }),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),

    /* --- De persoon, zoals hij in het contract staat --- */
    employeeName: text('employee_name').notNull(),
    employeeAanhef: aanhefEnum('employee_aanhef'),
    employeeAddress: text('employee_address'),
    employeePostalCode: text('employee_postal_code'),
    employeeCity: text('employee_city'),
    employeeBirthDate: timestamp('employee_birth_date', { withTimezone: true }),

    /* --- De afspraak --- */
    jobTitle: text('job_title').notNull(),
    contractType: contractTypeEnum('contract_type').notNull(),
    startedOn: timestamp('started_on', { withTimezone: true }).notNull(),
    /** Leeg bij onbepaalde tijd. */
    endsOn: timestamp('ends_on', { withTimezone: true }),
    durationMonths: integer('duration_months'),
    /** Nul betekent geen proeftijd. Bij zes maanden of korter mag het niet. */
    probationMonths: integer('probation_months').notNull().default(0),
    hoursWeekQuarters: integer('hours_week_quarters').notNull(),

    /* --- Het geld --- */
    salaryScaleName: text('salary_scale_name'),
    salaryStep: integer('salary_step'),
    grossMonthlyCents: integer('gross_monthly_cents').notNull(),
    opAllowanceCents: integer('op_allowance_cents').notNull().default(0),
    holidayAllowanceBp: integer('holiday_allowance_bp').notNull().default(800),
    holidayHoursPerYear: integer('holiday_hours_per_year'),

    /**
     * Uiterlijk wanneer er aangezegd moet worden.
     *
     * Bij een tijdelijk contract van zes maanden of langer moet je uiterlijk
     * een maand voor het einde schriftelijk laten weten of je verlengt.
     * Vergeet je dat, dan ben je een maandsalaris verschuldigd. Daarom staat
     * die datum hier als veld en niet als opmerking.
     */
    aanzeggenVoor: timestamp('aanzeggen_voor', { withTimezone: true }),
    /** Of er al is aangezegd, en wanneer. */
    aangezegdOp: timestamp('aangezegd_op', { withTimezone: true }),

    /**
     * Wie namens de werkgever tekent, een naam per regel. Bij het opstellen
     * gekozen; leeg bij oude contracten, dan gelden de werkgevergegevens.
     */
    employerSigners: text('employer_signers'),
    /** Roepnaam met achternaam: in de kop, bij de paraaf en onder de handtekening. */
    employeeShortName: text('employee_short_name'),
    /** De standplaats: de vestiging in het artikel over de standplaats. */
    locationId: uuid('location_id').references(() => companyLocations.id, { onDelete: 'set null' }),
    /** Waar en wanneer er getekend wordt, zoals het boven de handtekeningen staat. Leeg: puntjes. */
    signPlace: text('sign_place'),
    signDate: timestamp('sign_date', { withTimezone: true }),
    /** De werkgever zoals hij in de kop stond toen het contract werd opgesteld. */
    employerSnapshot: jsonb('employer_snapshot'),
    /** Alles wat er bij het opstellen is ingevuld: om het contract later te kunnen wijzigen. */
    invoer: jsonb('invoer'),
    /** De versie van het personeelshandboek die bij dit contract hoort. */
    handbookDocumentId: uuid('handbook_document_id').references(() => companyDocuments.id, { onDelete: 'set null' }),
    /** Wanneer de werknemer het handboek heeft ontvangen. */
    handbookGivenOn: timestamp('handbook_given_on', { withTimezone: true }),

    /* --- Het document --- */
    /** De uitgeschreven artikelen. */
    body: text('body').notNull(),
    /** De begeleidende tekst met de hoofdpunten voor de medewerker. */
    summary: text('summary'),
    /**
     * Waarschuwingen bij het opstellen, een per regel.
     *
     * Bijvoorbeeld dat de proeftijd is teruggebracht omdat hij bij deze
     * looptijd niet mag, of dat er uiterlijk op een bepaalde datum moet
     * worden aangezegd. Deze staan hier en niet alleen in beeld tijdens het
     * opstellen: wie het contract een maand later opent moet ze ook zien.
     */
    remarks: text('remarks'),
    signedOn: timestamp('signed_on', { withTimezone: true }),

    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
  },
  (t) => [
    index('generated_contracts_candidate_idx').on(t.candidateId),
    index('generated_contracts_user_idx').on(t.userId),
    // Waarop de aanzegbewaking zoekt.
    index('generated_contracts_aanzeggen_idx').on(t.aanzeggenVoor),
    // Een contract hangt altijd aan iemand. Anders zweeft er een document
    // met een adres en een geboortedatum in het systeem waar geen
    // bewaartermijn aan hangt.
    check(
      'contract_belongs_to_someone',
      sql`${t.candidateId} IS NOT NULL OR ${t.userId} IS NOT NULL`,
    ),
    check(
      'contract_permanent_has_no_end',
      sql`${t.contractType} <> 'onbepaalde_tijd' OR ${t.endsOn} IS NULL`,
    ),
    check(
      'contract_ends_after_start',
      sql`${t.endsOn} IS NULL OR ${t.endsOn} > ${t.startedOn}`,
    ),
    // De proeftijd is wettelijk hoogstens twee maanden. Of hij in dit geval
    // wel mag hangt af van de looptijd; dat wordt in de code uitgerekend.
    check(
      'contract_probation_valid',
      sql`${t.probationMonths} >= 0 AND ${t.probationMonths} <= 2`,
    ),
    // Een proeftijd bij een contract van zes maanden of korter is nietig.
    // Dan hoort hij er niet te staan, ook niet als iemand hem invult.
    check(
      'contract_no_probation_when_short',
      sql`${t.probationMonths} = 0 OR ${t.contractType} = 'onbepaalde_tijd' OR ${t.durationMonths} IS NULL OR ${t.durationMonths} > 6`,
    ),
    check('contract_hours_valid', sql`${t.hoursWeekQuarters} > 0 AND ${t.hoursWeekQuarters} <= 8000`),
    check('contract_salary_positive', sql`${t.grossMonthlyCents} > 0`),
    check('contract_body_not_empty', sql`length(trim(${t.body})) > 0`),
  ],
)

/* -------------------------------------------------------------------------
   Campagnebriefings.

   Eén briefing per campagne: het doel in harde getallen, de hypothese die
   daaruit volgt, aanbod, doelgroep, kanalen, planning en afspraken. Hij gaat
   eerst als voorstel naar de klant en pas na akkoord naar het team.

   Elke briefing gebruikt dezelfde velden. Wat bij één campagne bijzonder is
   (couverts per reservering, een stopcriterium), staat in een opmerking en
   niet in een eigen kolom. Zo blijft elke briefing hetzelfde formulier.

   Percentages staan in basispunten (2,5% = 250) en "eenheden per conversie"
   in honderdsten (3 = 300): gehele getallen, net als de bedragen in centen.
   ------------------------------------------------------------------------- */

export const campaignStatusEnum = pgEnum('campaign_status', [
  'concept', // nog in de maak, alleen intern
  'voorstel', // naar de klant, wacht op akkoord
  'akkoord', // de klant is akkoord, het team werkt eraan
  'afgerond', // voorbij, blijft als historie op de klantkaart
])

export const campaignKindEnum = pgEnum('campaign_kind', ['retainer', 'project'])

/** Berekend uit het doel (de hypothese geeft het advies) of een vast bedrag. */
export const budgetModeEnum = pgEnum('budget_mode', ['berekend', 'vast'])

export const channelStatusEnum = pgEnum('channel_status', ['bestaat', 'maken'])

/** Je of u: voor de tone of voice van een merk en voor een doelgroep. */
export const voiceAddressEnum = pgEnum('voice_address', ['je', 'u', 'wisselend'])

/** De vaste doelgroepen van een klant, om in elke briefing uit te kiezen. */
export const organizationAudiences = pgTable(
  'organization_audiences',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    /** Wie het zijn, en waar ze vandaan komen (klantenlijst, websitebezoekers, interesses). */
    description: text('description'),
    /** Hoe je deze groep aanspreekt. Leeg: zoals de tone of voice van het merk. */
    address: voiceAddressEnum('address'),
    /**
     * De stijlaccenten voor deze groep: toon, woorden, wat wel en niet. Een
     * zakelijke en een particuliere doelgroep van dezelfde klant klinken
     * anders; de uitingen-check toetst hierop.
     */
    styleNotes: text('style_notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('organization_audiences_org_idx').on(t.organizationId),
    check('audience_name_not_empty', sql`length(trim(${t.name})) > 0`),
  ],
)

export const campaigns = pgTable(
  'campaigns',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    status: campaignStatusEnum('status').notNull().default('concept'),
    kind: campaignKindEnum('kind'),
    marketingManagerId: uuid('marketing_manager_id').references(() => users.id, {
      onDelete: 'set null',
    }),

    /** De samenvatting bovenaan. Gemaakt bij het versturen, aan te passen. */
    summary: text('summary'),

    /* --- Het doel --- */
    goalSentence: text('goal_sentence'),
    resultDefinition: text('result_definition'),
    budgetMode: budgetModeEnum('budget_mode').notNull().default('berekend'),
    /** Alleen bij een vast budget. */
    fixedBudgetCents: integer('fixed_budget_cents'),
    /** Verdeling per maand en over targeting en retargeting. */
    budgetNote: text('budget_note'),
    /** Opmerkingen bij de KPI's, één per regel. */
    kpiNotes: text('kpi_notes'),

    /* --- Aanbod en boodschap --- */
    offerWhat: text('offer_what'),
    offerMessage: text('offer_message'),
    offerWhyNow: text('offer_why_now'),
    offerNotPromised: text('offer_not_promised'),

    /* --- Doelgroep --- */
    region: text('region'),
    exclusions: text('exclusions'),
    audienceNotes: text('audience_notes'),

    /* --- Planning --- */
    startOn: timestamp('start_on', { withTimezone: true }),
    endOn: timestamp('end_on', { withTimezone: true }),
    planningNotes: text('planning_notes'),

    /* --- Afspraken en achtergrond --- */
    clientDoes: text('client_does'),
    agreementNotes: text('agreement_notes'),
    backgroundPrevious: text('background_previous'),
    backgroundRisks: text('background_risks'),

    /* --- Aannames van de hypothese --- */
    unitsPerConversionHundredths: integer('units_per_conversion_hundredths').notNull().default(100),
    conversionRateBp: integer('conversion_rate_bp'),
    clickThroughRateBp: integer('click_through_rate_bp'),
    cpmCents: integer('cpm_cents'),
    bufferBp: integer('buffer_bp').notNull().default(2000),
    /**
     * Welk deel van het doel we uit advertenties verwachten, in basispunten
     * (60% = 6000). Leeg betekent: we rekenen alleen de bovengrens, alsof
     * alles uit advertenties komt. Ingevuld geeft het de ondergrens van de
     * bandbreedte.
     */
    adsShareBp: integer('ads_share_bp'),
    sourceUnits: text('source_units'),
    sourceConversion: text('source_conversion'),
    sourceClickThrough: text('source_click_through'),
    sourceCpm: text('source_cpm'),
    assumptionNotes: text('assumption_notes'),

    /** Velden die als voorstel zijn aangevinkt, bijv. ['budget', 'kernboodschap']. */
    proposalFields: text('proposal_fields').array().notNull().default(sql`ARRAY[]::text[]`),

    /** Het versienummer van de laatst verstuurde of goedgekeurde versie. 0 = nog nooit verstuurd. */
    version: integer('version').notNull().default(0),
    clickupTaskId: text('clickup_task_id'),

    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
  },
  (t) => [
    index('campaigns_org_idx').on(t.organizationId),
    index('campaigns_status_idx').on(t.status),
    check('campaign_title_not_empty', sql`length(trim(${t.title})) > 0`),
    check('campaign_units_positive', sql`${t.unitsPerConversionHundredths} > 0`),
    check(
      'campaign_rates_valid',
      sql`(${t.conversionRateBp} IS NULL OR ${t.conversionRateBp} BETWEEN 1 AND 10000)
          AND (${t.clickThroughRateBp} IS NULL OR ${t.clickThroughRateBp} BETWEEN 1 AND 10000)
          AND ${t.bufferBp} BETWEEN 0 AND 10000`,
    ),
    check('campaign_ads_share_valid', sql`${t.adsShareBp} IS NULL OR ${t.adsShareBp} BETWEEN 1 AND 10000`),
    check('campaign_fixed_budget', sql`${t.fixedBudgetCents} IS NULL OR ${t.fixedBudgetCents} > 0`),
    check('campaign_period', sql`${t.startOn} IS NULL OR ${t.endOn} IS NULL OR ${t.endOn} >= ${t.startOn}`),
  ],
)

export const campaignContacts = pgTable(
  'campaign_contacts',
  {
    campaignId: uuid('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    contactId: uuid('contact_id')
      .notNull()
      .references(() => contacts.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.campaignId, t.contactId] })],
)

/**
 * De specialisten die aan een campagne werken, naast de marketingmanager.
 * Per campagne, want niet elke specialist van een klant zit op elke campagne.
 */
export const campaignSpecialists = pgTable(
  'campaign_specialists',
  {
    campaignId: uuid('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.campaignId, t.userId] })],
)

export const campaignAudiences = pgTable(
  'campaign_audiences',
  {
    campaignId: uuid('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    audienceId: uuid('audience_id')
      .notNull()
      .references(() => organizationAudiences.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.campaignId, t.audienceId] })],
)

/** De KPI's: wat er verkocht moet worden, per product of onderdeel. */
export const campaignKpis = pgTable(
  'campaign_kpis',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    campaignId: uuid('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    position: integer('position').notNull().default(0),
    label: text('label').notNull(),
    on: timestamp('date_on', { withTimezone: true }),
    targetQuantity: integer('target_quantity').notNull(),
    priceCents: integer('price_cents'),
  },
  (t) => [
    index('campaign_kpis_campaign_idx').on(t.campaignId),
    check('kpi_quantity_positive', sql`${t.targetQuantity} > 0`),
    check('kpi_price_valid', sql`${t.priceCents} IS NULL OR ${t.priceCents} >= 0`),
  ],
)

/**
 * De deliverables: één regel per uiting. Niet "3 mailings", maar Mailing 1,
 * Mailing 2 en Mailing 3, elk met wat erin staat, het formaat en wanneer hij
 * live gaat of verstuurd wordt. De tabel heet nog naar de kanalen, waar hij
 * mee begon.
 */
export const campaignChannels = pgTable(
  'campaign_channels',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    campaignId: uuid('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    position: integer('position').notNull().default(0),
    /** De naam van de deliverable: "Ad 1 · Kerstbrunch", "Mailing 2". */
    name: text('name'),
    /** Het kanaal, uit de keuzelijst: "Meta Ads: targeting", "Mailing". */
    kind: text('kind').notNull(),
    /** Formaat of aantal: "1:1, 4:5 en 9:16", "blok in de nieuwsbrief". */
    quantity: text('quantity'),
    /** Wat erin staat en voor wie. */
    note: text('note'),
    /** Live of verstuurd vanaf; bij een mailing de verzenddag. */
    liveFrom: timestamp('live_from', { withTimezone: true }),
    liveUntil: timestamp('live_until', { withTimezone: true }),
    status: channelStatusEnum('status').notNull().default('maken'),
  },
  (t) => [
    index('campaign_channels_campaign_idx').on(t.campaignId),
    check('channel_live_period', sql`${t.liveFrom} IS NULL OR ${t.liveUntil} IS NULL OR ${t.liveUntil} >= ${t.liveFrom}`),
  ],
)

/** De tijdlijn is de takenlijst. Bij akkoord wordt elke regel een subtaak in ClickUp. */
export const campaignTimeline = pgTable(
  'campaign_timeline',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    campaignId: uuid('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    dueOn: timestamp('due_on', { withTimezone: true }),
    description: text('description').notNull(),
    assigneeUserId: uuid('assignee_user_id').references(() => users.id, { onDelete: 'set null' }),
    /** Voor wie geen collega is, bijvoorbeeld "Klant" of "Campagne". */
    assigneeLabel: text('assignee_label'),
    clickupTaskId: text('clickup_task_id'),
  },
  (t) => [
    index('campaign_timeline_campaign_idx').on(t.campaignId),
    check('timeline_description_not_empty', sql`length(trim(${t.description})) > 0`),
  ],
)

/**
 * Elke verstuurde of goedgekeurde versie, bevroren.
 *
 * Wat de klant als voorstel kreeg en waar hij akkoord op gaf, moet later nog
 * precies terug te lezen zijn, ook als de briefing daarna verandert. Daarom
 * een momentopname en geen verwijzing.
 */
export const campaignVersions = pgTable(
  'campaign_versions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    campaignId: uuid('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    status: campaignStatusEnum('status').notNull(),
    snapshot: jsonb('snapshot').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
  },
  (t) => [uniqueIndex('campaign_versions_idx').on(t.campaignId, t.version, t.status)],
)

/**
 * Feedback van de klant op een briefing, door AI verwerkt tot een nieuwe,
 * schone versie.
 *
 * De briefing zelf vermeldt nooit wat er veranderd is: de specialist moet
 * één eindproduct lezen, niet de geschiedenis. Wat er veranderde en wat nog
 * open staat, staat hier, als interne notitie. Met de momentopname van
 * daarvoor kun je een verwerking terugdraaien.
 */
export const verwerkingStatusEnum = pgEnum('verwerking_status', [
  'wacht', // aangemaakt, de achtergrondfunctie moet hem nog oppakken
  'bezig', // de AI is aan het werk
  'klaar', // verwerkt in de briefing
  'fout', // mislukt; de briefing is niet aangeraakt
  'teruggedraaid', // de briefing staat weer zoals hij daarvoor was
])

export const campaignVerwerkingen = pgTable(
  'campaign_verwerkingen',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    campaignId: uuid('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    status: verwerkingStatusEnum('status').notNull().default('wacht'),
    /**
     * ai: de AI verwerkte feedback. import: een al uitgewerkte briefing
     * (een .json-bestand) is rechtstreeks ingelezen, zonder AI en zonder kosten.
     */
    bron: text('bron').notNull().default('ai'),
    /** Wat de klant schreef: geplakt uit mail, WhatsApp of een gesprek. */
    invoer: text('invoer'),
    bestandNaam: text('bestand_naam'),
    bestandType: text('bestand_type'),
    /** Sleutel in de bestandsopslag. */
    bestandSleutel: text('bestand_sleutel'),
    /** Wat er in de briefing veranderde, kort per regel. Alleen intern. */
    wijzigingen: text('wijzigingen').array().notNull().default(sql`ARRAY[]::text[]`),
    /** Wat de feedback niet beantwoordt of wat tegenstrijdig is. */
    openVragen: text('open_vragen').array().notNull().default(sql`ARRAY[]::text[]`),
    /** De briefing zoals hij was vlak voor het verwerken. */
    voor: jsonb('voor'),
    fout: text('fout'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    gestartOp: timestamp('gestart_op', { withTimezone: true }),
    klaarOp: timestamp('klaar_op', { withTimezone: true }),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
  },
  (t) => [
    index('campaign_verwerkingen_campaign_idx').on(t.campaignId, t.createdAt),
    check('verwerking_bron_geldig', sql`${t.bron} IN ('ai', 'import')`),
    check(
      'verwerking_heeft_invoer',
      sql`length(trim(coalesce(${t.invoer}, ''))) > 0 OR ${t.bestandSleutel} IS NOT NULL`,
    ),
  ],
)

/* -------------------------------------------------------------------------
   Formulieren in het klantdossier.

   De vragenlijst (01.1), de quickscan (02.1) en de vragenlijst van het
   intakegesprek (03.2) als gegevens in plaats van losse pdf's. Elk formulier
   hoort bij een klant en eventueel bij de deal waar het om draait. Een
   afgerond formulier vinkt de mijlpaal in de klantreis af, zodat je ziet in
   welke stap een klant zit.
   ------------------------------------------------------------------------- */

export const formulierSoortEnum = pgEnum('formulier_soort', ['vragenlijst', 'quickscan', 'intake'])

export const formulierStatusEnum = pgEnum('formulier_status', [
  'open', // aangemaakt, wordt ingevuld
  'ingevuld', // afgerond; bij de vragenlijst ook beoordeeld
  'vrijgegeven', // alleen de quickscan: het scanrapport mag naar de klant
])

export const clientForms = pgTable(
  'client_forms',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    dealId: uuid('deal_id').references(() => deals.id, { onDelete: 'set null' }),
    soort: formulierSoortEnum('soort').notNull(),
    status: formulierStatusEnum('status').notNull().default('open'),
    antwoorden: jsonb('antwoorden').notNull().default(sql`'{}'::jsonb`),
    /** Bij de vragenlijst: groen, oranje, later of rood (01.2). */
    uitkomst: text('uitkomst'),
    /**
     * De link voor de klant is te herleiden uit het id, deze versie en een
     * geheim op de server; er staat dus geen token in de database. Versie
     * ophogen maakt een eerder verstuurde link ongeldig.
     */
    linkVersie: integer('link_versie').notNull().default(0),
    linkVerlooptOp: timestamp('link_verloopt_op', { withTimezone: true }),
    ingevuldOp: timestamp('ingevuld_op', { withTimezone: true }),
    /** Door de klant zelf via de link, of door ons (aan de telefoon, aan tafel). */
    ingevuldDoorKlant: boolean('ingevuld_door_klant').notNull().default(false),
    vrijgegevenOp: timestamp('vrijgegeven_op', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    updatedByUserId: uuid('updated_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  },
  (t) => [
    index('client_forms_org_idx').on(t.organizationId, t.createdAt),
    index('client_forms_deal_idx').on(t.dealId),
    check('client_forms_uitkomst_geldig', sql`${t.uitkomst} IS NULL OR ${t.uitkomst} IN ('groen', 'oranje', 'later', 'rood')`),
  ],
)

export type Organization = typeof organizations.$inferSelect
export type ClientForm = typeof clientForms.$inferSelect
export type CampaignVerwerking = typeof campaignVerwerkingen.$inferSelect
export type User = typeof users.$inferSelect
export type Wallet = typeof wallets.$inferSelect
export type LedgerEntry = typeof ledgerEntries.$inferSelect
export type Invoice = typeof invoices.$inferSelect
export type Service = typeof services.$inferSelect
export type Subscription = typeof subscriptions.$inferSelect
export type Contact = typeof contacts.$inferSelect
export type ContactOrganization = typeof contactOrganizations.$inferSelect
export type Account = typeof accounts.$inferSelect
export type Quote = typeof quotes.$inferSelect
export type QuoteLine = typeof quoteLines.$inferSelect
export type Partner = typeof partners.$inferSelect
export type OrganizationPartner = typeof organizationPartners.$inferSelect
export type OrganizationOwner = typeof organizationOwners.$inferSelect
export type Tag = typeof tags.$inferSelect
export type Activity = typeof activities.$inferSelect
export type NewService = typeof services.$inferInsert
export type SyncRun = typeof syncRuns.$inferSelect
export type EmploymentContract = typeof employmentContracts.$inferSelect
export type SalaryRecord = typeof salaryRecords.$inferSelect
export type DossierEntry = typeof dossierEntries.$inferSelect
export type CompanyAsset = typeof companyAssets.$inferSelect
export type Image = typeof images.$inferSelect
export type ContactChild = typeof contactChildren.$inferSelect
export type OrganizationLocation = typeof organizationLocations.$inferSelect
export type Competitor = typeof competitors.$inferSelect
export type OrganizationGoal = typeof organizationGoals.$inferSelect
export type PipelineStage = typeof pipelineStages.$inferSelect
export type Deal = typeof deals.$inferSelect
export type SalaryHouse = typeof salaryHouses.$inferSelect
export type SalaryScale = typeof salaryScales.$inferSelect
export type Vacancy = typeof vacancies.$inferSelect
export type Candidate = typeof candidates.$inferSelect
export type CandidateDocument = typeof candidateDocuments.$inferSelect
export type CandidateNote = typeof candidateNotes.$inferSelect
export type PersonalRecord = typeof personalRecords.$inferSelect
export type PersonalDocument = typeof personalDocuments.$inferSelect
export type EmployerSettings = typeof employerSettings.$inferSelect
export type CompanyLocation = typeof companyLocations.$inferSelect
export type TextTemplate = typeof textTemplates.$inferSelect
export type CompanyDocument = typeof companyDocuments.$inferSelect
export type JobProfile = typeof jobProfiles.$inferSelect
export type ContractTemplate = typeof contractTemplates.$inferSelect
export type ContractTemplateArticle = typeof contractTemplateArticles.$inferSelect
export type GeneratedContract = typeof generatedContracts.$inferSelect
export type OrganizationAudience = typeof organizationAudiences.$inferSelect
export type Campaign = typeof campaigns.$inferSelect
export type CampaignKpi = typeof campaignKpis.$inferSelect
export type CampaignChannel = typeof campaignChannels.$inferSelect
export type CampaignTimelineItem = typeof campaignTimeline.$inferSelect
export type CampaignVersion = typeof campaignVersions.$inferSelect

/* ------------------------------- Klantreis ------------------------------- */

/**
 * Welke mijlpalen van de klantreis bij een klant zijn afgevinkt.
 *
 * De stappen en mijlpalen zelf staan in de code (src/lib/klantreis.ts),
 * omdat ze bij elke klant hetzelfde zijn en meegroeien met de gids. Hier
 * staat alleen wat er bij deze klant af is, wanneer en door wie.
 */
export const clientJourneyItems = pgTable(
  'client_journey_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    itemKey: text('item_key').notNull(),
    doneAt: timestamp('done_at', { withTimezone: true }).notNull().defaultNow(),
    doneByUserId: uuid('done_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  },
  (t) => [uniqueIndex('client_journey_items_org_item_idx').on(t.organizationId, t.itemKey)],
)

/**
 * Het klantprofiel (I.3): wat iemand moet weten voordat die aan een klant
 * werkt. Alleen de vrije tekst staat hier; wat al elders in het systeem
 * staat (doelen, concurrenten, accounts, doelgroepen) wordt erbij gehaald.
 */
export const organizationProfiles = pgTable('organization_profiles', {
  organizationId: uuid('organization_id')
    .primaryKey()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  /* 2 Het bedrijf in het kort */
  sells: text('sells'),
  whyChosen: text('why_chosen'),
  pricingAndCompetition: text('pricing_and_competition'),
  yearRhythm: text('year_rhythm'),
  /* 3 De doelen */
  capacity: text('capacity'),
  /* 4 De klant van de klant */
  bestCustomer: text('best_customer'),
  region: text('region'),
  notWanted: text('not_wanted'),
  /* 5 Het merk */
  brandStyle: text('brand_style'),
  brandTone: text('brand_tone'),
  brandImagery: text('brand_imagery'),
  /* 6 Accounts en systemen */
  websiteSystem: text('website_system'),
  emailSetup: text('email_setup'),
  bookingSystem: text('booking_system'),
  /* 7 Afspraken */
  clientCommitments: text('client_commitments'),
  sensitivities: text('sensitivities'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedByUserId: uuid('updated_by_user_id').references(() => users.id, { onDelete: 'set null' }),
})

export type ClientJourneyItem = typeof clientJourneyItems.$inferSelect
export type OrganizationProfile = typeof organizationProfiles.$inferSelect

/* ------------------------------- Merkkluis -------------------------------

   Alles wat je nodig hebt om voor een klant iets te maken dat klopt: logo's,
   kleuren, lettertypen, toon, beelden en grafische elementen. Gestructureerd,
   zodat een sjabloon er later mee kan rekenen in plaats van dat iemand een
   pdf met richtlijnen moet lezen.

   De bestanden zelf staan niet in de database maar in de bestandsopslag
   (src/lib/bestandsopslag.ts); hier staan de gegevens erover.
   ------------------------------------------------------------------------- */

export const brandFileKindEnum = pgEnum('brand_file_kind', ['logo', 'beeld', 'element', 'lettertype'])
export const logoVariantEnum = pgEnum('logo_variant', ['primair', 'secundair', 'beeldmerk', 'woordmerk', 'anders'])
export const logoBackgroundEnum = pgEnum('logo_background', ['licht', 'donker', 'beide'])
export const logoColorwayEnum = pgEnum('logo_colorway', ['kleur', 'zwart', 'wit'])
export const imageSourceEnum = pgEnum('image_source', ['eigen', 'klant', 'stock', 'ai'])
export const peopleConsentEnum = pgEnum('people_consent', ['geen', 'toestemming', 'onbekend'])
export const brandColorRoleEnum = pgEnum('brand_color_role', ['primair', 'secundair', 'accent', 'achtergrond', 'tekst'])
export const brandFontRoleEnum = pgEnum('brand_font_role', ['koppen', 'tekst', 'accent'])
export const fontLicenceEnum = pgEnum('font_licence', ['open', 'web', 'desktop', 'onbekend'])

export const brandFiles = pgTable(
  'brand_files',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    kind: brandFileKindEnum('kind').notNull(),
    title: text('title').notNull(),
    /** Sleutel in de bestandsopslag; de miniatuur heeft dezelfde sleutel met .klein erachter. */
    storageKey: text('storage_key').notNull(),
    hasThumbnail: boolean('has_thumbnail').notNull().default(false),
    contentType: text('content_type').notNull(),
    bytes: integer('bytes').notNull(),
    width: integer('width'),
    height: integer('height'),
    filename: text('filename'),
    tags: text('tags').array().notNull().default(sql`ARRAY[]::text[]`),
    notes: text('notes'),

    /* --- Alleen bij logo's --- */
    logoVariant: logoVariantEnum('logo_variant'),
    logoBackground: logoBackgroundEnum('logo_background'),
    logoColorway: logoColorwayEnum('logo_colorway'),

    /* --- Alleen bij beelden ---
       Het focuspunt in procenten van links en boven: zo snijdt een sjabloon
       één foto goed bij naar 1:1, 4:5 en 9:16. */
    focusX: integer('focus_x').notNull().default(50),
    focusY: integer('focus_y').notNull().default(50),
    source: imageSourceEnum('source'),
    /** Waarvoor het beeld gebruikt mag worden: organisch, advertenties, print. */
    usage: text('usage').array().notNull().default(sql`ARRAY[]::text[]`),
    usableUntil: timestamp('usable_until', { withTimezone: true }),
    peopleConsent: peopleConsentEnum('people_consent'),
    /** Is het beeld door AI gemaakt of wezenlijk bewerkt? Dan moet het gelabeld (AI-verordening, art. 50). */
    aiAltered: boolean('ai_altered').notNull().default(false),

    /**
     * Bij welk merk van de klant dit bestand hoort, als de klant er meer dan
     * één heeft (Van Oys en Create). Leeg: het hoofdmerk.
     */
    merkId: uuid('merk_id').references((): AnyPgColumn => klantMerken.id, { onDelete: 'set null' }),

    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  },
  (t) => [
    index('brand_files_org_idx').on(t.organizationId, t.kind),
    uniqueIndex('brand_files_storage_idx').on(t.storageKey),
    check('brand_file_title_not_empty', sql`length(trim(${t.title})) > 0`),
    check('brand_file_focus_valid', sql`${t.focusX} BETWEEN 0 AND 100 AND ${t.focusY} BETWEEN 0 AND 100`),
    check('brand_file_bytes_positive', sql`${t.bytes} > 0`),
  ],
)

export const brandColors = pgTable(
  'brand_colors',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    hex: text('hex').notNull(),
    role: brandColorRoleEnum('role').notNull(),
    position: integer('position').notNull().default(0),
    notes: text('notes'),
  },
  (t) => [
    index('brand_colors_org_idx').on(t.organizationId),
    check('brand_color_hex_valid', sql`${t.hex} ~ '^#[0-9A-F]{6}$'`),
    check('brand_color_name_not_empty', sql`length(trim(${t.name})) > 0`),
  ],
)

export const brandFonts = pgTable(
  'brand_fonts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    role: brandFontRoleEnum('role').notNull(),
    weights: text('weights'),
    licence: fontLicenceEnum('licence').notNull().default('onbekend'),
    fallback: text('fallback'),
    /** Het fontbestand in de merkkluis, als we het hebben. */
    fileId: uuid('file_id').references(() => brandFiles.id, { onDelete: 'set null' }),
    notes: text('notes'),
  },
  (t) => [
    index('brand_fonts_org_idx').on(t.organizationId),
    check('brand_font_name_not_empty', sql`length(trim(${t.name})) > 0`),
  ],
)

/** De tone of voice: één per klant, in velden die je aan een schrijver (of AI) kunt geven. */
export const brandVoices = pgTable('brand_voices', {
  organizationId: uuid('organization_id')
    .primaryKey()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  address: voiceAddressEnum('address'),
  character: text('character'),
  wordsYes: text('words_yes'),
  wordsNo: text('words_no'),
  goodExamples: text('good_examples'),
  badExamples: text('bad_examples'),
  ctas: text('ctas'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedByUserId: uuid('updated_by_user_id').references(() => users.id, { onDelete: 'set null' }),
})

/* -------------------------------------------------------------------------
   De stylesheet: vaste velden die elk merk minimaal moet hebben. Geen lijst
   waar je eindeloos aan toevoegt, maar de negen tekststijlen en de drie
   toestanden van een knop die een ontwerper, een developer en een sjabloon
   allemaal nodig hebben.
   ------------------------------------------------------------------------- */

export const textStyleRoleEnum = pgEnum('text_style_role', ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'body', 'label', 'micro'])

const hexCheck = (kolom: unknown) => sql`${kolom} IS NULL OR ${kolom} ~ '^#[0-9A-F]{6}$'`

export const brandTextStyles = pgTable(
  'brand_text_styles',
  {
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    role: textStyleRoleEnum('role').notNull(),
    fontFamily: text('font_family').notNull(),
    /** 100 tot en met 900, zoals in CSS. */
    weight: integer('weight').notNull().default(400),
    italic: boolean('italic').notNull().default(false),
    sizePx: integer('size_px').notNull(),
    /** Regelhoogte in procenten van de lettergrootte: 120 is 1,2. */
    lineHeightPct: integer('line_height_pct').notNull().default(120),
    /** Letterafstand in tienden van een procent van de lettergrootte: -20 is -2%. */
    trackingTenths: integer('tracking_tenths').notNull().default(0),
    uppercase: boolean('uppercase').notNull().default(false),
    colorHex: text('color_hex'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.organizationId, t.role] }),
    check('brand_text_style_weight_valid', sql`${t.weight} BETWEEN 100 AND 900`),
    check('brand_text_style_size_valid', sql`${t.sizePx} BETWEEN 6 AND 400`),
    check('brand_text_style_line_height_valid', sql`${t.lineHeightPct} BETWEEN 50 AND 300`),
    check('brand_text_style_tracking_valid', sql`${t.trackingTenths} BETWEEN -500 AND 500`),
    check('brand_text_style_family_not_empty', sql`length(trim(${t.fontFamily})) > 0`),
    check('brand_text_style_color_valid', hexCheck(t.colorHex)),
  ],
)

/** Eén per klant: de knop in drie toestanden, en welke logo's het merk niet heeft. */
export const brandStylesheets = pgTable(
  'brand_stylesheets',
  {
    organizationId: uuid('organization_id')
      .primaryKey()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    /** Logovarianten die dit merk bewust niet heeft, zodat ze niet als "ontbreekt" tellen. */
    logosNotApplicable: text('logos_not_applicable').array().notNull().default(sql`ARRAY[]::text[]`),

    buttonFontFamily: text('button_font_family'),
    buttonWeight: integer('button_weight'),
    buttonSizePx: integer('button_size_px'),
    buttonUppercase: boolean('button_uppercase').notNull().default(false),
    buttonRadiusPx: integer('button_radius_px'),
    buttonNormalBg: text('button_normal_bg'),
    buttonNormalText: text('button_normal_text'),
    buttonNormalBorder: text('button_normal_border'),
    buttonHoverBg: text('button_hover_bg'),
    buttonHoverText: text('button_hover_text'),
    buttonHoverBorder: text('button_hover_border'),
    buttonActiveBg: text('button_active_bg'),
    buttonActiveText: text('button_active_text'),
    buttonActiveBorder: text('button_active_border'),

    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    updatedByUserId: uuid('updated_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  },
  (t) => [
    check('brand_button_weight_valid', sql`${t.buttonWeight} IS NULL OR ${t.buttonWeight} BETWEEN 100 AND 900`),
    check('brand_button_size_valid', sql`${t.buttonSizePx} IS NULL OR ${t.buttonSizePx} BETWEEN 6 AND 200`),
    check('brand_button_radius_valid', sql`${t.buttonRadiusPx} IS NULL OR ${t.buttonRadiusPx} BETWEEN 0 AND 999`),
    check('brand_button_normal_bg_valid', hexCheck(t.buttonNormalBg)),
    check('brand_button_normal_text_valid', hexCheck(t.buttonNormalText)),
    check('brand_button_normal_border_valid', hexCheck(t.buttonNormalBorder)),
    check('brand_button_hover_bg_valid', hexCheck(t.buttonHoverBg)),
    check('brand_button_hover_text_valid', hexCheck(t.buttonHoverText)),
    check('brand_button_hover_border_valid', hexCheck(t.buttonHoverBorder)),
    check('brand_button_active_bg_valid', hexCheck(t.buttonActiveBg)),
    check('brand_button_active_text_valid', hexCheck(t.buttonActiveText)),
    check('brand_button_active_border_valid', hexCheck(t.buttonActiveBorder)),
  ],
)

export type BrandTextStyle = typeof brandTextStyles.$inferSelect
export type BrandStylesheet = typeof brandStylesheets.$inferSelect
export type BrandFile = typeof brandFiles.$inferSelect
export type BrandColor = typeof brandColors.$inferSelect
export type BrandFont = typeof brandFonts.$inferSelect
export type BrandVoice = typeof brandVoices.$inferSelect

/* -------------------------------------------------------------------------
   Performance: wat de marketing per klant oplevert.

   Per klant koppelingen met de bronnen (GA4, Search Console en de
   advertentieplatforms), en per dag de cijfers per bron. Elke koppeling
   vult zijn eigen deel: GA4 de bezoeken en conversies, de platforms de
   impressies, klikken en kosten. Zo telt er niets dubbel. Conversies komen
   alleen uit GA4; Google Ads en Meta claimen anders allebei dezelfde boeking.
   ------------------------------------------------------------------------- */

export const analyticsSourceEnum = pgEnum('analytics_source', [
  'ga4',
  'search_console',
  'google_ads',
  'meta_ads',
  'linkedin_ads',
  'tiktok_ads',
  'ahrefs',
  'google_business',
])

/**
 * Een Google-account van James Robinson waarmee het portaal mag meekijken
 * (info@, marketing@, analytics@). Eén keer verbonden door een beheerder;
 * daarna ziet het portaal alle GA4-properties, Search Console-sites en
 * Ads-accounts waar dat adres bij kan. Het token staat versleuteld.
 */
export const googleConnections = pgTable(
  'google_connections',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    email: text('email').notNull(),
    /** Versleuteld met TOKEN_SLEUTEL (AES-256-GCM). Nooit leesbaar in de database. */
    refreshTokenEnc: text('refresh_token_enc').notNull(),
    scopes: text('scopes').notNull(),
    lastError: text('last_error'),
    lastErrorAt: timestamp('last_error_at', { withTimezone: true }),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('google_connections_email_idx').on(t.email)],
)

export type GoogleConnection = typeof googleConnections.$inferSelect

/**
 * Een LinkedIn-account van James Robinson dat bij Campaign Manager kan.
 * LinkedIn geeft een toegangstoken van zestig dagen en een vernieuwtoken van
 * een jaar; beide staan versleuteld, en het portaal vernieuwt zelf tot het
 * vernieuwtoken op is. Dan moet een beheerder opnieuw verbinden.
 */
export const linkedinConnections = pgTable(
  'linkedin_connections',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** urn:li:person:... van wie inlogde; LinkedIn geeft zonder extra product geen naam of e-mail. */
    memberUrn: text('member_urn').notNull(),
    /** Hoe we dit account noemen in de lijsten. */
    label: text('label').notNull(),
    accessTokenEnc: text('access_token_enc').notNull(),
    accessTokenExpiresAt: timestamp('access_token_expires_at', { withTimezone: true }).notNull(),
    refreshTokenEnc: text('refresh_token_enc').notNull(),
    refreshTokenExpiresAt: timestamp('refresh_token_expires_at', { withTimezone: true }).notNull(),
    scopes: text('scopes').notNull(),
    lastError: text('last_error'),
    lastErrorAt: timestamp('last_error_at', { withTimezone: true }),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('linkedin_connections_member_idx').on(t.memberUrn)],
)

export type LinkedinConnection = typeof linkedinConnections.$inferSelect

export const analyticsConnections = pgTable(
  'analytics_connections',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    source: analyticsSourceEnum('source').notNull(),
    /** GA4-property, Search Console-site, advertentieaccount: wat de bron zelf gebruikt. */
    externalId: text('external_id').notNull(),
    /** Via welk Google-account we erbij kunnen. Leeg: via het serviceaccount (oude manier). */
    googleConnectionId: uuid('google_connection_id').references(() => googleConnections.id, { onDelete: 'set null' }),
    /** Via welk LinkedIn-account we erbij kunnen (alleen bij linkedin_ads). */
    linkedinConnectionId: uuid('linkedin_connection_id').references(() => linkedinConnections.id, { onDelete: 'set null' }),
    /** De naam zoals de bron hem noemt, bijvoorbeeld "Thiessen Wijnkoopers – GA4". */
    displayName: text('display_name'),
    /**
     * Alleen deze campagnes tellen mee, met id en naam zoals het platform ze
     * noemt. Leeg: het hele account. Voor klanten die adverteren via het
     * eigen advertentieaccount van James Robinson, waar meer klanten in zitten.
     */
    campaigns: jsonb('campaigns').$type<{ id: string; naam: string; account?: string }[]>(),
    /**
     * Meer advertentieaccounts die samen bij deze klant horen (LinkedIn), als
     * het er meer dan één zijn: id en naam zoals het platform ze noemt, en via
     * welke verbinding we erbij kunnen. Leeg: alleen externalId. Bij campagnes
     * staat dan per campagne bij welk account hij hoort.
     */
    accounts: jsonb('accounts').$type<{ id: string; naam: string; verbinding?: string | null }[]>(),
    active: boolean('active').notNull().default(true),
    /** Tot hoe ver terug de cijfers er al zijn. Leeg: nog niets opgehaald. */
    historyFrom: date('history_from', { mode: 'string' }),
    lastSyncedAt: timestamp('last_synced_at', { withTimezone: true }),
    lastError: text('last_error'),
    lastErrorAt: timestamp('last_error_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('analytics_connections_org_source_idx').on(t.organizationId, t.source),
    check('analytics_connection_external_id_not_empty', sql`length(trim(${t.externalId})) > 0`),
  ],
)

export const performanceDaily = pgTable(
  'performance_daily',
  {
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    day: date('day', { mode: 'string' }).notNull(),
    /** De bron zoals wij hem tonen: google_ads, meta, organisch_zoeken, direct, ... */
    bron: text('bron').notNull(),
    /** Welke koppeling deze cijfers leverde. */
    provider: analyticsSourceEnum('provider').notNull(),
    impressions: bigint('impressions', { mode: 'number' }),
    clicks: bigint('clicks', { mode: 'number' }),
    /** Bezoeken (sessies). Optelbaar over dagen, anders dan unieke bezoekers. */
    sessions: integer('sessions'),
    conversions: integer('conversions'),
    costCents: bigint('cost_cents', { mode: 'number' }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.organizationId, t.day, t.bron, t.provider] }),
    index('performance_daily_day_idx').on(t.day),
    check('performance_daily_not_negative', sql`COALESCE(${t.impressions}, 0) >= 0 AND COALESCE(${t.clicks}, 0) >= 0 AND COALESCE(${t.sessions}, 0) >= 0 AND COALESCE(${t.conversions}, 0) >= 0 AND COALESCE(${t.costCents}, 0) >= 0`),
  ],
)

/**
 * De SEO-stand per klant per dag, uit Ahrefs: hoe sterk de website staat in
 * Google, los van wat er die dag gebeurde. Dit zijn standen (zoals een
 * saldo), geen dagtotalen: je telt ze niet op over dagen, je kijkt naar de
 * laatste en vergelijkt met eerder. Daarom een eigen tabel naast
 * performance_daily. De koppeling zelf staat in analytics_connections met
 * source 'ahrefs' en het domein als external_id.
 */
export const seoDaily = pgTable(
  'seo_daily',
  {
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    day: date('day', { mode: 'string' }).notNull(),
    /** Domain Rating van Ahrefs, 0 tot 100, met één decimaal. */
    domainRating: real('domain_rating'),
    /** Aantal zoekwoorden waarop de site in de top 100 van Google staat. */
    organicKeywords: integer('organic_keywords'),
    /** Geschat aantal organische bezoeken per maand, zoals Ahrefs het die dag schatte. */
    organicTraffic: integer('organic_traffic'),
    /** Aantal unieke domeinen dat naar de site linkt. */
    referringDomains: integer('referring_domains'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.organizationId, t.day] }),
    index('seo_daily_day_idx').on(t.day),
    check(
      'seo_daily_not_negative',
      sql`COALESCE(${t.domainRating}, 0) >= 0 AND COALESCE(${t.organicKeywords}, 0) >= 0 AND COALESCE(${t.organicTraffic}, 0) >= 0 AND COALESCE(${t.referringDomains}, 0) >= 0`,
    ),
  ],
)

export type SeoDag = typeof seoDaily.$inferSelect

/**
 * Google Bedrijfsprofiel (het blok op Maps en in de zoekresultaten) per
 * klant per dag: hoe vaak het profiel gezien is en wat mensen erop deden.
 * Dagtotalen, maar van een ander soort dan websitebezoeken: wie belt of een
 * route opvraagt, komt nooit op de website. Daarom een eigen tabel. De
 * koppeling staat in analytics_connections met source 'google_business' en
 * het locatienummer als external_id.
 */
export const businessProfileDaily = pgTable(
  'business_profile_daily',
  {
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    day: date('day', { mode: 'string' }).notNull(),
    /** Weergaven op Google Maps (desktop en mobiel samen). */
    impressionsMaps: integer('impressions_maps'),
    /** Weergaven in de zoekresultaten van Google (desktop en mobiel samen). */
    impressionsSearch: integer('impressions_search'),
    websiteClicks: integer('website_clicks'),
    callClicks: integer('call_clicks'),
    directionRequests: integer('direction_requests'),
    messagingClicks: integer('messaging_clicks'),
    /** Reserveringen via Reserve with Google. */
    bookings: integer('bookings'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.organizationId, t.day] }),
    index('business_profile_daily_day_idx').on(t.day),
    check(
      'business_profile_daily_not_negative',
      sql`COALESCE(${t.impressionsMaps}, 0) >= 0 AND COALESCE(${t.impressionsSearch}, 0) >= 0 AND COALESCE(${t.websiteClicks}, 0) >= 0 AND COALESCE(${t.callClicks}, 0) >= 0 AND COALESCE(${t.directionRequests}, 0) >= 0 AND COALESCE(${t.messagingClicks}, 0) >= 0 AND COALESCE(${t.bookings}, 0) >= 0`,
    ),
  ],
)

export type BedrijfsprofielDag = typeof businessProfileDaily.$inferSelect

/**
 * Acties bij de rapportage: wat de marketingmanager per klant per maand
 * aanvinkt uit de knoppen van de analyse. Alleen wat hier staat, ziet de
 * klant onder "Waar we aan werken". Niets komt automatisch bij de klant.
 */
export const reportActions = pgTable(
  'report_actions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    /** De maand van de rapportage, JJJJ-MM. */
    month: text('month').notNull(),
    /** De bevinding waar de actie bij hoort, bijv. doorklik:google_ads. */
    findingCode: text('finding_code').notNull(),
    /** De titel van de bevinding op het moment van aanvinken; de analyse kan later anders uitvallen. */
    findingTitle: text('finding_title').notNull(),
    action: text('action').notNull(),
    /** Wie het doet: wij, jullie (de klant), of het kost extra budget. */
    owner: text('owner').notNull(),
    status: text('status').notNull().default('gepland'),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('report_actions_uniek_idx').on(t.organizationId, t.month, t.findingCode, t.action),
    index('report_actions_org_month_idx').on(t.organizationId, t.month),
    check('report_actions_month_format', sql`${t.month} ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`),
    check('report_actions_owner_valid', sql`${t.owner} IN ('wij', 'jullie', 'kost_geld')`),
    check('report_actions_status_valid', sql`${t.status} IN ('gepland', 'bezig', 'klaar')`),
    check('report_actions_action_not_empty', sql`length(trim(${t.action})) > 0`),
  ],
)

export type ReportAction = typeof reportActions.$inferSelect

/**
 * Dossiers van de voorstelgenerator: alles wat in de generator is ingevuld,
 * van bedrijfsgegevens tot de offerte, als één document. De id is een
 * leesbare sleutel uit de handelsnaam, zoals de generator hem maakt.
 */
export const proposals = pgTable(
  'proposals',
  {
    id: text('id').primaryKey(),
    naam: text('naam').notNull(),
    bedrijfsnaam: text('bedrijfsnaam'),
    plaats: text('plaats'),
    /** Gekoppeld bedrijf, zodra het voorstel aan een klant of prospect hangt. */
    organizationId: uuid('organization_id').references(() => organizations.id, { onDelete: 'set null' }),
    /** De volledige staat van de generator. */
    staat: jsonb('staat').notNull(),
    updatedByUserId: uuid('updated_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('proposals_updated_idx').on(t.updatedAt),
    check('proposals_id_format', sql`${t.id} ~ '^[a-z0-9][a-z0-9-]{0,80}$'`),
    check('proposals_naam_not_empty', sql`length(trim(${t.naam})) > 0`),
  ],
)

export type Proposal = typeof proposals.$inferSelect

/** Gedeelde instellingen van de generator, zoals de eigen subdoelen. */
export const proposalSettings = pgTable('proposal_settings', {
  key: text('key').primaryKey(),
  data: jsonb('data').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

export type AnalyticsConnection = typeof analyticsConnections.$inferSelect
export type PerformanceDag = typeof performanceDaily.$inferSelect

/* -------------------------------------------------------------------------
   De uitingen-check.

   Elke uiting (post, advertentie, nieuwsbrief, flyer, poster) gaat langs de
   AI voordat de klant hem ziet. De check toetst op wat we afspraken: de
   algemene regels van James Robinson, de afspraken per klant, de tone of
   voice, de doelgroep, spelling en grammatica, de huisstijl en of de uiting
   klopt met de landingspagina.

   Drie soorten kennis, elk op hun eigen plek:
   - check_regels: wat voor elke klant geldt, beheerd door een beheerder;
   - klant_afspraken: maatwerk per klant, eventueel alleen voor één merk,
     doelgroep, kanaal of soort uiting;
   - klant_merken: een klant met meer dan één merk (Van Oys en Create), zodat
     de check weet welk logo op welke uiting hoort.
   ------------------------------------------------------------------------- */

export const checkCategorieEnum = pgEnum('check_categorie', [
  'merk', // logo, welk merk, sjabloon
  'afspraak', // maatwerk dat we met de klant afspraken
  'toon', // tone of voice
  'doelgroep', // de juiste groep, op de juiste manier aangesproken
  'taal', // spelling en grammatica
  'feiten', // prijzen, data, aanbod, en of het klopt met de landingspagina
  'huisstijl', // kleuren, typografie, opmaak
  'overig',
])

export const checkStatusEnum = pgEnum('check_status', [
  'wacht', // aangemaakt, de achtergrondfunctie moet hem nog oppakken
  'bezig', // de AI is aan het werk
  'klaar',
  'fout',
])

export const checkOordeelEnum = pgEnum('check_oordeel', ['groen', 'oranje', 'rood'])

/** Wat voor elke klant geldt. Geen klant erbij: dit zijn onze eigen regels. */
export const checkRegels = pgTable(
  'check_regels',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    titel: text('titel').notNull(),
    tekst: text('tekst').notNull(),
    categorie: checkCategorieEnum('categorie').notNull().default('overig'),
    actief: boolean('actief').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    updatedByUserId: uuid('updated_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  },
  (t) => [
    check('check_regel_titel_not_empty', sql`length(trim(${t.titel})) > 0`),
    check('check_regel_tekst_not_empty', sql`length(trim(${t.tekst})) > 0`),
  ],
)

/** De merken van één klant, als dat er meer dan één is. */
export const klantMerken = pgTable(
  'klant_merken',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    naam: text('naam').notNull(),
    /** Waar dit merk voor staat en wanneer het op een uiting hoort. */
    omschrijving: text('omschrijving'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('klant_merken_org_naam_idx').on(t.organizationId, sql`lower(${t.naam})`),
    check('klant_merk_naam_not_empty', sql`length(trim(${t.naam})) > 0`),
  ],
)

/**
 * Maatwerk per klant. Zonder merk, doelgroep, kanaal of soort geldt een
 * afspraak voor elke uiting van de klant; met, alleen daarvoor.
 */
export const klantAfspraken = pgTable(
  'klant_afspraken',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    tekst: text('tekst').notNull(),
    categorie: checkCategorieEnum('categorie').notNull().default('afspraak'),
    merkId: uuid('merk_id').references(() => klantMerken.id, { onDelete: 'cascade' }),
    doelgroepId: uuid('doelgroep_id').references(() => organizationAudiences.id, { onDelete: 'cascade' }),
    /** Bijvoorbeeld Instagram, Google Ads, nieuwsbrief. Vrije tekst. */
    kanaal: text('kanaal'),
    /** Soort uiting: post, advertentie, nieuwsbrief, ... */
    soort: text('soort'),
    actief: boolean('actief').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  },
  (t) => [
    index('klant_afspraken_org_idx').on(t.organizationId),
    check('klant_afspraak_tekst_not_empty', sql`length(trim(${t.tekst})) > 0`),
  ],
)

export type CheckBestand = { naam: string; type: string; sleutel: string; bytes: number }

/** Eén check van één versie van een uiting. Een nieuwe versie is een nieuwe rij, met de vorige erbij. */
export const uitingChecks = pgTable(
  'uiting_checks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    titel: text('titel').notNull(),
    /** post, advertentie, story, nieuwsbrief, flyer, poster, banner, landingspagina, overig. */
    soort: text('soort').notNull(),
    kanaal: text('kanaal'),
    /** Van welk merk de inhoud is. Leeg: het hoofdmerk. */
    merkId: uuid('merk_id').references(() => klantMerken.id, { onDelete: 'set null' }),
    /** Op het kanaal van welk merk de uiting verschijnt. Leeg: het hoofdmerk. */
    kanaalMerkId: uuid('kanaal_merk_id').references(() => klantMerken.id, { onDelete: 'set null' }),
    doelgroepId: uuid('doelgroep_id').references(() => organizationAudiences.id, { onDelete: 'set null' }),
    campaignId: uuid('campaign_id').references(() => campaigns.id, { onDelete: 'set null' }),
    /** Wat de uiting moet doen: tickets verkopen, aanmeldingen, reserveringen. */
    doel: text('doel'),
    /** De tekst bij de uiting: caption, advertentietekst, onderwerpregel. */
    tekst: text('tekst'),
    /** De uiting zelf als link: een afbeelding, een webversie van een nieuwsbrief. */
    uitingUrl: text('uiting_url'),
    /** De landingspagina waar de uiting naartoe linkt. */
    lpUrl: text('lp_url'),
    /** Wat de check verder moet weten, voor deze ene uiting. */
    toelichting: text('toelichting'),
    bestanden: jsonb('bestanden').$type<CheckBestand[]>().notNull().default(sql`'[]'::jsonb`),
    versie: integer('versie').notNull().default(1),
    vorigeCheckId: uuid('vorige_check_id').references((): AnyPgColumn => uitingChecks.id, { onDelete: 'set null' }),

    status: checkStatusEnum('status').notNull().default('wacht'),
    oordeel: checkOordeelEnum('oordeel'),
    /** De bevindingen van de AI; de vorm staat in src/lib/uitingen-check.ts. */
    uitkomst: jsonb('uitkomst'),
    fout: text('fout'),
    invoerTokens: integer('invoer_tokens'),
    uitvoerTokens: integer('uitvoer_tokens'),
    gestartOp: timestamp('gestart_op', { withTimezone: true }),
    klaarOp: timestamp('klaar_op', { withTimezone: true }),

    /* --- De poort naar de klant --- */
    vrijgegevenOp: timestamp('vrijgegeven_op', { withTimezone: true }),
    vrijgegevenDoorUserId: uuid('vrijgegeven_door_user_id').references(() => users.id, { onDelete: 'set null' }),
    /** Verplicht als het oordeel niet groen is: waarom het toch naar de klant mag. */
    vrijgaveReden: text('vrijgave_reden'),

    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  },
  (t) => [
    index('uiting_checks_org_idx').on(t.organizationId, t.createdAt),
    index('uiting_checks_created_idx').on(t.createdAt),
    check('uiting_check_titel_not_empty', sql`length(trim(${t.titel})) > 0`),
    check(
      'uiting_check_heeft_uiting',
      sql`length(trim(coalesce(${t.tekst}, ''))) > 0 OR ${t.uitingUrl} IS NOT NULL OR jsonb_array_length(${t.bestanden}) > 0`,
    ),
    check('uiting_check_vrijgave_na_check', sql`${t.vrijgegevenOp} IS NULL OR ${t.status} = 'klaar'`),
  ],
)

export type CheckRegel = typeof checkRegels.$inferSelect
export type KlantMerk = typeof klantMerken.$inferSelect
export type KlantAfspraak = typeof klantAfspraken.$inferSelect
export type UitingCheck = typeof uitingChecks.$inferSelect

/* -------------------------------------------------------------------------
   Partneraanvragen.

   Een klant (of wijzelf) vraagt iets dat een partner maakt: een video, een
   fotoshoot, een animatie. Het portaal legt de vraag naast de partners met
   dat specialisme, rekent per partner uit wat het kost op basis van de
   vaste prijsafspraken (partner_pakketten), en stuurt de gekozen partners
   een uitvraag met een link. Wat zij antwoorden, bevestigen of passen we
   aan; daarna wordt het met één klik een offerte.

   Het werk van de partner gaat één-op-één door naar de klant: geen opslag.
   Ons eigen werk (acquisitie, briefing, uitwerking) staat er apart op, per
   aanvraag aan of uit te zetten.
   ------------------------------------------------------------------------- */

/** Een vaste prijsafspraak met een partner: een pakket of een los tarief. */
export const partnerPakketten = pgTable(
  'partner_pakketten',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    partnerId: uuid('partner_id')
      .notNull()
      .references(() => partners.id, { onDelete: 'cascade' }),
    specialisme: text('specialisme').notNull(),
    naam: text('naam').notNull(),
    /** Wat erin zit: uren op locatie, montage, aantal eindproducten, formaten, reiskosten. */
    omschrijving: text('omschrijving'),
    prijsCents: integer('prijs_cents').notNull(),
    /** opdracht, dagdeel, dag, uur of stuk. */
    eenheid: text('eenheid').notNull().default('opdracht'),
    /** Tot wanneer deze prijs is afgesproken. Leeg: geen einddatum. */
    geldigTot: date('geldig_tot', { mode: 'string' }),
    actief: boolean('actief').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('partner_pakketten_partner_idx').on(t.partnerId),
    check('partner_pakket_naam_not_empty', sql`length(trim(${t.naam})) > 0`),
    check('partner_pakket_prijs_positive', sql`${t.prijsCents} > 0`),
    check('partner_pakket_eenheid_geldig', sql`${t.eenheid} IN ('opdracht', 'dagdeel', 'dag', 'uur', 'stuk')`),
  ],
)

/**
 * Ons eigen werk bij een partneropdracht, als sjabloon: elke nieuwe aanvraag
 * krijgt deze regels, met "standaard aan" al aangevinkt.
 */
export const partnerWerkSjablonen = pgTable(
  'partner_werk_sjablonen',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    naam: text('naam').notNull(),
    omschrijving: text('omschrijving'),
    /** In honderdsten: 150 is anderhalf uur. */
    urenHonderdsten: integer('uren_honderdsten').notNull(),
    uurtariefCents: integer('uurtarief_cents').notNull(),
    standaardAan: boolean('standaard_aan').notNull().default(false),
    volgorde: integer('volgorde').notNull().default(0),
    actief: boolean('actief').notNull().default(true),
  },
  (t) => [
    check('partner_werk_sjabloon_naam_not_empty', sql`length(trim(${t.naam})) > 0`),
    check('partner_werk_sjabloon_uren_positive', sql`${t.urenHonderdsten} > 0`),
    check('partner_werk_sjabloon_tarief_positive', sql`${t.uurtariefCents} > 0`),
  ],
)

export const partnerAanvragen = pgTable(
  'partner_aanvragen',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    titel: text('titel').notNull(),
    specialisme: text('specialisme').notNull(),
    /** De concrete vraag: wat, waarvoor, welke stijl. Gaat letterlijk naar de partner. */
    vraag: text('vraag').notNull(),
    /** De branche waarvoor het is; standaard die van de klant. Telt mee in de match. */
    branche: text('branche'),
    voorkeursdatum: date('voorkeursdatum', { mode: 'string' }),
    datumToelichting: text('datum_toelichting'),
    locatie: text('locatie'),
    /** De omvang, om pakketten per dagdeel of per stuk mee te rekenen. */
    dagdelen: integer('dagdelen'),
    stuks: integer('stuks'),
    /** open: in voorbereiding of uitgevraagd. voorstel: er is een offerte. geannuleerd: gaat niet door. */
    status: text('status').notNull().default('open'),
    quoteId: uuid('quote_id').references(() => quotes.id, { onDelete: 'set null' }),
    notities: text('notities'),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('partner_aanvragen_org_idx').on(t.organizationId),
    index('partner_aanvragen_created_idx').on(t.createdAt),
    check('partner_aanvraag_titel_not_empty', sql`length(trim(${t.titel})) > 0`),
    check('partner_aanvraag_vraag_not_empty', sql`length(trim(${t.vraag})) > 0`),
    check('partner_aanvraag_status_geldig', sql`${t.status} IN ('open', 'voorstel', 'geannuleerd')`),
    check('partner_aanvraag_omvang_positive', sql`(${t.dagdelen} IS NULL OR ${t.dagdelen} > 0) AND (${t.stuks} IS NULL OR ${t.stuks} > 0)`),
  ],
)

/** Ons eigen werk op één aanvraag: overgenomen uit de sjablonen, per regel aan of uit. */
export const partnerAanvraagWerk = pgTable(
  'partner_aanvraag_werk',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    aanvraagId: uuid('aanvraag_id')
      .notNull()
      .references(() => partnerAanvragen.id, { onDelete: 'cascade' }),
    naam: text('naam').notNull(),
    omschrijving: text('omschrijving'),
    urenHonderdsten: integer('uren_honderdsten').notNull(),
    uurtariefCents: integer('uurtarief_cents').notNull(),
    aan: boolean('aan').notNull().default(false),
    volgorde: integer('volgorde').notNull().default(0),
  },
  (t) => [
    index('partner_aanvraag_werk_idx').on(t.aanvraagId),
    check('partner_aanvraag_werk_naam_not_empty', sql`length(trim(${t.naam})) > 0`),
    check('partner_aanvraag_werk_uren_positive', sql`${t.urenHonderdsten} > 0`),
    check('partner_aanvraag_werk_tarief_positive', sql`${t.uurtariefCents} > 0`),
  ],
)

/** Eén uitvraag aan één partner: wat wij vroegen, wat de partner antwoordde, wat wij bevestigden. */
export const partnerUitvragen = pgTable(
  'partner_uitvragen',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    aanvraagId: uuid('aanvraag_id')
      .notNull()
      .references(() => partnerAanvragen.id, { onDelete: 'cascade' }),
    partnerId: uuid('partner_id')
      .notNull()
      .references(() => partners.id, { onDelete: 'cascade' }),
    /** Het pakket dat wij voorstelden, en de prijs zoals wij hem uitrekenden. */
    pakketId: uuid('pakket_id').references(() => partnerPakketten.id, { onDelete: 'set null' }),
    indicatieCents: integer('indicatie_cents'),
    /** verstuurd, beantwoord, bevestigd of afgewezen. */
    status: text('status').notNull().default('verstuurd'),
    /** Versie van de link: ophogen maakt een eerder verstuurde link ongeldig. Het token staat niet in de database. */
    linkVersie: integer('link_versie').notNull().default(1),
    verstuurdOp: timestamp('verstuurd_op', { withTimezone: true }).notNull().defaultNow(),
    /** Lukte het mailen niet, dan staat hier waarom; de link kun je dan zelf delen. */
    mailFout: text('mail_fout'),
    /** Met de hand ingevoerd (telefoon, mail, eigen offerte), zonder uitvraag via de link. */
    handmatig: boolean('handmatig').notNull().default(false),
    /** De offerte van de partner als bestand (pdf of afbeelding), in de bestandsopslag. */
    offerteNaam: text('offerte_naam'),
    offerteType: text('offerte_type'),
    offerteSleutel: text('offerte_sleutel'),

    /* --- Het antwoord van de partner --- */
    beschikbaar: boolean('beschikbaar'),
    andereDatum: text('andere_datum'),
    /** Het pakket dat volgens de partner past. Leeg met een prijs: past in geen pakket. */
    antwoordPakketId: uuid('antwoord_pakket_id').references(() => partnerPakketten.id, { onDelete: 'set null' }),
    antwoordPrijsCents: integer('antwoord_prijs_cents'),
    antwoordOpmerking: text('antwoord_opmerking'),
    beantwoordOp: timestamp('beantwoord_op', { withTimezone: true }),

    /* --- Onze bevestiging --- */
    /** De inkoopprijs die we bevestigen, en die één-op-één op de offerte komt. */
    prijsCents: integer('prijs_cents'),
    bevestigdOp: timestamp('bevestigd_op', { withTimezone: true }),
    bevestigdDoorUserId: uuid('bevestigd_door_user_id').references(() => users.id, { onDelete: 'set null' }),

    /* --- Na de opdracht --- */
    beoordeling: integer('beoordeling'),
    beoordelingNotitie: text('beoordeling_notitie'),

    createdByUserId: uuid('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  },
  (t) => [
    uniqueIndex('partner_uitvragen_paar_idx').on(t.aanvraagId, t.partnerId),
    index('partner_uitvragen_partner_idx').on(t.partnerId),
    check('partner_uitvraag_status_geldig', sql`${t.status} IN ('verstuurd', 'beantwoord', 'bevestigd', 'afgewezen')`),
    check('partner_uitvraag_prijzen_positive', sql`(${t.antwoordPrijsCents} IS NULL OR ${t.antwoordPrijsCents} > 0) AND (${t.prijsCents} IS NULL OR ${t.prijsCents} > 0)`),
    check('partner_uitvraag_beoordeling_geldig', sql`${t.beoordeling} IS NULL OR ${t.beoordeling} BETWEEN 1 AND 5`),
    check('partner_uitvraag_bevestigd_met_prijs', sql`${t.status} <> 'bevestigd' OR ${t.prijsCents} IS NOT NULL`),
  ],
)

export type PartnerPakket = typeof partnerPakketten.$inferSelect
export type PartnerWerkSjabloon = typeof partnerWerkSjablonen.$inferSelect
export type PartnerAanvraag = typeof partnerAanvragen.$inferSelect
export type PartnerAanvraagWerk = typeof partnerAanvraagWerk.$inferSelect
export type PartnerUitvraag = typeof partnerUitvragen.$inferSelect

/* =========================================================================
   AI-vindbaarheid

   Of een AI-assistent (ChatGPT, Gemini, Claude, Google) een bedrijf noemt,
   verschilt per vraag, per gebruiker en per dag. Eén losse vraag zegt dus
   weinig; dezelfde vragen, op dezelfde manier, elke maand opnieuw, laten de
   lijn zien. Daarom: een vaste set vragen per bedrijf, en per maand per
   platform drie metingen per vraag.

   Een vraag wijzig je niet; je archiveert hem en voegt een nieuwe toe.
   Anders is de lijn van die vraag kapot.
   ========================================================================= */

export const aiPlatformEnum = pgEnum('ai_platform', ['chatgpt', 'gemini', 'claude', 'google'])
/** Handmatig: iemand plakte het antwoord uit de app. Automatisch: via de API, zonder account of geheugen. */
export const aiMeetwijzeEnum = pgEnum('ai_meetwijze', ['handmatig', 'automatisch'])

export const aiMeetsets = pgTable(
  'ai_meetsets',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** Het bedrijf dat we meten. Leeg: James Robinson zelf. */
    organizationId: uuid('organization_id').references(() => organizations.id, { onDelete: 'cascade' }),
    naam: text('naam').notNull(),
    /** Hoe het bedrijf in een antwoord kan heten: naam, handelsnaam, domein. */
    merknamen: jsonb('merknamen').$type<string[]>().notNull().default([]),
    /** Concurrenten die we in de antwoorden willen herkennen. */
    concurrenten: jsonb('concurrenten').$type<string[]>().notNull().default([]),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('ai_meetsets_org_idx').on(t.organizationId),
    check('ai_meetset_naam_not_empty', sql`length(trim(${t.naam})) > 0`),
  ],
)

export const aiVragen = pgTable(
  'ai_vragen',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    setId: uuid('set_id')
      .notNull()
      .references(() => aiMeetsets.id, { onDelete: 'cascade' }),
    tekst: text('tekst').notNull(),
    volgorde: integer('volgorde').notNull().default(0),
    /** Gearchiveerd: telt niet meer mee voor nieuwe metingen, de oude blijven zichtbaar. */
    gearchiveerdOp: timestamp('gearchiveerd_op', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('ai_vragen_set_idx').on(t.setId),
    check('ai_vraag_tekst_not_empty', sql`length(trim(${t.tekst})) > 0`),
  ],
)

export const aiMetingen = pgTable(
  'ai_metingen',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    vraagId: uuid('vraag_id')
      .notNull()
      .references(() => aiVragen.id, { onDelete: 'cascade' }),
    /** De eerste dag van de maand waarvoor gemeten is. */
    periode: date('periode').notNull(),
    platform: aiPlatformEnum('platform').notNull(),
    meetwijze: aiMeetwijzeEnum('meetwijze').notNull(),
    /** Eerste, tweede of derde keer dezelfde vraag, in een nieuw gesprek. */
    herhaling: integer('herhaling').notNull(),
    antwoord: text('antwoord').notNull(),
    genoemd: boolean('genoemd').notNull(),
    /** Op welke plek we in een lijst staan; leeg als we niet genoemd zijn of er geen lijst is. */
    plek: integer('plek'),
    /** Welke concurrenten uit de set in het antwoord stonden. */
    concurrenten: jsonb('concurrenten').$type<string[]>().notNull().default([]),
    /** Domeinen die het antwoord als bron noemt. */
    bronnen: jsonb('bronnen').$type<string[]>().notNull().default([]),
    /** Met de hand gecorrigeerd: dan rekent de herkenning het niet opnieuw uit. */
    gecorrigeerd: boolean('gecorrigeerd').notNull().default(false),
    doorUserId: uuid('door_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('ai_metingen_uniek_idx').on(t.vraagId, t.periode, t.platform, t.meetwijze, t.herhaling),
    index('ai_metingen_periode_idx').on(t.periode),
    check('ai_meting_herhaling_geldig', sql`${t.herhaling} BETWEEN 1 AND 3`),
    check('ai_meting_plek_geldig', sql`${t.plek} IS NULL OR ${t.plek} >= 1`),
    check('ai_meting_antwoord_not_empty', sql`length(trim(${t.antwoord})) > 0`),
    check('ai_meting_periode_eerste', sql`extract(day from ${t.periode}) = 1`),
  ],
)

export type AiMeetset = typeof aiMeetsets.$inferSelect
export type AiVraag = typeof aiVragen.$inferSelect
export type AiMeting = typeof aiMetingen.$inferSelect

/* =========================================================================
   Marketing → Website: de eigen marketingcontent van James Robinson.

   Het portaal is de redactionele bron; WordPress blijft de plek waar het
   gepubliceerd wordt, met de hand. Registers (onderwerpen, branches,
   Engine-onderdelen, referentieklanten) staan centraal; een pagina hangt aan
   een onderwerp, een branche of allebei. Een lege cel in de matrix is geen
   record: een combinatie bestaat pas als iemand hem plant of bewust begint.
   ========================================================================= */

export const mktSubjectTypeEnum = pgEnum('mkt_subject_type', ['service', 'package', 'objective', 'engine', 'general_page'])
export const mktLifecycleEnum = pgEnum('mkt_lifecycle', ['active', 'archived'])
export const mktEngineGroupEnum = pgEnum('mkt_engine_group', ['direction', 'core_driver', 'fuel', 'booster', 'optimiser', 'intelligence', 'infrastructure'])
export const mktActivationEnum = pgEnum('mkt_activation', ['always', 'optional', 'off', 'undecided'])
/**
 * page, case, review, faq en insight zijn de soorten van het eerste model (pagina's in WordPress).
 * De rest komt uit het contentmodel van fase 0 (2 december 2026): dezelfde sleutels als de site.
 */
export const mktContentKindEnum = pgEnum('mkt_content_kind', [
  'page',
  'case',
  'review',
  'faq',
  'insight',
  'pagina',
  'dienst',
  'microdienst',
  'kennisbank',
  'branche',
  'tool',
  'klant',
  'teamlid',
  'event',
  'accreditatie',
  'partner',
  'nieuws',
])
/** De taal van een versie. Nederlands is de bron; de rest zijn vertalingen daarvan. */
export const mktLanguageEnum = pgEnum('mkt_language', ['nl', 'li', 'de', 'en'])
export const mktWorkflowEnum = pgEnum('mkt_workflow', ['draft', 'in_review', 'approved', 'archived'])
export const mktPublicationEnum = pgEnum('mkt_publication', ['unpublished', 'published', 'withdrawn'])
export const mktBlockModeEnum = pgEnum('mkt_block_mode', ['override', 'inherit', 'hidden'])
export const mktApplicabilityEnum = pgEnum('mkt_applicability', ['planned', 'not_relevant', 'deferred'])
export const mktPermissionEnum = pgEnum('mkt_permission', ['unknown', 'granted', 'denied'])
export const mktRevisionKindEnum = pgEnum('mkt_revision_kind', ['concept', 'review', 'approved', 'published', 'archived'])

export const marketingSubjects = pgTable(
  'marketing_subjects',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    type: mktSubjectTypeEnum('type').notNull(),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    description: text('description'),
    lifecycleStatus: mktLifecycleEnum('lifecycle_status').notNull().default('active'),
    sortOrder: integer('sort_order').notNull().default(0),
    /** Testrecord: telt niet als echte keuze van James Robinson. */
    demo: boolean('demo').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('marketing_subjects_type_slug_idx').on(t.type, t.slug),
    check('marketing_subject_name_not_empty', sql`length(trim(${t.name})) > 0`),
    check('marketing_subject_slug_format', sql`${t.slug} ~ '^[a-z0-9]+(-[a-z0-9]+)*$'`),
  ],
)

export const marketingIndustries = pgTable(
  'marketing_industries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    description: text('description'),
    priority: integer('priority').notNull().default(0),
    active: boolean('active').notNull().default(true),
    demo: boolean('demo').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('marketing_industries_slug_idx').on(t.slug),
    check('marketing_industry_name_not_empty', sql`length(trim(${t.name})) > 0`),
    check('marketing_industry_slug_format', sql`${t.slug} ~ '^[a-z0-9]+(-[a-z0-9]+)*$'`),
  ],
)

export const marketingEngineComponents = pgTable(
  'marketing_engine_components',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    group: mktEngineGroupEnum('group').notNull(),
    name: text('name').notNull(),
    description: text('description'),
    sortOrder: integer('sort_order').notNull().default(0),
    active: boolean('active').notNull().default(true),
    demo: boolean('demo').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check('marketing_engine_component_name_not_empty', sql`length(trim(${t.name})) > 0`)],
)

export const marketingPackageComponents = pgTable(
  'marketing_package_components',
  {
    packageSubjectId: uuid('package_subject_id')
      .notNull()
      .references(() => marketingSubjects.id, { onDelete: 'cascade' }),
    componentId: uuid('component_id')
      .notNull()
      .references(() => marketingEngineComponents.id, { onDelete: 'cascade' }),
    activation: mktActivationEnum('activation').notNull().default('undecided'),
    notes: text('notes'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.packageSubjectId, t.componentId], name: 'marketing_package_components_pk' })],
)

export const marketingClients = pgTable(
  'marketing_clients',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    publicDescription: text('public_description'),
    logoAssetId: uuid('logo_asset_id'),
    /** Optioneel: dezelfde klant in het CRM. Het CRM is niet de bron van de publieke tekst. */
    organizationId: uuid('organization_id').references(() => organizations.id, { onDelete: 'set null' }),
    publicPermissionStatus: mktPermissionEnum('public_permission_status').notNull().default('unknown'),
    demo: boolean('demo').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check('marketing_client_name_not_empty', sql`length(trim(${t.name})) > 0`)],
)

export const marketingClientIndustries = pgTable(
  'marketing_client_industries',
  {
    clientId: uuid('client_id')
      .notNull()
      .references(() => marketingClients.id, { onDelete: 'cascade' }),
    industryId: uuid('industry_id')
      .notNull()
      .references(() => marketingIndustries.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.clientId, t.industryId], name: 'marketing_client_industries_pk' })],
)

export const marketingContentItems = pgTable(
  'marketing_content_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** Primaire context van een pagina. Bij cases, reviews, FAQ's en insights leeg: die koppel je via de linktabellen. */
    subjectId: uuid('subject_id').references(() => marketingSubjects.id, { onDelete: 'restrict' }),
    industryId: uuid('industry_id').references(() => marketingIndustries.id, { onDelete: 'restrict' }),
    contentKind: mktContentKindEnum('content_kind').notNull(),
    title: text('title').notNull(),
    slug: text('slug'),
    ownerId: uuid('owner_id').references(() => users.id, { onDelete: 'set null' }),
    workflowStatus: mktWorkflowEnum('workflow_status').notNull().default('draft'),
    publicationStatus: mktPublicationEnum('publication_status').notNull().default('unpublished'),
    /** Een veld uit de algemene bron is gewijzigd na goedkeuring: opnieuw beoordelen. */
    needsReview: boolean('needs_review').notNull().default(false),
    targetUrl: text('target_url'),
    wordpressExternalId: text('wordpress_external_id'),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    approvedRevisionId: uuid('approved_revision_id'),
    publishedRevisionId: uuid('published_revision_id'),
    demo: boolean('demo').notNull().default(false),
    /**
     * De taal van dit item. Een vertaling is een eigen item (eigen velden,
     * workflow en goedgekeurde versie) dat naar zijn Nederlandse bron wijst.
     */
    language: mktLanguageEnum('language').notNull().default('nl'),
    translationOfId: uuid('translation_of_id').references((): AnyPgColumn => marketingContentItems.id, { onDelete: 'restrict' }),
    /** Bij een vertaling: de goedgekeurde nl-revisie waarop hij gebaseerd is. */
    sourceRevisionId: uuid('source_revision_id'),
    /** Het adres op jamesrobinson.nl, altijd het Nederlandse (zonder /li, /de of /en). */
    path: text('path'),
    /**
     * Uit de chat: de nieuwste conceptrevisie die de sync met de site maakte
     * en die nog op akkoord wacht (de oranje markering). Akkoord of
     * terugsturen maakt hem leeg.
     */
    chatRevisionId: uuid('chat_revision_id'),
    chatPendingSince: timestamp('chat_pending_since', { withTimezone: true }),
    /** De hash die de site bij de laatste sync voor dit item gaf, en wanneer. */
    syncHash: text('sync_hash'),
    syncedAt: timestamp('synced_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('marketing_content_items_updated_idx').on(t.updatedAt),
    index('marketing_content_items_path_idx').on(t.path),
    uniqueIndex('marketing_content_translation_idx')
      .on(t.translationOfId, t.language)
      .where(sql`${t.translationOfId} IS NOT NULL AND ${t.workflowStatus} <> 'archived'`),
    uniqueIndex('marketing_content_kind_slug_idx')
      .on(t.contentKind, t.slug)
      .where(sql`${t.language} = 'nl' AND ${t.path} IS NOT NULL AND ${t.workflowStatus} <> 'archived'`),
    check('marketing_content_language_source', sql`(${t.language} = 'nl') = (${t.translationOfId} IS NULL)`),
    check('marketing_content_path_format', sql`${t.path} IS NULL OR ${t.path} ~ '^/[^[:space:]]*$'`),
    check('marketing_content_path_slug', sql`${t.path} IS NULL OR ${t.slug} IS NOT NULL`),
    uniqueIndex('marketing_content_general_page_idx')
      .on(t.subjectId)
      .where(sql`${t.contentKind} = 'page' AND ${t.industryId} IS NULL AND ${t.subjectId} IS NOT NULL AND ${t.workflowStatus} <> 'archived'`),
    uniqueIndex('marketing_content_variant_page_idx')
      .on(t.subjectId, t.industryId)
      .where(sql`${t.contentKind} = 'page' AND ${t.industryId} IS NOT NULL AND ${t.subjectId} IS NOT NULL AND ${t.workflowStatus} <> 'archived'`),
    uniqueIndex('marketing_content_hub_page_idx')
      .on(t.industryId)
      .where(sql`${t.contentKind} = 'page' AND ${t.subjectId} IS NULL AND ${t.industryId} IS NOT NULL AND ${t.workflowStatus} <> 'archived'`),
    check('marketing_content_title_not_empty', sql`length(trim(${t.title})) > 0`),
    check('marketing_content_page_context', sql`${t.contentKind} <> 'page' OR ${t.subjectId} IS NOT NULL OR ${t.industryId} IS NOT NULL`),
    check('marketing_content_evidence_no_context', sql`${t.contentKind} = 'page' OR (${t.subjectId} IS NULL AND ${t.industryId} IS NULL)`),
    check('marketing_content_published_approved', sql`${t.publicationStatus} <> 'published' OR ${t.publishedRevisionId} IS NOT NULL`),
  ],
)

export const marketingContentBlocks = pgTable(
  'marketing_content_blocks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    contentItemId: uuid('content_item_id')
      .notNull()
      .references(() => marketingContentItems.id, { onDelete: 'cascade' }),
    fieldKey: text('field_key').notNull(),
    value: text('value'),
    mode: mktBlockModeEnum('mode').notNull().default('override'),
    updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('marketing_content_blocks_field_idx').on(t.contentItemId, t.fieldKey)],
)

export const marketingContentSubjectLinks = pgTable(
  'marketing_content_subject_links',
  {
    contentItemId: uuid('content_item_id')
      .notNull()
      .references(() => marketingContentItems.id, { onDelete: 'cascade' }),
    subjectId: uuid('subject_id')
      .notNull()
      .references(() => marketingSubjects.id, { onDelete: 'cascade' }),
    relationType: text('relation_type').notNull().default('relevant'),
  },
  (t) => [primaryKey({ columns: [t.contentItemId, t.subjectId], name: 'marketing_content_subject_links_pk' })],
)

export const marketingContentIndustryLinks = pgTable(
  'marketing_content_industry_links',
  {
    contentItemId: uuid('content_item_id')
      .notNull()
      .references(() => marketingContentItems.id, { onDelete: 'cascade' }),
    industryId: uuid('industry_id')
      .notNull()
      .references(() => marketingIndustries.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.contentItemId, t.industryId], name: 'marketing_content_industry_links_pk' })],
)

export const marketingContentClientLinks = pgTable(
  'marketing_content_client_links',
  {
    contentItemId: uuid('content_item_id')
      .notNull()
      .references(() => marketingContentItems.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id')
      .notNull()
      .references(() => marketingClients.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.contentItemId, t.clientId], name: 'marketing_content_client_links_pk' })],
)

export const marketingAssets = pgTable(
  'marketing_assets',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    type: text('type').notNull().default('image'),
    /** Waar het bestand staat: een link (bijvoorbeeld Kive) of een id in de afbeeldingen van het portaal. */
    storageReference: text('storage_reference').notNull(),
    altText: text('alt_text'),
    rightsStatus: mktPermissionEnum('rights_status').notNull().default('unknown'),
    description: text('description'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check('marketing_asset_reference_not_empty', sql`length(trim(${t.storageReference})) > 0`)],
)

export const marketingContentAssetLinks = pgTable(
  'marketing_content_asset_links',
  {
    contentItemId: uuid('content_item_id')
      .notNull()
      .references(() => marketingContentItems.id, { onDelete: 'cascade' }),
    assetId: uuid('asset_id')
      .notNull()
      .references(() => marketingAssets.id, { onDelete: 'cascade' }),
    role: text('role').notNull().default('beeld'),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.contentItemId, t.assetId], name: 'marketing_content_asset_links_pk' })],
)

export const marketingContentRevisions = pgTable(
  'marketing_content_revisions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    contentItemId: uuid('content_item_id')
      .notNull()
      .references(() => marketingContentItems.id, { onDelete: 'cascade' }),
    kind: mktRevisionKindEnum('kind').notNull(),
    /** Velden, effectieve tekst, context en koppelingen op dat moment. */
    snapshot: jsonb('snapshot').notNull(),
    /** De taal van deze versie (gelijk aan die van het item). */
    language: mktLanguageEnum('language').notNull().default('nl'),
    /** Bij een vertaling: de nl-revisie waarop deze versie gebaseerd is. */
    sourceRevisionId: uuid('source_revision_id'),
    authorId: uuid('author_id').references(() => users.id, { onDelete: 'set null' }),
    changeNote: text('change_note'),
    /** Wie de versie maakte: een mens in het portaal, de chat (via de sync met de site) of de import. */
    origin: text('origin').notNull().default('mens'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('marketing_content_revisions_item_idx').on(t.contentItemId, t.createdAt),
    check('marketing_content_revision_origin', sql`${t.origin} IN ('mens', 'chat', 'import')`),
  ],
)

export const marketingContentComments = pgTable(
  'marketing_content_comments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    contentItemId: uuid('content_item_id')
      .notNull()
      .references(() => marketingContentItems.id, { onDelete: 'cascade' }),
    fieldKey: text('field_key'),
    body: text('body').notNull(),
    authorId: uuid('author_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('marketing_content_comments_item_idx').on(t.contentItemId),
    check('marketing_comment_body_not_empty', sql`length(trim(${t.body})) > 0`),
  ],
)

export const marketingCoverage = pgTable(
  'marketing_coverage',
  {
    subjectId: uuid('subject_id')
      .notNull()
      .references(() => marketingSubjects.id, { onDelete: 'cascade' }),
    industryId: uuid('industry_id')
      .notNull()
      .references(() => marketingIndustries.id, { onDelete: 'cascade' }),
    applicability: mktApplicabilityEnum('applicability').notNull(),
    priority: integer('priority').notNull().default(0),
    notes: text('notes'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.subjectId, t.industryId], name: 'marketing_coverage_pk' })],
)

/**
 * Relaties tussen content (fase 0): een tool hoort bij een dienst, een case
 * bij een branche, een dienst bij een teamlid. Opgeslagen zoals de site ze
 * noemt (target_ref: een slug of een pad); target_item_id is gevuld zodra
 * het doel als item in het portaal bestaat. Alleen gekoppelde relaties gaan
 * naar de site.
 */
export const marketingContentRelations = pgTable(
  'marketing_content_relations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    contentItemId: uuid('content_item_id')
      .notNull()
      .references(() => marketingContentItems.id, { onDelete: 'cascade' }),
    /** diensten, branches, tools, teamleden of cases. */
    relation: text('relation').notNull(),
    targetRef: text('target_ref').notNull(),
    targetItemId: uuid('target_item_id').references(() => marketingContentItems.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('marketing_content_relations_idx').on(t.contentItemId, t.relation, t.targetRef),
    index('marketing_content_relations_target_idx').on(t.targetItemId),
    check('marketing_content_relation_kind', sql`${t.relation} IN ('diensten', 'branches', 'tools', 'teamleden', 'cases')`),
    check('marketing_content_relation_ref_not_empty', sql`length(trim(${t.targetRef})) > 0`),
  ],
)

/**
 * Elke sync van de site naar het portaal: wanneer, waardoor, welke versie
 * van de site, en wat hij deed. Alleen ter controle; de sync zelf leest
 * hier niets uit.
 */
export const websiteSyncRuns = pgTable(
  'website_sync_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    trigger: text('trigger').notNull(),
    version: text('version'),
    ok: boolean('ok').notNull().default(true),
    created: integer('created').notNull().default(0),
    changed: integer('changed').notNull().default(0),
    alongside: integer('alongside').notNull().default(0),
    unchanged: integer('unchanged').notNull().default(0),
    firstHash: integer('first_hash').notNull().default(0),
    skipped: integer('skipped').notNull().default(0),
    errors: integer('errors').notNull().default(0),
    /** Korte meldingen per item (fouten, overgeslagen, naast een mensenconcept). */
    messages: jsonb('messages').notNull().default([]),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
  },
  (t) => [
    index('website_sync_runs_started_idx').on(t.startedAt),
    check('website_sync_runs_trigger', sql`${t.trigger} IN ('deploy', 'cron', 'knop', 'handmatig')`),
  ],
)

export type MarketingSubject = typeof marketingSubjects.$inferSelect
export type MarketingIndustry = typeof marketingIndustries.$inferSelect
export type MarketingEngineComponent = typeof marketingEngineComponents.$inferSelect
export type MarketingContentItem = typeof marketingContentItems.$inferSelect
export type MarketingContentBlock = typeof marketingContentBlocks.$inferSelect
export type MarketingClient = typeof marketingClients.$inferSelect
export type MarketingRevision = typeof marketingContentRevisions.$inferSelect
export type MarketingContentRelation = typeof marketingContentRelations.$inferSelect

/* -------------------------------------------------------------------------
   Nalezen van jamesrobinson.nl.

   De nieuwe website heeft honderden pagina's, grotendeels met AI geschreven.
   Een pagina mag pas in Google als iemand van ons hem heeft gelezen en
   akkoord heeft gegeven. Hier staat per pagina hoe ver dat is, en in het
   logboek wie wat wanneer deed.

   De tekst zelf staat (nog) in de code van de website; dit is alleen de toets.
   Welke pagina's er zijn, meldt de website zelf (Pagina's ophalen). Een pagina
   die de site niet meer meldt, krijgt removed_at en blijft met zijn status en
   notities bewaard, zodat hij bij terugkomst niet opnieuw gelezen hoeft.
   ------------------------------------------------------------------------- */

export const websiteReviewStatusEnum = pgEnum('website_review_status', ['te_lezen', 'gelezen', 'aanpassen', 'akkoord'])

export const websitePages = pgTable(
  'website_pages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** Het pad op de site: begint met een slash, eindigt er niet op (behalve "/" zelf). */
    path: text('path').notNull(),
    title: text('title').notNull(),
    /** Soort pagina volgens de site, bijvoorbeeld Dienst, Microdienst, Kennisbank, Branche. */
    kind: text('kind'),
    /** Onderdeel van de site, bijvoorbeeld Search of Kennisbank. */
    section: text('section'),
    status: websiteReviewStatusEnum('status').notNull().default('te_lezen'),
    notes: text('notes'),
    approvedBy: uuid('approved_by').references(() => users.id, { onDelete: 'set null' }),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    /** De laatste keer dat de site deze pagina meldde. */
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
    /** Staat niet meer op de site. Telt niet mee en gaat niet naar de site als akkoord. */
    removedAt: timestamp('removed_at', { withTimezone: true }),
    /**
     * Uit de praktijk: een eigen voorbeeld of metafoor van Jim, dat de site
     * als apart blok op de pagina zet. Openbaar, in tegenstelling tot notes
     * (feedback voor de redactie, die nooit naar de site gaat). Leeg: geen blok.
     */
    practiceText: text('practice_text'),
    practiceBy: uuid('practice_by').references(() => users.id, { onDelete: 'set null' }),
    practiceUpdatedAt: timestamp('practice_updated_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('website_pages_path_idx').on(t.path),
    check('website_page_path_format', sql`${t.path} ~ '^/([^/[:space:]?#]+(/[^/[:space:]?#]+)*)?$'`),
    check('website_page_title_not_empty', sql`length(trim(${t.title})) > 0`),
    /*
     * Akkoord heeft altijd een moment; elke andere status heeft geen akkoord.
     * approved_by mag bij akkoord leeg zijn, maar alleen omdat het account van
     * wie akkoord gaf later verwijderd kan worden (ON DELETE SET NULL). De code
     * vult hem altijd, en het logboek bewaart wie het was.
     */
    check(
      'website_page_akkoord_wie_wanneer',
      sql`(${t.status} = 'akkoord' AND ${t.approvedAt} IS NOT NULL) OR (${t.status} <> 'akkoord' AND ${t.approvedBy} IS NULL AND ${t.approvedAt} IS NULL)`,
    ),
  ],
)

/** Logboek van het nalezen: append-only. Een regel wordt nooit bijgewerkt of verwijderd. */
export const websitePageEvents = pgTable(
  'website_page_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    pageId: uuid('page_id')
      .notNull()
      .references(() => websitePages.id, { onDelete: 'cascade' }),
    /** De status na deze wijziging. */
    status: websiteReviewStatusEnum('status').notNull(),
    /** De notities na deze wijziging. */
    notes: text('notes'),
    /**
     * Gevuld als deze regel over "Uit de praktijk" gaat: de nieuwe tekst, of
     * een lege tekst als het blok werd weggehaald. NULL bij een gewone
     * status- of notitieregel.
     */
    practiceText: text('practice_text'),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('website_page_events_page_idx').on(t.pageId, t.createdAt)],
)

export type WebsitePage = typeof websitePages.$inferSelect
export type WebsitePageEvent = typeof websitePageEvents.$inferSelect

/* -------------------------------------------------------------------------
   Kwaliteit van jamesrobinson.nl.

   De website rekent per inhoudspagina een kwaliteitsscore uit (0 tot 100):
   een hulpmiddel om te sorteren, gebaseerd op wat Google zegt te waarderen,
   geen oordeel van Google zelf. Het portaal haalt die op en bewaart elke
   meting, zodat het verloop te zien is. Daarnaast laat het portaal de
   lopende tekst door LanguageTool controleren op spelling en grammatica.

   Beide tabellen zijn geschiedenis: een regel wordt nooit bijgewerkt. De
   nieuwste regel per pagina is de huidige stand.
   ------------------------------------------------------------------------- */

/** Eén fout van LanguageTool, zoals het portaal hem bewaart. */
export type WebsiteSpellingFout = {
  /** De uitleg van LanguageTool, bijvoorbeeld "Mogelijke spelfout gevonden." */
  bericht: string
  /** Het stukje tekst eromheen, met waar de fout begint en hoe lang hij is. */
  context: { tekst: string; begin: number; lengte: number }
  /** Wat er fout is, letterlijk uit de tekst. */
  fragment: string
  /** De eerste voorstellen van LanguageTool (hooguit vijf). */
  voorstellen: string[]
  /** De regel van LanguageTool, bijvoorbeeld MORFOLOGIK_RULE_NL_NL. */
  regel: string
  categorie: string | null
}

export const websitePageQuality = pgTable(
  'website_page_quality',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    pageId: uuid('page_id')
      .notNull()
      .references(() => websitePages.id, { onDelete: 'cascade' }),
    score: integer('score').notNull(),
    /** Het hele object dat de site voor deze pagina gaf (aftrek, leesbaarheid, overlap, ...). */
    data: jsonb('data').$type<Record<string, unknown>>().notNull(),
    /** Wanneer de site de score berekende. Dezelfde berekening twee keer ophalen geeft geen tweede regel. */
    measuredAt: timestamp('measured_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('website_page_quality_page_idx').on(t.pageId, t.measuredAt),
    check('website_page_quality_score_range', sql`${t.score} BETWEEN 0 AND 100`),
  ],
)

export const websitePageSpelling = pgTable(
  'website_page_spelling',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    pageId: uuid('page_id')
      .notNull()
      .references(() => websitePages.id, { onDelete: 'cascade' }),
    /** De fouten die na de uitzonderingen overbleven. */
    matches: jsonb('matches').$type<WebsiteSpellingFout[]>().notNull(),
    count: integer('count').notNull(),
    checkedAt: timestamp('checked_at', { withTimezone: true }).notNull().defaultNow(),
    checkedBy: uuid('checked_by').references(() => users.id, { onDelete: 'set null' }),
  },
  (t) => [
    index('website_page_spelling_page_idx').on(t.pageId, t.checkedAt),
    check('website_page_spelling_count_not_negative', sql`${t.count} >= 0`),
  ],
)

export type WebsitePageQuality = typeof websitePageQuality.$inferSelect
export type WebsitePageSpelling = typeof websitePageSpelling.$inferSelect

/* -------------------------------------------------------------------------
   Aanvragen vanaf jamesrobinson.nl ("Past het bij ons?" en Intelligence).

   De site vraagt eerst alleen het mailadres en stuurt dat meteen door; daarna
   komen de vragen een voor een. Haakt iemand halverwege af, dan staat het
   mailadres er in elk geval. De site bepaalt de vragen: antwoorden is een
   vrij object, de stap zegt hoe ver iemand kwam.

   Wie aanvult, bewijst dat met een sleutel die alleen de site kreeg bij het
   starten. Hier staat alleen de hash van die sleutel, nooit de sleutel zelf.
   ------------------------------------------------------------------------- */

export const websiteAanvraagSoortEnum = pgEnum('website_aanvraag_soort', ['past_het', 'intelligence', 'podcast', 'productsheet'])
export const websiteAanvraagStatusEnum = pgEnum('website_aanvraag_status', ['nieuw', 'in_behandeling', 'afgehandeld', 'geen_match'])

export const websiteAanvragen = pgTable(
  'website_aanvragen',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    soort: websiteAanvraagSoortEnum('soort').notNull(),
    email: text('email').notNull(),
    /** sha256 (hex) van de sleutel waarmee de site deze aanvraag mag aanvullen. */
    sleutelHash: text('sleutel_hash').notNull(),
    /** Wat de bezoeker invulde. De sleutels bepaalt de site. */
    antwoorden: jsonb('antwoorden').$type<Record<string, unknown>>().notNull().default({}),
    /** Hoe ver iemand kwam: de hoogste stap die de site meldde. */
    stap: integer('stap').notNull().default(0),
    afgerond: boolean('afgerond').notNull().default(false),
    afgerondAt: timestamp('afgerond_at', { withTimezone: true }),
    /** Het pad op de site waar iemand begon. */
    bron: text('bron'),
    utm: jsonb('utm').$type<Record<string, string>>(),
    /** De deal die ervan gemaakt is. Leeg tot iemand op Maak een deal klikt. */
    dealId: uuid('deal_id').references(() => deals.id, { onDelete: 'set null' }),
    /** Het bedrijf waar deze aanvraag bij hoort. Bij Intelligence vanzelf gezet zodra de aanvraag af is. */
    organizationId: uuid('organization_id').references(() => organizations.id, { onDelete: 'set null' }),
    status: websiteAanvraagStatusEnum('status').notNull().default('nieuw'),
    notitie: text('notitie'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('website_aanvragen_created_idx').on(t.createdAt),
    index('website_aanvragen_email_idx').on(t.email, t.soort, t.createdAt),
    index('website_aanvragen_org_idx').on(t.organizationId),
    check('website_aanvraag_email_format', sql`${t.email} ~ '^[^[:space:]@]+@[^[:space:]@]+\\.[^[:space:]@]{2,}$' AND length(${t.email}) <= 254`),
    check('website_aanvraag_stap_valid', sql`${t.stap} >= 0 AND ${t.stap} <= 1000`),
    check('website_aanvraag_afgerond_moment', sql`${t.afgerond} = (${t.afgerondAt} IS NOT NULL)`),
  ],
)

export type WebsiteAanvraag = typeof websiteAanvragen.$inferSelect

/* -------------------------------------------------------------------------
   Uitnodigingen voor het portaal: wie wanneer een mail met een inloglink
   kreeg. Daarmee houden we het op hooguit één uitnodiging per mailadres per
   24 uur, en ziet het team wanneer de laatste ging.
   ------------------------------------------------------------------------- */

export const portaalUitnodigingen = pgTable(
  'portaal_uitnodigingen',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    email: text('email').notNull(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    aanvraagId: uuid('aanvraag_id').references(() => websiteAanvragen.id, { onDelete: 'set null' }),
    /** Wie op de knop drukte. Leeg: vanzelf, bij het afronden van de aanvraag. */
    doorUserId: uuid('door_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('portaal_uitnodigingen_email_idx').on(t.email, t.createdAt),
    index('portaal_uitnodigingen_org_idx').on(t.organizationId),
  ],
)

export type PortaalUitnodiging = typeof portaalUitnodigingen.$inferSelect

/* -------------------------------------------------------------------------
   De melding onder het hoofdmenu van jamesrobinson.nl.

   Een soort bepaalt hoe een melding eruitziet: een label (optioneel, zoals
   "Nieuw" of "Let op"), de kleur van dat label en hoeveel tekens de tekst
   mag hebben. Met een label moet de tekst op één regel passen: hooguit 45
   tekens. Zonder label hooguit 120.

   Er staat hooguit één melding tegelijk aan; de database dwingt dat af met
   een unieke index op de meldingen die aan staan. Dat een tekst binnen de
   grens van zijn soort blijft, controleert de server bij elke wijziging
   (een check kan niet in een andere tabel kijken).
   ------------------------------------------------------------------------- */

export const websiteMeldingKleurEnum = pgEnum('website_melding_kleur', ['blauw', 'rood', 'oranje', 'paars', 'groen', 'zwart'])

export const websiteMeldingSoorten = pgTable(
  'website_melding_soorten',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** Vaste naam voor de website, bijvoorbeeld "commercieel". Verandert niet meer na het aanmaken. */
    sleutel: text('sleutel').notNull(),
    naam: text('naam').notNull(),
    /** Het label voor de tekst, bijvoorbeeld "Nieuw". Leeg: geen label. */
    label: text('label'),
    kleur: websiteMeldingKleurEnum('kleur').notNull(),
    maxTekens: integer('max_tekens').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('website_melding_soorten_sleutel_idx').on(t.sleutel),
    check('website_melding_soort_sleutel_format', sql`${t.sleutel} ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(${t.sleutel}) <= 40`),
    check('website_melding_soort_naam_not_empty', sql`length(trim(${t.naam})) > 0`),
    check('website_melding_soort_label_geldig', sql`${t.label} IS NULL OR (length(trim(${t.label})) > 0 AND length(${t.label}) <= 20)`),
    check(
      'website_melding_soort_max_tekens',
      sql`${t.maxTekens} >= 1 AND ${t.maxTekens} <= 120 AND (${t.label} IS NULL OR ${t.maxTekens} <= 45)`,
    ),
  ],
)

export const websiteMeldingen = pgTable(
  'website_meldingen',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    soortId: uuid('soort_id')
      .notNull()
      .references(() => websiteMeldingSoorten.id, { onDelete: 'restrict' }),
    /** Een eigen label in plaats van dat van de soort, bijvoorbeeld "Event". Alleen bij een soort met label. */
    label: text('label'),
    tekst: text('tekst').notNull(),
    /** Een pad op de site (/intelligence) of een volledige URL. Leeg: geen link. */
    href: text('href'),
    aan: boolean('aan').notNull().default(false),
    /** Optioneel: alleen tonen vanaf en tot dit moment. */
    tonenVanaf: timestamp('tonen_vanaf', { withTimezone: true }),
    tonenTot: timestamp('tonen_tot', { withTimezone: true }),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    /** Hooguit één melding tegelijk aan. */
    uniqueIndex('website_meldingen_een_aan_idx').on(t.aan).where(sql`${t.aan}`),
    index('website_meldingen_soort_idx').on(t.soortId),
    check('website_melding_tekst_geldig', sql`length(trim(${t.tekst})) > 0 AND length(${t.tekst}) <= 120`),
    check('website_melding_label_geldig', sql`${t.label} IS NULL OR (length(trim(${t.label})) > 0 AND length(${t.label}) <= 20)`),
    check(
      'website_melding_href_geldig',
      sql`${t.href} IS NULL OR (length(${t.href}) <= 500 AND ${t.href} ~ '^(/([^/[:space:]][^[:space:]]*)?|https?://[^[:space:]]+)$')`,
    ),
    check('website_melding_tonen_volgorde', sql`${t.tonenVanaf} IS NULL OR ${t.tonenTot} IS NULL OR ${t.tonenTot} > ${t.tonenVanaf}`),
  ],
)

export type WebsiteMeldingSoort = typeof websiteMeldingSoorten.$inferSelect
export type WebsiteMelding = typeof websiteMeldingen.$inferSelect

/* ------------------------- Klantniveau en prijzen ------------------------ */

/** Het klantniveau, naar het voorbeeld van print.com. Zie src/lib/klantniveau.ts. */
export const klantNiveauEnum = pgEnum('klant_niveau', ['black_label', 'brons', 'zilver', 'goud', 'blue'])

/**
 * Het klantniveau per kalenderjaar, eenmaal berekend en dan vast. Het niveau
 * voor 2027 komt uit de omzet van 2026; zo weet een klant het hele jaar waar
 * hij staat en verschuift er niets halverwege. Blue hangt aan de omzet over
 * alle jaren samen en blijft daarna.
 */
export const klantNiveaus = pgTable(
  'klant_niveaus',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    /** Het jaar waarin het niveau geldt. */
    jaar: integer('jaar').notNull(),
    niveau: klantNiveauEnum('niveau').notNull(),
    /** Gefactureerde omzet in het jaar ervoor, zonder doorbelast advertentiebudget, in centen. */
    basisOmzetCents: bigint('basis_omzet_cents', { mode: 'number' }).notNull(),
    /** Omzet over alle jaren tot en met het jaar ervoor, in centen. */
    totaalOmzetCents: bigint('totaal_omzet_cents', { mode: 'number' }).notNull(),
    berekendOp: timestamp('berekend_op', { withTimezone: true }).notNull().defaultNow(),
    /**
     * Met de hand gezet door het team. De berekening in de nacht van 1 januari
     * en "opnieuw berekenen" laten zo'n niveau staan.
     */
    handmatig: boolean('handmatig').notNull().default(false),
    /** Waarom het niveau met de hand is gezet. */
    reden: text('reden'),
  },
  (t) => [
    check('klant_niveau_handmatig_reden', sql`NOT ${t.handmatig} OR length(trim(coalesce(${t.reden}, ''))) > 0`),
    uniqueIndex('klant_niveaus_org_jaar_idx').on(t.organizationId, t.jaar),
    check('klant_niveau_jaar_geldig', sql`${t.jaar} BETWEEN 2018 AND 2100`),
    check('klant_niveau_omzet_geldig', sql`${t.basisOmzetCents} >= 0 AND ${t.totaalOmzetCents} >= ${t.basisOmzetCents}`),
  ],
)

export type KlantNiveauRij = typeof klantNiveaus.$inferSelect

export const prijsafspraakSoortEnum = pgEnum('prijsafspraak_soort', ['vaste_korting', 'vast_uurtarief'])

/**
 * Een handmatige prijsafspraak met een klant. Gaat boven de korting van het
 * klantniveau (en de incassokorting): wie een eigen afspraak heeft, krijgt
 * die en niets erbovenop. Eén afspraak per klant; een reden is verplicht,
 * zodat over een jaar nog te zien is waarom.
 */
export const prijsafspraken = pgTable(
  'prijsafspraken',
  {
    organizationId: uuid('organization_id')
      .primaryKey()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    soort: prijsafspraakSoortEnum('soort').notNull(),
    /** Bij vaste korting: het percentage in honderdsten, dus 750 is 7,5%. */
    kortingHonderdsten: integer('korting_honderdsten'),
    /** Bij vast uurtarief: het tarief per uur in centen. */
    uurtariefCents: integer('uurtarief_cents'),
    reden: text('reden').notNull(),
    /** Tot en met deze dag. Leeg: tot we hem intrekken. */
    geldigTot: date('geldig_tot', { mode: 'string' }),
    updatedByUserId: uuid('updated_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('prijsafspraak_reden_niet_leeg', sql`length(trim(${t.reden})) > 0`),
    check(
      'prijsafspraak_compleet',
      sql`(${t.soort} = 'vaste_korting' AND ${t.kortingHonderdsten} BETWEEN 1 AND 10000 AND ${t.uurtariefCents} IS NULL)
        OR (${t.soort} = 'vast_uurtarief' AND ${t.uurtariefCents} > 0 AND ${t.kortingHonderdsten} IS NULL)`,
    ),
  ],
)

export type Prijsafspraak = typeof prijsafspraken.$inferSelect

/**
 * De niveaus zelf, aan te passen in Beheer → Klantniveaus: naam, drempel,
 * korting en de voordelen die de klant op zijn niveaupagina ziet. De
 * standaard staat in src/lib/klantniveau.ts (NIVEAUS); de migratie zet die
 * hier neer.
 */
export const klantNiveauInstellingen = pgTable(
  'klant_niveau_instellingen',
  {
    niveau: klantNiveauEnum('niveau').primaryKey(),
    naam: text('naam').notNull(),
    /** Vanaf deze jaaromzet in centen. Bij Blue: vanaf deze omzet over alle jaren. */
    vanafCents: bigint('vanaf_cents', { mode: 'number' }).notNull(),
    /** Korting op eigen werk in honderdsten van een procent (200 = 2%). */
    kortingHonderdsten: integer('korting_honderdsten').notNull(),
    /** Wat de klant op dit niveau extra krijgt, één voordeel per regel. */
    voordelen: text('voordelen').array().notNull().default(sql`ARRAY[]::text[]`),
    updatedByUserId: uuid('updated_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('klant_niveau_instelling_naam', sql`length(trim(${t.naam})) > 0`),
    check('klant_niveau_instelling_vanaf', sql`${t.vanafCents} >= 0`),
    check('klant_niveau_instelling_korting', sql`${t.kortingHonderdsten} BETWEEN 0 AND 10000`),
  ],
)

/**
 * De omzet van een klant in het lopende jaar, elke nacht bijgewerkt uit
 * Moneybird. Voor de voortgangsbalk: hoe staat de klant er nu voor ten
 * opzichte van het volgende niveau.
 */
/**
 * Een correctie op de omzet voor het klantniveau: voorgefinancierd
 * advertentiebudget dat in Moneybird niet op het grootboek Adspend staat.
 * Eén per bedrijf per jaar; het bedrag gaat van de omzet uit Moneybird af.
 */
export const omzetCorrecties = pgTable(
  'omzet_correcties',
  {
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    jaar: integer('jaar').notNull(),
    bedragCents: bigint('bedrag_cents', { mode: 'number' }).notNull(),
    reden: text('reden').notNull(),
    door: uuid('door').references(() => users.id, { onDelete: 'set null' }),
    bijgewerktOp: timestamp('bijgewerkt_op', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.organizationId, t.jaar] }),
    check('omzet_correctie_positief', sql`${t.bedragCents} > 0`),
    check('omzet_correctie_reden', sql`length(trim(${t.reden})) > 0`),
  ],
)

export const klantOmzet = pgTable(
  'klant_omzet',
  {
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    jaar: integer('jaar').notNull(),
    omzetCents: bigint('omzet_cents', { mode: 'number' }).notNull(),
    bijgewerktOp: timestamp('bijgewerkt_op', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.organizationId, t.jaar] }),
  ],
)

/**
 * Het partnervoordeel per ClickUp-taak (december 2026). In ClickUp staat de
 * brutoprijs; het portaal rekent de korting af en is leidend voor het
 * budget. De korting wordt vastgelegd zodra het portaal de taak voor het
 * eerst ziet, op de dag waarop de taak in ClickUp is aangemaakt: zo
 * verandert de geschiedenis van een klant niet als die van niveau wisselt.
 * De bedragen worden bijgewerkt als het bruto bedrag of de uren in ClickUp
 * veranderen; de percentages blijven.
 */
export const taakKortingen = pgTable(
  'taak_kortingen',
  {
    clickupTaakId: text('clickup_taak_id').primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    titel: text('titel').notNull(),
    /** Wanneer de taak in ClickUp is aangemaakt: die dag bepaalt de korting. */
    aangemaaktOp: timestamp('aangemaakt_op', { withTimezone: true }).notNull(),
    /** Wanneer de taak is afgerond (YYYY-MM-DD, Nederlandse tijd): die dag gaat hij van het budget af. */
    afgerondOp: date('afgerond_op', { mode: 'string' }),
    /** Het niveau op de dag van aanmaken; leeg voor 2027, toen er nog geen niveaus waren. */
    niveau: klantNiveauEnum('niveau'),
    niveauNaam: text('niveau_naam'),
    partnerHonderdsten: integer('partner_honderdsten').notNull().default(0),
    incassoHonderdsten: integer('incasso_honderdsten').notNull().default(0),
    /** Een prijsafspraak met vast uurtarief op de dag van aanmaken. */
    uurtariefCents: integer('uurtarief_cents'),
    /** De getrackte tijd in ClickUp, in minuten. Nodig bij een vast uurtarief. */
    minuten: integer('minuten'),
    brutoCents: bigint('bruto_cents', { mode: 'number' }).notNull(),
    partnerCents: bigint('partner_cents', { mode: 'number' }).notNull().default(0),
    incassoCents: bigint('incasso_cents', { mode: 'number' }).notNull().default(0),
    nettoCents: bigint('netto_cents', { mode: 'number' }).notNull(),
    vastgelegdOp: timestamp('vastgelegd_op', { withTimezone: true }).notNull().defaultNow(),
    bijgewerktOp: timestamp('bijgewerkt_op', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('taak_kortingen_organization_idx').on(t.organizationId, t.afgerondOp),
    index('taak_kortingen_afgerond_idx').on(t.afgerondOp),
    check('taak_korting_percentages', sql`${t.partnerHonderdsten} BETWEEN 0 AND 10000 AND ${t.incassoHonderdsten} BETWEEN 0 AND 10000`),
    check('taak_korting_som', sql`${t.nettoCents} = ${t.brutoCents} - ${t.partnerCents} - ${t.incassoCents}`),
  ],
)

/**
 * Wanneer de automatische incasso van een klant aan of uit ging. Een taak
 * krijgt de incassokorting van de dag waarop hij is aangemaakt, dus die
 * geschiedenis moet bewaard blijven.
 */
export const incassoWijzigingen = pgTable(
  'incasso_wijzigingen',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    aan: boolean('aan').notNull(),
    op: timestamp('op', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('incasso_wijzigingen_organization_idx').on(t.organizationId, t.op)],
)

/* ------------------------- Moneybird-koppelingen ------------------------- */

export const moneybirdKoppelingWijzeEnum = pgEnum('moneybird_koppeling_wijze', ['automatisch', 'handmatig'])

/**
 * Welk Moneybird-contact bij welk bedrijf in het CRM hoort. De naam in
 * Moneybird is de naam op de factuur (Bergske Event, Movere); de naam in het
 * CRM is de naam waaronder we het bedrijf kennen. Die blijven allebei.
 *
 * Eén bedrijf kan meer contacten hebben (een nieuwe BV, een tweede
 * factuuradres): de omzet van allemaal telt mee voor het klantniveau.
 * organizations.moneybird_contact_id blijft het hoofdcontact, voor de
 * abonnementen en de retainerwallet.
 *
 * Elk contact met een factuur staat hier, ook als het nog nergens bij hoort:
 * dan staat het op het koppelscherm, met een voorstel als er een is. Een
 * contact dat niet in het CRM hoort (een particulier, een eenmalige klus)
 * wordt genegeerd, met een reden, zodat het niet terugkomt.
 */
export const moneybirdKoppelingen = pgTable(
  'moneybird_koppelingen',
  {
    moneybirdContactId: text('moneybird_contact_id').primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id, { onDelete: 'set null' }),
    wijze: moneybirdKoppelingWijzeEnum('wijze'),
    gekoppeldOp: timestamp('gekoppeld_op', { withTimezone: true }),
    genegeerdReden: text('genegeerd_reden'),
    /** Een voorstel van de sync, nog niet bevestigd. */
    voorstelOrganizationId: uuid('voorstel_organization_id').references(() => organizations.id, { onDelete: 'set null' }),
    voorstelReden: text('voorstel_reden'),
    /** Voorstellen die het team heeft afgewezen: die doet de sync niet opnieuw. */
    afgewezen: uuid('afgewezen').array().notNull().default(sql`ARRAY[]::uuid[]`),
    /** Zoals het nu in Moneybird staat; de sync werkt dit bij. */
    factuurnaam: text('factuurnaam').notNull(),
    klantnummer: text('klantnummer'),
    kvk: text('kvk'),
    email: text('email'),
    adres: text('adres'),
    postcode: text('postcode'),
    plaats: text('plaats'),
    /** Omzet (eigen werk) in omzetJaar, om het belangrijkste eerst te koppelen. */
    omzetJaar: integer('omzet_jaar'),
    omzetCents: bigint('omzet_cents', { mode: 'number' }).notNull().default(0),
    laatsteFactuurOp: date('laatste_factuur_op', { mode: 'string' }),
    /** De eerste factuur ooit aan dit contact: 'klant sinds'. */
    eersteFactuurOp: date('eerste_factuur_op', { mode: 'string' }),
    bijgewerktOp: timestamp('bijgewerkt_op', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('moneybird_koppelingen_organization_idx').on(t.organizationId),
    check('moneybird_koppeling_gekoppeld_of_genegeerd', sql`${t.organizationId} IS NULL OR ${t.genegeerdReden} IS NULL`),
  ],
)
