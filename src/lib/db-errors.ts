/**
 * Drizzle wrapt fouten uit de driver, waardoor de Postgres-foutcode en de
 * naam van de geschonden constraint niet in error.message staan maar in
 * error.cause. Zonder deze module krijgt een gebruiker een kale 500 in
 * plaats van te horen wat er mis is.
 */

export type PostgresErrorInfo = {
  code: string | null
  constraint: string | null
  detail: string | null
}

/** Leest de Postgres-foutdetails uit een (mogelijk gewrapte) fout. */
export function readPostgresError(error: unknown): PostgresErrorInfo | null {
  let current: unknown = error

  // Maximaal een paar niveaus door de cause-keten lopen.
  for (let depth = 0; depth < 5 && current !== null && current !== undefined; depth++) {
    if (typeof current === 'object') {
      const candidate = current as Record<string, unknown>
      if (typeof candidate.code === 'string') {
        return {
          code: candidate.code,
          constraint:
            typeof candidate.constraint_name === 'string'
              ? candidate.constraint_name
              : typeof candidate.constraint === 'string'
                ? candidate.constraint
                : null,
          detail: typeof candidate.detail === 'string' ? candidate.detail : null,
        }
      }
      current = candidate.cause
      continue
    }
    break
  }

  return null
}

/** True als de fout een schending is van de opgegeven constraint. */
export function isConstraintViolation(error: unknown, constraint: string): boolean {
  return readPostgresError(error)?.constraint === constraint
}

/** Postgres-foutcodes die we in de app apart willen behandelen. */
export const PG_UNIQUE_VIOLATION = '23505'
export const PG_CHECK_VIOLATION = '23514'
export const PG_FOREIGN_KEY_VIOLATION = '23503'

/**
 * Zet een databasefout om naar een melding die een mens begrijpt.
 * Geeft null als het geen bekende constraint is, zodat de aanroeper de
 * fout gewoon kan doorgooien in plaats van hem te verbloemen.
 */
export function describeDbError(error: unknown): string | null {
  const info = readPostgresError(error)
  if (!info) return null

  switch (info.constraint) {
    case 'ledger_source_ref_idx':
      return 'Deze taak is al eerder afgeboekt op deze wallet.'
    case 'sign_matches_kind':
      return 'Het bedrag past niet bij het soort boeking (bijschrijving moet positief zijn, afschrijving negatief).'
    case 'amount_not_zero':
      return 'Een boeking van € 0,00 kan niet worden opgeslagen.'
    case 'only_corrections_reverse':
      return 'Alleen een correctie mag naar een eerdere boeking verwijzen.'
    case 'client_needs_org':
      return 'Een klantgebruiker moet aan een organisatie gekoppeld zijn.'
    case 'quantity_positive':
      return 'Het aantal moet groter dan nul zijn.'
    case 'service_needs_quantity_and_price':
      return 'Bij een geboekte dienst horen altijd een aantal en een tarief, zodat het bedrag na te rekenen is.'
    case 'service_price_positive':
      return 'Een dienst moet een tarief boven nul hebben.'
    case 'service_cost_not_negative':
      return 'De kostprijs kan niet negatief zijn.'
    case 'omzet_correctie_positief':
      return 'De correctie moet een bedrag boven nul zijn.'
    case 'omzet_correctie_reden':
      return 'Schrijf erbij waarom de omzet wordt gecorrigeerd.'
    case 'klant_niveau_jaar_geldig':
      return 'Kies een geldig jaar voor het klantniveau.'
    case 'klant_niveau_omzet_geldig':
      return 'De omzet voor het klantniveau klopt niet: hij kan niet negatief zijn en het totaal niet lager dan het jaar.'
    case 'klant_niveaus_org_jaar_idx':
      return 'Voor deze klant staat het niveau van dat jaar al vast.'
    case 'klant_niveau_handmatig_reden':
      return 'Schrijf erbij waarom je het niveau met de hand zet.'
    case 'klant_niveau_instelling_naam':
      return 'Geef het niveau een naam.'
    case 'klant_niveau_instelling_vanaf':
      return 'De drempel van een niveau kan niet negatief zijn.'
    case 'klant_niveau_instelling_korting':
      return 'De korting van een niveau ligt tussen 0% en 100%.'
    case 'klant_omzet_organization_id_jaar_pk':
      return 'De omzet van dit jaar staat al vast voor deze klant.'
    case 'prijsafspraak_reden_niet_leeg':
      return 'Schrijf erbij waarom deze prijsafspraak er is.'
    case 'prijsafspraak_compleet':
      return 'Een prijsafspraak is een korting tussen 0,01% en 100%, of een uurtarief boven nul.'
    case 'service_from_price_positive':
      return 'Een vanafprijs moet boven nul zijn, of leeg.'
    case 'services_code_idx':
      return 'Deze dienstcode is al in gebruik.'
    case 'invoices_subscription_period_idx':
      return 'Deze maand is voor dit abonnement al gefactureerd.'
    case 'subscription_needs_period':
      return 'Een abonnementsfactuur heeft altijd een periode nodig, en een losse factuur juist niet.'
    case 'period_format':
      return 'De periode moet de vorm JJJJ-MM hebben, bijvoorbeeld 2026-03.'
    case 'subscription_amount_positive':
      return 'Het maandbedrag van een abonnement moet boven nul zijn.'
    case 'subscription_billing_day_valid':
      return 'De facturatiedag moet tussen 1 en 28 liggen, zodat de dag in elke maand bestaat.'
    case 'subscription_vat_valid':
      return 'Het btw-percentage moet tussen 0 en 100 liggen.'
    case 'subscription_ends_after_start':
      return 'De einddatum kan niet voor de startdatum liggen.'
    case 'subscriptions_moneybird_recurring_idx':
      return 'Deze Moneybird-reeks is al gekoppeld aan een ander CRM-abonnement.'
    case 'subscriptions_clickup_idx':
      return 'Dit ClickUp-abonnement is al aan een ander abonnement gekoppeld.'
    case 'company_documents_token_idx':
      return 'Er ging iets mis bij het maken van de link. Probeer het nog eens.'
    case 'company_locations_one_main':
      return 'Er is al een hoofdvestiging. Maak die eerst gewone vestiging.'
    case 'organization_niet_in_zichzelf':
      return 'Een bedrijf kan niet in zichzelf opgaan. Kies twee verschillende bedrijven.'
    case 'taak_korting_percentages':
      return 'Een korting ligt tussen 0% en 100%.'
    case 'taak_korting_som':
      return 'Netto moet gelijk zijn aan bruto min partnervoordeel en incassovoordeel.'
    case 'moneybird_koppeling_gekoppeld_of_genegeerd':
      return 'Een Moneybird-contact is gekoppeld of genegeerd, niet allebei. Ontkoppel het eerst.'
    case 'organization_groep_niet_zichzelf':
      return 'Een bedrijf kan geen groep met zichzelf vormen. Kies een ander bedrijf.'
    case 'contact_niet_in_zichzelf':
      return 'Een contactpersoon kan niet in zichzelf opgaan. Kies twee verschillende contactpersonen.'
    case 'user_niet_in_zichzelf':
      return 'Een account kan niet in zichzelf opgaan. Kies twee verschillende accounts.'
    case 'contacts_one_primary_idx':
      return 'Deze klant heeft al een vaste contactpersoon. Maak eerst de ander niet-vast, of gebruik "Maak vaste contactpersoon".'
    case 'contacts_user_idx':
      return 'Dit inlogaccount is al aan een andere contactpersoon gekoppeld.'
    case 'org_partners_pair_idx':
      return 'Deze partner is al aan deze klant gekoppeld. Pas de bestaande koppeling aan in plaats van er een tweede te maken.'
    case 'partner_hourly_positive':
      return 'Het uurtarief van een partner moet boven nul zijn.'
    case 'partner_day_positive':
      return 'Het dagtarief van een partner moet boven nul zijn.'
    case 'partner_term_positive':
      return 'De betaaltermijn moet een positief aantal dagen zijn.'
    case 'org_partner_rate_positive':
      return 'Het afwijkende tarief moet boven nul zijn.'
    case 'quotes_number_idx':
      return 'Dit offertenummer bestaat al.'
    case 'quote_vat_valid':
      return 'Het btw-percentage moet tussen 0 en 100 liggen.'
    case 'quote_line_quantity_positive':
      return 'Het aantal op een offerteregel moet groter dan nul zijn.'
    case 'quote_line_price_sign':
      return 'Een gewone regel heeft een positief bedrag; alleen een kortingsregel is negatief.'
    case 'quote_line_cost_not_negative':
      return 'De kostprijs kan niet negatief zijn.'
    case 'partner_line_needs_partner':
      return 'Kies welke partner deze regel uitvoert, anders valt het werk buiten de partnerrapportage.'
    case 'invoices_moneybird_idx':
      return 'Deze factuur uit Moneybird is al aan een andere factuur gekoppeld.'
    case 'organizations_clickup_idx':
      return 'Dit ClickUp-bedrijf is al aan een andere klant gekoppeld.'
    case 'wallets_clickup_idx':
      return 'Dit ClickUp-abonnement is al aan een andere wallet gekoppeld.'
    case 'login_tokens_hash_idx':
      // Praktisch onbereikbaar: twee keer hetzelfde willekeurige token.
      return 'Deze inloglink kon niet worden aangemaakt. Probeer het opnieuw.'
    case 'invoices_org_number_idx':
      return 'Dit factuurnummer bestaat al voor deze klant.'
    case 'organizations_slug_idx':
      return 'Er bestaat al een klant met deze naam.'
    case 'users_email_idx':
      return 'Dit e-mailadres is al in gebruik.'

    /* --- CRM: accountmanagers, labels, verjaardagen, tijdlijn --- */
    case 'organization_owners_pair_idx':
      return 'Deze collega staat al als accountmanager op deze klant. Pas de bestaande regel aan in plaats van er een tweede te maken.'
    case 'organization_owners_primary_idx':
      return 'Er kan maar één eerste aanspreekpartner per klant zijn. Maak eerst de ander niet-primair.'
    case 'organization_tags_organization_id_tag_id_pk':
      return 'Dit label hangt al aan deze klant.'
    case 'tags_name_idx':
      return 'Dit label bestaat al. Gebruik het bestaande, anders krijg je twee halve groepen.'
    case 'organization_payment_term_positive':
      return 'De betaaltermijn moet een positief aantal dagen zijn.'
    case 'personal_record_gender_valid':
      return 'Kies bij geslacht man, vrouw of x.'
    case 'contact_niet_bij_allebei':
      return 'Een contactpersoon hoort bij een klant of bij een partner, niet bij allebei.'
    case 'contacts_one_primary_partner_idx':
      return 'Er kan maar één vaste contactpersoon per partner zijn. Maak eerst de ander niet-primair.'
    case 'contact_birthday_complete':
      return 'Vul bij een verjaardag zowel de dag als de maand in. Een dag zonder maand zegt niets; het jaar mag je weglaten.'
    case 'contact_birth_day_valid':
      return 'De dag van de verjaardag moet tussen 1 en 31 liggen.'
    case 'contact_birth_month_valid':
      return 'De maand van de verjaardag moet tussen 1 en 12 liggen.'
    case 'contact_birth_year_valid':
      return 'Het geboortejaar lijkt niet te kloppen. Laat het leeg als je het niet weet.'
    case 'subscription_discount_not_negative':
      return 'Een korting kan niet negatief zijn. Laat het veld leeg als er geen korting is.'
    case 'subscription_discount_below_amount':
      return 'De korting is net zo hoog als het budget of hoger. Dan blijft er geen factuur over.'

    /* --- Salespijplijn --- */
    case 'stage_name_not_empty':
      return 'Een fase moet een naam hebben.'
    case 'stage_probability_valid':
      return 'De kans van een fase moet tussen 0 en 100 procent liggen.'
    case 'pipeline_stages_name_idx':
      return 'Er bestaat al een fase met deze naam. Twee fases die hetzelfde heten maakt het bord onleesbaar.'
    case 'deal_title_not_empty':
      return 'Geef de deal een naam, anders weet niemand later waar het over ging.'
    case 'deal_value_not_negative':
      return 'Een dealwaarde kan niet negatief zijn. Laat het veld leeg als je het bedrag nog niet weet.'
    case 'deal_closed_matches_status':
      return 'Een open deal heeft geen sluitdatum, en een gewonnen of verloren deal juist wel. Zet de status en de datum bij elkaar goed.'
    case 'deal_lost_has_reason':
      return 'Vul in waarom deze deal verloren is. Een verloren deal zonder reden leert je niets, en aan het eind van het jaar is de vraag waarom we ze aflopen dan niet te beantwoorden.'
    case 'deal_reason_only_when_lost':
      return 'Er staat een verliesreden bij een deal die niet verloren is. Haal de reden weg, of zet de deal op verloren.'
    case 'deal_next_action_complete':
      return 'Een vervolgstap hoort een datum te hebben, en een datum hoort een vervolgstap te hebben. Vul ze allebei in, of allebei niet.'

    /* --- Personeelsdossier --- */
    case 'contract_ends_after_start':
      return 'De einddatum van het contract ligt voor de startdatum. Controleer allebei de datums.'
    case 'contract_permanent_has_no_end':
      return 'Een contract voor onbepaalde tijd heeft geen einddatum. Haal de einddatum weg, of kies bepaalde tijd.'
    case 'contract_hours_valid':
      return 'Het aantal contracturen moet boven nul liggen en onder de twintig uur per dag.'
    case 'salary_positive':
      return 'Een salaris moet boven nul liggen.'
    case 'salary_op_allowance_valid':
      return 'De OP-toeslag kan niet negatief zijn.'

    /* Het salarishuis. De meldingen leggen niet alleen uit wat er fout is
       maar ook waarom de grens er staat: hier worden contracten uit
       gerekend, en een getal dat er net naast zit valt pas op als het op
       papier staat. */
    case 'salary_house_base_positive':
      return 'De grondslag van het salarishuis moet boven nul liggen. Dat is schaal 1 trede 1 bij een fulltime dienstverband.'
    case 'salary_house_step_valid':
      return 'De verhoging per trede moet tussen 0 en 100 procent liggen. Let op dat het per trede is en niet per jaar: de tredes stapelen op elkaar.'
    case 'salary_house_pension_valid':
      return 'De OP-toeslag moet tussen 0 en 100 procent liggen.'
    case 'salary_house_holiday_valid':
      return 'De vakantietoeslag moet tussen 0 en 100 procent liggen. Wettelijk is het minimaal 8.'
    case 'salary_house_fulltime_valid':
      return 'Een fulltime werkweek moet boven nul liggen en onder de tachtig uur.'
    case 'salary_house_holiday_hours_valid':
      return 'De vakantie-uren bij fulltime moeten tussen 0 en 2000 uur per jaar liggen. Vijfentwintig dagen is 200 uur.'
    case 'salary_house_minimum_valid':
      return 'Het wettelijk minimumuurloon moet boven nul liggen. Laat het leeg als je er niet tegen wilt toetsen.'
    case 'salary_houses_date_idx':
      return 'Er staat al een salarishuis met deze ingangsdatum. Pas dat aan in plaats van er een tweede naast te zetten; anders is niet te zeggen welke geldt.'
    case 'salary_scale_name_not_empty':
      return 'Geef de schaal een naam, bijvoorbeeld Junior of Medior.'
    case 'salary_scale_order_positive':
      return 'De volgorde van een schaal begint bij 1. Die volgorde bepaalt de bedragen: elke schaal is een opslag op de vorige.'
    case 'salary_scale_multiplier_valid':
      return 'De opslag van een schaal moet boven nul liggen. Honderd procent betekent gelijk aan de schaal eronder.'
    case 'salary_scale_steps_valid':
      return 'Een schaal heeft tussen de 1 en 100 tredes.'
    case 'salary_scales_order_idx':
      return 'Er staat al een schaal op deze plek in dit salarishuis. Twee schalen op dezelfde plek maakt de bedragen onvoorspelbaar, want elke schaal rekent door op de vorige.'
    case 'salary_scales_name_idx':
      return 'Er bestaat al een schaal met deze naam in dit salarishuis.'

    /* Werving. De meldingen over de bewaartermijn leggen de reden erbij:
       dit zijn de regels die anders stilletjes worden overtreden. */
    case 'vacancy_title_not_empty':
      return 'Geef de vacature een titel, bijvoorbeeld Marketing Manager.'
    case 'vacancy_positions_valid':
      return 'Een vacature is voor minstens een plek en hoogstens honderd.'
    case 'vacancy_hours_valid':
      return 'De uren per week moeten boven nul liggen en onder de tachtig.'
    case 'vacancy_steps_ordered':
      return 'De hoogste trede moet boven de laagste liggen. Andersom betekent het iets anders dan bedoeld en dat valt op het scherm niet op.'
    case 'vacancy_steps_positive':
      return 'Een trede begint bij 1.'
    case 'vacancy_closed_after_opened':
      return 'Een vacature kan niet dicht zijn voordat hij open ging.'
    case 'candidate_name_not_empty':
      return 'Geef de kandidaat een naam.'
    case 'candidate_next_action_complete':
      return 'Een vervolgstap heeft een omschrijving en een datum. Vul ze allebei in, of laat ze allebei leeg.'
    case 'candidate_closed_matches_status':
      return 'Een afgeronde kandidaat heeft een einddatum, en een lopende niet. Zet de status op aangenomen, afgewezen of afgehaakt.'
    case 'candidate_retention_matches_closed':
      return 'Een afgeronde kandidaat heeft een bewaartermijn. Zonder die termijn blijven sollicitatiegegevens staan tot iemand er toevallig over struikelt.'
    case 'candidate_retention_after_closed':
      return 'De bewaartermijn loopt vanaf het einde van de procedure en kan daar niet voor liggen.'
    case 'candidate_hired_only_when_hired':
      return 'Alleen een aangenomen kandidaat kan aan een medewerker gekoppeld worden.'
    case 'candidate_responded_after_applied':
      return 'Er kan niet geantwoord zijn voordat er gesolliciteerd is. Controleer de sollicitatiedatum.'
    case 'candidate_document_size_reasonable':
      return 'Een bestand bij een kandidaat mag hoogstens vijf megabyte zijn.'
    case 'candidate_document_type_allowed':
      return 'Alleen PDF en Word. Geen SVG of HTML: daar kan script in zitten dat daarna in de browser van een collega draait.'

    /* Contracten. Deze meldingen leggen de wettelijke reden erbij, want dat
       is precies wat je moet weten als het formulier je tegenhoudt. */
    case 'employer_name_not_empty':
      return 'Vul de naam van de werkgever in zoals die in het contract komt.'
    case 'employer_signatories_not_empty':
      return 'Vul in wie namens de werkgever tekent.'
    case 'job_profile_title_not_empty':
      return 'Geef het functieprofiel een naam.'
    case 'job_profiles_title_idx':
      return 'Er bestaat al een functieprofiel met deze naam.'
    case 'job_profile_relation_needs_motivation':
      return 'Een relatiebeding heeft een schriftelijke motivering van het zwaarwegend bedrijfsbelang nodig. Zonder die motivering is het beding bij een tijdelijk contract nietig, en dan staat er iets in het contract wat niets voorstelt.'
    case 'job_profile_relation_months_valid':
      return 'Een relatiebeding loopt tussen de 0 en 60 maanden door.'
    case 'contract_template_name_not_empty':
      return 'Geef het sjabloon een naam.'
    case 'contract_article_title_not_empty':
      return 'Geef het artikel een kop.'
    case 'contract_article_body_not_empty':
      return 'Een artikel zonder tekst heeft geen zin.'
    case 'contract_template_articles_order_idx':
      return 'Er staat al een artikel op deze plek in dit sjabloon.'
    case 'contract_belongs_to_someone':
      return 'Een contract hoort bij een kandidaat of bij een collega. Kies er een.'
    case 'contract_probation_valid':
      return 'Een proeftijd is wettelijk hoogstens twee maanden.'
    case 'contract_no_probation_when_short':
      return 'Bij een contract van zes maanden of korter is een proeftijd niet toegestaan. Een proeftijd die er toch in staat is nietig; dan denk je er een te hebben terwijl je er geen hebt.'
    case 'contract_salary_positive':
      return 'Het brutosalaris moet boven nul liggen.'
    case 'contract_body_not_empty':
      return 'Er is geen contracttekst opgesteld.'
    case 'salary_holiday_allowance_valid':
      return 'Het vakantiegeld moet tussen 0 en 100 procent liggen. Wettelijk is het minimaal 8.'
    case 'salary_hours_valid':
      return 'Het aantal uren waarbij dit salaris hoort moet boven nul liggen en onder de twintig uur per dag.'
    case 'salary_employer_cost_valid':
      return 'De werkgeverslasten moeten tussen 0 en 200 procent liggen. Gebruikelijk is ongeveer 28.'
    case 'fee_has_no_employer_cost':
      return 'Op een management fee zitten geen werkgeverslasten en geen vakantiegeld: dat is een factuur van een eigen BV. Zet beide op nul, of kies loondienst.'
    case 'organizations_customer_number_idx':
      return 'Dit klantnummer is al in gebruik bij een andere klant. Daar hangt de koppeling met ClickUp aan, dus twee dezelfde kan niet.'
    case 'organizations_moneybird_idx':
      return 'Deze Moneybird-klant is al aan een andere klant gekoppeld.'
    case 'organization_employee_count_valid':
      return 'Het aantal medewerkers kan niet negatief zijn.'
    case 'organization_revenue_not_negative':
      return 'Een jaaromzet kan niet negatief zijn. Laat het veld leeg als je het niet weet.'
    case 'location_address_not_empty':
      return 'Vul het adres en de plaats van de vestiging in.'
    case 'company_document_kind_valid':
      return 'Dit soort bedrijfsdocument kennen we niet.'
    case 'company_document_size_reasonable':
      return 'Het bestand is leeg of groter dan 15 MB.'
    case 'location_name_not_empty':
      return 'Geef de vestiging een naam, bijvoorbeeld "Vestiging Maastricht".'
    case 'competitor_name_not_empty':
      return 'Geef de concurrent een naam.'
    case 'goal_title_not_empty':
      return 'Geef het doel een titel.'
    case 'child_name_not_empty':
      return 'Vul de naam van het kind in.'
    case 'child_birthday_complete':
      return 'Vul bij de verjaardag van een kind zowel de dag als de maand in. Het jaar mag je weglaten.'
    case 'child_birth_day_valid':
      return 'De dag van de verjaardag moet tussen 1 en 31 liggen.'
    case 'child_birth_month_valid':
      return 'De maand van de verjaardag moet tussen 1 en 12 liggen.'
    case 'image_size_reasonable':
      return 'Dit bestand is te groot. Een logo of profielfoto mag maximaal 1 MB zijn; verklein hem eerst.'
    case 'image_type_allowed':
      return 'Alleen PNG, JPEG en WebP. Geen SVG: daar kan script in zitten dat daarna in de browser van een collega draait.'
    case 'salary_records_user_date_idx':
      return 'Er staat al een salaris met deze ingangsdatum. Pas dat aan in plaats van er een tweede naast te zetten; anders is niet te zeggen welke geldt.'
    case 'dossier_subject_not_empty':
      return 'Geef de dossierregel een korte titel, anders staat er straks een lege regel in het dossier.'
    case 'asset_label_not_empty':
      return 'Geef het bedrijfsmiddel een naam, bijvoorbeeld "MacBook Pro 14, 2023".'
    case 'asset_returned_after_handout':
      return 'De datum van inleveren ligt voor de datum van uitgifte. Controleer allebei de datums.'

    /* --- Medewerkerprofiel --- */
    case 'user_birthday_complete':
      return 'Vul bij een verjaardag zowel de dag als de maand in. Een dag zonder maand zegt niets; het jaar mag je weglaten.'
    case 'user_birth_day_valid':
      return 'De dag van de verjaardag moet tussen 1 en 31 liggen.'
    case 'user_birth_month_valid':
      return 'De maand van de verjaardag moet tussen 1 en 12 liggen.'
    case 'user_contract_hours_valid':
      return 'Het aantal contracturen moet boven nul liggen en onder de twintig uur per dag. Laat het leeg als er geen vast aantal is.'
    case 'user_hourly_cost_not_negative':
      return 'Een uurkosten-bedrag kan niet negatief zijn. Laat het leeg als je het niet weet.'
    case 'user_employment_order':
      return 'De datum uit dienst ligt vóór de datum in dienst. Controleer allebei de datums.'
    case 'user_target_positive':
      return 'Een maanddoel moet boven nul liggen. Laat het leeg als er geen doel is.'
    case 'user_target_needs_manager':
      return 'Zet deze collega eerst aan als marketing manager; een maanddoel zonder klantportfolio zegt niets.'
    case 'activity_subject_not_empty':
      return 'Geef de notitie een korte titel, anders staat er straks een lege regel op de tijdlijn.'

    /* --- Campagnebriefings --- */
    case 'campaign_title_not_empty':
      return 'Geef de campagne een naam.'
    case 'campaign_units_positive':
      return 'Eenheden per conversie is een getal groter dan nul, meestal 1.'
    case 'campaign_rates_valid':
      return 'Een conversie- of doorklikratio ligt tussen 0 en 100%, en de buffer ook.'
    case 'campaign_fixed_budget':
      return 'Vul bij een vast budget een bedrag boven nul in, of kies voor een budget berekend uit het doel.'
    case 'campaign_period':
      return 'De einddatum ligt vóór de startdatum. Controleer allebei de datums.'
    case 'kpi_quantity_positive':
      return 'Het doel van een KPI is een aantal boven nul.'
    case 'kpi_price_valid':
      return 'Een prijs kan niet negatief zijn. Laat hem leeg als er geen prijs bij hoort.'
    case 'timeline_description_not_empty':
      return 'Geef de regel in de tijdlijn een omschrijving.'
    case 'channel_live_period':
      return 'De einddatum van een deliverable ligt vóór de startdatum. Controleer allebei de datums.'
    case 'candidate_note_not_empty':
      return 'Schrijf eerst iets op.'
    case 'personal_document_size_reasonable':
      return 'Een document mag hooguit 5 MB zijn. Maak een kleinere foto of scan.'
    case 'personal_document_type_allowed':
      return 'Alleen een pdf, jpg of png.'
    case 'personal_record_belongs_to_someone':
      return 'Persoonsgegevens horen bij een kandidaat of een collega.'
    case 'personal_records_candidate_uniq':
      return 'Deze kandidaat heeft al persoonsgegevens; vul die aan in plaats van nieuwe te maken.'
    case 'personal_records_user_uniq':
      return 'Deze collega heeft al persoonsgegevens; vul die aan in plaats van nieuwe te maken.'
    case 'client_forms_uitkomst_geldig':
      return 'De uitkomst van een vragenlijst is groen, oranje, later of rood.'
    case 'verwerking_bron_geldig':
      return 'Een verwerking komt van de AI of uit een import.'
    case 'verwerking_heeft_invoer':
      return 'Plak de feedback van de klant of kies een bestand.'
    case 'audience_name_not_empty':
      return 'Geef de doelgroep een naam.'
    case 'campaign_contacts_campaign_id_contact_id_pk':
      return 'Deze contactpersoon staat al bij de campagne.'
    case 'campaign_audiences_campaign_id_audience_id_pk':
      return 'Deze doelgroep staat al bij de campagne.'
    case 'campaign_ads_share_valid':
      return 'Het deel uit advertenties ligt tussen 1 en 100%. Laat het leeg als alles uit advertenties moet komen.'
    case 'campaign_specialists_campaign_id_user_id_pk':
      return 'Deze specialist staat al bij de campagne.'
    case 'client_journey_items_org_item_idx':
      return 'Deze mijlpaal staat al afgevinkt. Ververs de pagina.'
    /* --- Merkkluis --- */
    case 'brand_file_title_not_empty':
      return 'Geef het bestand een naam.'
    case 'brand_file_focus_valid':
      return 'Het focuspunt ligt buiten het beeld. Klik opnieuw in de foto.'
    case 'brand_file_bytes_positive':
      return 'Dit bestand is leeg.'
    case 'brand_files_storage_idx':
      return 'Dit bestand staat al in de opslag. Probeer het opnieuw.'
    case 'brand_color_hex_valid':
      return 'Vul een kleurcode in zoals #C4F000.'
    case 'brand_color_name_not_empty':
      return 'Geef de kleur een naam.'
    case 'brand_font_name_not_empty':
      return 'Vul de naam van het lettertype in.'
    /* --- Performance --- */
    case 'google_connections_email_idx':
      return 'Dit Google-account is al verbonden.'
    case 'analytics_connection_external_id_not_empty':
      return 'Vul het ID of adres van de bron in.'
    case 'analytics_connections_org_source_idx':
      return 'Deze bron is al gekoppeld aan deze klant. Wijzig de bestaande koppeling.'
    case 'performance_daily_not_negative':
      return 'Een bron gaf een negatief cijfer terug; die regel is overgeslagen.'
    case 'performance_daily_organization_id_day_bron_provider_pk':
      return 'Deze dagcijfers staan er al. Probeer het bijwerken opnieuw.'
    /* --- Rapportage --- */
    case 'report_actions_month_format':
      return 'De maand van de actie klopt niet. Kies een maand in de rapportage.'
    case 'report_actions_owner_valid':
      return 'Kies wie de actie uitvoert: wij, de klant, of het kost extra budget.'
    case 'report_actions_status_valid':
      return 'Kies een status: gepland, bezig of klaar.'
    case 'report_actions_action_not_empty':
      return 'Een actie zonder omschrijving kan niet.'
    case 'report_actions_uniek_idx':
      return 'Deze actie is voor deze maand al aangevinkt.'
    case 'proposals_id_format':
      return 'De sleutel van het dossier klopt niet. Sla het dossier opnieuw op.'
    case 'proposals_naam_not_empty':
      return 'Vul eerst de bedrijfsnaam in.'
    /* --- Marketing → Website --- */
    case 'marketing_subjects_type_slug_idx':
      return 'Er is al een onderwerp van deze soort met die slug. Kies een andere slug.'
    case 'marketing_subject_name_not_empty':
    case 'marketing_industry_name_not_empty':
    case 'marketing_engine_component_name_not_empty':
    case 'marketing_client_name_not_empty':
      return 'Vul een naam in.'
    case 'marketing_subject_slug_format':
    case 'marketing_industry_slug_format':
      return 'Een slug bestaat uit kleine letters, cijfers en streepjes, bijvoorbeeld google-ads.'
    case 'marketing_industries_slug_idx':
      return 'Er is al een branche met die slug.'
    case 'contact_organizations_pk':
      return 'Deze persoon hangt al aan dat bedrijf.'
    case 'marketing_package_components_pk':
      return 'Dit onderdeel staat al bij dit pakket.'
    case 'marketing_client_industries_pk':
      return 'Deze klant hangt al aan deze branche.'
    case 'marketing_content_general_page_idx':
      return 'Er is al een algemene pagina voor dit onderwerp. Open die in plaats van een tweede te maken.'
    case 'marketing_content_variant_page_idx':
      return 'Er is al een pagina voor deze combinatie van onderwerp en branche. Open die in plaats van een tweede te maken.'
    case 'marketing_content_hub_page_idx':
      return 'Er is al een branchehub voor deze branche.'
    case 'marketing_content_title_not_empty':
      return 'Geef de content een titel.'
    case 'marketing_content_page_context':
      return 'Een pagina hoort bij een onderwerp, een branche of allebei.'
    case 'marketing_content_evidence_no_context':
      return 'Een case, review, FAQ of insight koppel je via de relevantie, niet als primaire context.'
    case 'marketing_content_published_approved':
      return 'Alleen een goedgekeurde versie kan als gepubliceerd worden vastgelegd.'
    case 'marketing_content_translation_idx':
      return 'Deze taal bestaat al voor dit item. Open de bestaande vertaling.'
    case 'marketing_content_kind_slug_idx':
      return 'Er is al content van deze soort met deze slug. Kies een andere slug of open de bestaande.'
    case 'marketing_content_language_source':
      return 'Een vertaling hoort bij een Nederlandse versie; een Nederlandse versie is zelf de bron.'
    case 'marketing_content_path_format':
      return 'Het pad moet beginnen met een / en mag geen spaties bevatten.'
    case 'marketing_content_path_slug':
      return 'Content met een pad op de site heeft ook een slug nodig.'
    case 'marketing_content_relations_idx':
      return 'Die relatie bestaat al.'
    case 'marketing_content_relation_kind':
      return 'Een relatie is een dienst, branche, tool, teamlid of case.'
    case 'marketing_content_revision_origin':
      return 'Een versie komt van een mens, uit de chat of uit de import.'
    case 'website_sync_runs_trigger':
      return 'Een sync start na een deploy, elk uur, met de knop of met de hand.'
    case 'marketing_content_relation_ref_not_empty':
      return 'Een relatie zonder doel kan niet.'
    case 'marketing_content_blocks_field_idx':
      return 'Dit veld bestaat al voor deze content.'
    case 'marketing_content_subject_links_pk':
    case 'marketing_content_industry_links_pk':
    case 'marketing_content_client_links_pk':
    case 'marketing_content_asset_links_pk':
      return 'Die koppeling bestaat al.'
    case 'marketing_asset_reference_not_empty':
      return 'Vul in waar het beeld staat.'
    case 'marketing_comment_body_not_empty':
      return 'Een lege opmerking kan niet.'
    case 'marketing_coverage_pk':
      return 'Deze combinatie staat al in de planning.'
    /* --- Nalezen van de website --- */
    case 'website_pages_path_idx':
      return 'Deze pagina staat al in de lijst. Haal de pagina’s opnieuw op in plaats van hem met de hand toe te voegen.'
    case 'website_page_path_format':
      return 'Een pad begint met een slash en eindigt er niet op, bijvoorbeeld /diensten/seo.'
    case 'website_page_title_not_empty':
      return 'Een pagina heeft een titel nodig.'
    case 'website_page_akkoord_wie_wanneer':
      return 'Bij akkoord hoort wie het gaf en wanneer; bij elke andere status juist niet.'
    /* --- Aanvragen van de website --- */
    case 'website_aanvraag_email_format':
      return 'Het e-mailadres van de aanvraag klopt niet.'
    case 'website_aanvraag_stap_valid':
      return 'De stap van een aanvraag is een getal van 0 tot en met 1000.'
    case 'website_aanvraag_afgerond_moment':
      return 'Een afgeronde aanvraag heeft een moment van afronden; een open aanvraag niet.'
    /* --- Intelligence --- */
    case 'organization_intelligence_compleet':
      return 'Bij een Intelligence-status hoort een datum vanaf wanneer, en zonder status juist geen datum.'
    /* --- Melding op de website --- */
    case 'website_melding_soorten_sleutel_idx':
      return 'Er is al een soort met (bijna) dezelfde naam. Kies een andere naam.'
    case 'website_melding_soort_sleutel_format':
      return 'Gebruik in de naam van de soort minstens één letter of cijfer.'
    case 'website_melding_soort_naam_not_empty':
      return 'Geef de soort een naam.'
    case 'website_melding_soort_label_geldig':
    case 'website_melding_label_geldig':
      return 'Een label is niet leeg en hooguit 20 tekens.'
    case 'website_melding_soort_max_tekens':
      return 'Met een label hooguit 45 tekens, zonder label hooguit 120.'
    case 'website_meldingen_een_aan_idx':
      return 'Er staat al een andere melding aan. Herlaad de pagina en probeer het opnieuw.'
    case 'website_melding_tekst_geldig':
      return 'Een melding heeft tekst, hooguit 120 tekens.'
    case 'website_melding_href_geldig':
      return 'Vul een pad in zoals /intelligence, of een volledige link die met https:// begint.'
    case 'website_melding_tonen_volgorde':
      return 'Tonen tot moet na tonen vanaf liggen.'
    case 'website_meldingen_soort_id_website_melding_soorten_id_fk':
      return 'Deze soort bestaat niet (meer). Herlaad de pagina.'
    /* --- AI-vindbaarheid --- */
    case 'ai_meetset_naam_not_empty':
      return 'Geef de meetset een naam.'
    case 'ai_vraag_tekst_not_empty':
      return 'Een vraag zonder tekst kan niet.'
    case 'ai_meting_herhaling_geldig':
      return 'Per vraag en platform meet je drie keer: kies 1, 2 of 3.'
    case 'ai_meting_plek_geldig':
      return 'Een plek is 1 of hoger. Laat het leeg als er geen lijst is.'
    case 'ai_meting_antwoord_not_empty':
      return 'Plak eerst het antwoord van de AI.'
    case 'ai_meting_periode_eerste':
      return 'Een meting hoort bij een maand. Kies de maand opnieuw.'
    case 'ai_metingen_uniek_idx':
      return 'Deze meting bestaat al voor deze maand. Pas de bestaande aan.'
    /* --- Stylesheet --- */
    case 'brand_text_style_weight_valid':
    case 'brand_button_weight_valid':
      return 'Kies een gewicht tussen Thin (100) en Black (900).'
    case 'brand_text_style_size_valid':
    case 'brand_button_size_valid':
      return 'Die lettergrootte kan niet. Kies iets tussen 6 en 400 pixels.'
    case 'brand_text_style_line_height_valid':
      return 'Regelhoogte moet tussen 0,5 en 3 keer de lettergrootte liggen.'
    case 'brand_text_style_tracking_valid':
      return 'Letterafstand moet tussen -50% en 50% liggen.'
    case 'brand_text_style_family_not_empty':
      return 'Vul het lettertype in.'
    case 'brand_text_style_color_valid':
    case 'brand_button_normal_bg_valid':
    case 'brand_button_normal_text_valid':
    case 'brand_button_normal_border_valid':
    case 'brand_button_hover_bg_valid':
    case 'brand_button_hover_text_valid':
    case 'brand_button_hover_border_valid':
    case 'brand_button_active_bg_valid':
    case 'brand_button_active_text_valid':
    case 'brand_button_active_border_valid':
      return 'Vul een kleurcode in zoals #8B1E2D.'
    case 'brand_button_radius_valid':
      return 'Afronding moet tussen 0 en 999 pixels liggen.'
    case 'brand_text_styles_organization_id_role_pk':
      return 'Deze tekststijl bestaat al. Ververs de pagina.'
    case 'campaign_versions_idx':
      return 'Deze versie is al vastgelegd. Ververs de pagina en probeer het opnieuw.'
    /* --- Partneraanvragen --- */
    case 'partner_aanvraag_omvang_positive':
      return 'Dagdelen en aantal zijn hele getallen boven nul, of leeg.'
    case 'partner_aanvraag_status_geldig':
      return 'Een aanvraag is open, heeft een voorstel of is geannuleerd.'
    case 'partner_aanvraag_titel_not_empty':
      return 'Geef de aanvraag een naam.'
    case 'partner_aanvraag_vraag_not_empty':
      return 'Beschrijf de vraag. Die gaat letterlijk naar de partner.'
    case 'partner_aanvraag_werk_naam_not_empty':
    case 'partner_werk_sjabloon_naam_not_empty':
      return 'Geef het onderdeel een naam.'
    case 'partner_aanvraag_werk_tarief_positive':
    case 'partner_werk_sjabloon_tarief_positive':
      return 'Vul een uurtarief boven nul in.'
    case 'partner_aanvraag_werk_uren_positive':
    case 'partner_werk_sjabloon_uren_positive':
      return 'Vul een aantal uren boven nul in.'
    case 'partner_pakket_eenheid_geldig':
      return 'Kies de eenheid: per opdracht, dagdeel, dag, uur of stuk.'
    case 'partner_pakket_naam_not_empty':
      return 'Geef de prijsafspraak een naam.'
    case 'partner_pakket_prijs_positive':
      return 'Vul een prijs boven nul in.'
    case 'partner_uitvraag_beoordeling_geldig':
      return 'Geef een beoordeling van 1 tot 5.'
    case 'partner_uitvraag_bevestigd_met_prijs':
      return 'Bevestig een partner altijd met een prijs.'
    case 'partner_uitvraag_prijzen_positive':
      return 'Een prijs is een bedrag boven nul.'
    case 'partner_uitvraag_status_geldig':
      return 'Een uitvraag is verstuurd, beantwoord, bevestigd of afgewezen.'
    case 'partner_uitvragen_paar_idx':
      return 'Deze partner is al uitgevraagd voor deze aanvraag. Gebruik "Opnieuw versturen".'
    /* --- Uitingen-check --- */
    case 'check_regel_titel_not_empty':
      return 'Geef de regel een titel.'
    case 'check_regel_tekst_not_empty':
      return 'Schrijf op wat de regel inhoudt.'
    case 'klant_afspraak_tekst_not_empty':
      return 'Schrijf de afspraak op.'
    case 'klant_merk_naam_not_empty':
      return 'Geef het merk een naam.'
    case 'klant_merken_org_naam_idx':
      return 'Deze klant heeft al een merk met die naam.'
    case 'uiting_check_titel_not_empty':
      return 'Geef de uiting een naam, bijvoorbeeld "Kerstbrunch · post 2".'
    case 'uiting_check_heeft_uiting':
      return 'Voeg de uiting toe: een afbeelding of pdf, een link, of de tekst.'
    case 'uiting_check_vrijgave_na_check':
      return 'Vrijgeven kan pas als de check klaar is.'
    default:
      break
  }

  if (info.code === PG_FOREIGN_KEY_VIOLATION) {
    return 'Deze actie kan niet worden uitgevoerd omdat er nog gekoppelde gegevens zijn. Financiële historie wordt nooit verwijderd.'
  }

  return null
}
