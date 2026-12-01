# Marketing → Website: beheerdershandleiding

Versie november 2026. Gaat over de MVP van de module in het portaal onder Marketing → Website.

## Wat het is

Het portaal is de bron voor de teksten van onze eigen website. WordPress is de plek waar we ze met de hand publiceren. De module schrijft niets naar WordPress en gebruikt geen AI.

De module heeft zes tabbladen:

- **Overzicht:** voortgang, wat goedkeuring tegenhoudt, taken per eigenaar, voortgang per branche en wat recent is gewijzigd of verouderd (langer dan 180 dagen niet aangeraakt).
- **Architectuur:** de centrale registers. Dat zijn de onderwerpen (diensten, pakketten, doelstellingen, Engine en losse algemene pagina's), de branches, de referentieklanten, de Performance Engine en de pakketconfiguratie.
- **Content:** alle pagina's, cases, reviews, FAQ's en insights, met filters, zoeken en een knop voor nieuwe content.
- **Contentmatrix:** onderwerpen als rijen en branches als kolommen, met per cel de status.
- **Nalezen:** elke pagina van de nieuwe jamesrobinson.nl, met wie hem las en wie akkoord gaf. Zie hieronder.
- **Kwaliteit:** per pagina de kwaliteitsscore van de site, de redenen van aftrek, het verloop en de spellingcontrole. Zie hieronder.

## Rechten

| Rol | Mag |
|---|---|
| Klant | Niets. Komt de module niet in. |
| Staff (redactie) | Alles lezen, content maken en bewerken, aanbieden voor review, plannen in de matrix, opmerkingen, beeld en koppelingen. |
| Admin (beheer) | Daarnaast goedkeuren, terugsturen, archiveren, publicatie vastleggen en de registers beheren. |

Elke actie controleert de rechten op de server. Een verborgen knop is geen beveiliging.

## Werkwijze in vijf stappen

1. **Registers vullen** (admin, Architectuur):
   - onderwerpen;
   - branches;
   - referentieklanten, met publicatietoestemming;
   - de Engine. "Voorlopig kader laden" zet de begrippen uit de specificatie erin. Die zijn daarna vrij te bewerken.
2. **Algemene pagina's eerst.** Elk actief onderwerp krijgt één algemene pagina. In de matrix staat "+ Algemene pagina" in de grijze kolom. Zolang niet alle algemene pagina's zijn goedgekeurd, staat er een waarschuwing op het overzicht.
3. **Varianten plannen.** Klik in de matrix op een lege cel en kies wat je met die combinatie wilt:
   - plannen;
   - uitstellen;
   - niet relevant;
   - concept beginnen.

   Een lege cel is geen record. Alleen geplande combinaties en combinaties met content tellen mee in de voortgang.
4. **Schrijven.** Bij een variant kies je per veld:
   - **overnemen van algemeen:** de tekst komt live uit de bron;
   - **eigen tekst;**
   - **verbergen,** waar dat mag.

   De bron staat er steeds naast. Velden die uniek moeten zijn, zoals headline, introductie, SEO-titel en metabeschrijving, moeten bij een indexeerbare variant eigen tekst hebben. Anders keurt het systeem niet goed.
5. **Review en publicatie.** De volgorde is:
   1. aanbieden;
   2. goedkeuren of terugsturen (admin; terugsturen kan alleen met toelichting);
   3. met de hand in WordPress zetten;
   4. "Publicatie vastleggen", met de URL en eventueel het WordPress-ID.

   Workflow (concept, in review, goedgekeurd, gearchiveerd) en publicatie (niet gepubliceerd, gepubliceerd, teruggetrokken) zijn twee aparte statussen.

## Nalezen

De nieuwe website heeft honderden pagina's, grotendeels met AI geschreven. Een pagina gaat pas in Google als iemand van ons hem heeft gelezen en akkoord heeft gegeven. Dat gebeurt onder **Nalezen**. De tekst zelf staat (nog) in de code van de website: dit scherm is de toets, geen editor. Moet er iets anders, dan schrijf je dat in de notities en past het webteam het aan in de code.

1. **Pagina's ophalen.** De knop rechtsboven vraagt de website welke pagina's er zijn. Nieuwe pagina's komen erbij als *te lezen*. Bij bestaande pagina's worden titel, soort en onderdeel bijgewerkt. Een pagina die de site niet meer meldt, verdwijnt uit de lijst en de telling, maar houdt zijn status en notities. Komt hij terug, dan staat alles er nog. Ophalen verandert nooit een status of notitie. Meldt de site niets, dan verandert er ook niets.
2. **Lezen.** Elke regel heeft een link die de pagina op de site opent in een nieuw tabblad. Zet daarna de status:
   - **te lezen:** nog niemand heeft hem gelezen;
   - **gelezen:** gelezen, wacht op akkoord (bijvoorbeeld als een expert heeft meegekeken);
   - **aanpassen:** er moet iets anders; schrijf in de notities wat;
   - **akkoord:** mag in Google.
3. **Meerdere tegelijk.** Vink regels aan (of alles op de pagina met het vakje in de kop) en geef ze in één keer een status. Notities blijven dan staan.
4. **Geschiedenis.** Onder elke titel staat het logboek: wie wanneer welke status en notitie gaf. Het logboek wordt nooit bijgewerkt of gewist.

Bovenaan staat de stand per onderdeel: hoeveel pagina's er zijn en hoeveel te lezen, gelezen, aan te passen en akkoord. Filter op onderdeel, soort en status, of zoek op titel of pad. Pagina's die niet meer op de site staan, zie je via het filter *Op de site*.

**Rechten.** Iedereen van het team mag lezen, notities schrijven en de status zetten op te lezen, gelezen of aanpassen. Akkoord geven of een akkoord intrekken doet een beheerder. Bij akkoord legt het portaal vast wie en wanneer.

**Naar de site.** De website leest `GET /api/publiek/website-akkoord` (met dezelfde sleutel als de rest van de openbare API) en krijgt per pagina met akkoord het pad, de naam van wie akkoord gaf en de datum. Notities gaan nooit mee. Na elke statuswijziging seint het portaal de site (`nagelezen`), zodat die het meteen weet.

**Instellen.** `WEBSITE_URL` en `PUBLIEK_API_TOKEN` in Netlify, en migratie `0067_website_nalezen`. Zie [SETUP.md](../../SETUP.md#nalezen-van-jamesrobinsonnl).

### Uit de praktijk

Per pagina schrijf je onder Nalezen een eigen voorbeeld uit de praktijk: een ervaring of metafoor die alleen wij zo kunnen vertellen. Begin bij de kennisbank. Het tekstvak **Uit de praktijk** staat in de laatste kolom, onder de status en notities.

- **Apart van de notities.** De notities zijn feedback voor de redactie en komen nooit op de site. Het praktijkvoorbeeld is juist bedoeld voor de site.
- **Meteen op de site.** De site toont het als apart blok zodra je het opslaat, ook als de pagina nog niet akkoord is. Na het opslaan seint het portaal de site (`nagelezen`). Leeg opslaan haalt het blok weg.
- **Logboek.** Elke wijziging komt in de geschiedenis van de pagina (*Uit de praktijk gewijzigd* met de nieuwe tekst, of *weggehaald*). Status en notities veranderen daar niet door.
- **Rechten.** Iedereen van het team mag het schrijven, net als notities.
- **Naar de site.** De website leest `GET /api/publiek/website-praktijk` (met `PUBLIEK_API_TOKEN`) en krijgt `{ ok: true, paginas: [{ pad, tekst, door, op }] }`: alle pagina's met een praktijktekst die nog op de site staan, met de naam van wie het schreef (nooit het mailadres) en wanneer (ISO-datum).

## Aanvragen

Onder **Aanvragen** komen de aanvragen van de website binnen: *Past het bij ons?* en *Intelligence*. De site vraagt eerst alleen het mailadres en stuurt dat meteen door; daarna komen de vragen een voor een. Haakt iemand halverwege af, dan staat het mailadres er toch.

1. **Mail naar sales.** Zodra het mailadres binnen is, krijgt sales@jamesrobinson.nl een mail *Nieuwe aanvraag gestart*. Is de aanvraag af, dan volgt een tweede mail met alle antwoorden. Antwoorden op de mail gaat naar de aanvrager. Een mislukte mail laat de opslag nooit mislukken; de aanvraag staat dan gewoon in het portaal.
2. **De lijst.** Nieuwste eerst, met soort, mailadres, waar iemand begon, hoe ver hij kwam (de stap, en of hij alles heeft ingevuld) en de status. Klik op *Antwoorden* om ze te zien. Filter op soort en status.
3. **Status en notitie.** *Nieuw*, *in behandeling*, *afgehandeld* of *geen match*, met een notitie voor het team.
4. **Maak een deal.** Eén klik (en een tweede om te bevestigen) maakt een bedrijf, een contactpersoon en een deal in de eerste fase van de pijplijn, met bron *Inbound* en de antwoorden in de notitie van de deal. Wat al bestaat, wordt gebruikt:
   - staat het mailadres al bij een contactpersoon van een bedrijf, dan zijn dat het bedrijf en de contactpersoon;
   - anders een bedrijf met dezelfde naam, hetzelfde websitedomein of hetzelfde algemene mailadres;
   - anders een nieuw bedrijf (status lead, bij Intelligence prospect) met de bedrijfsnaam en website uit de antwoorden. Zonder bedrijfsnaam een naam uit het domein (bakkerij-jansen.nl wordt Bakkerij Jansen), en zonder website het mailadres.

   De deal krijgt jou als eigenaar en als volgende stap *Contact opnemen over de aanvraag van de website* (vandaag). Een nieuwe aanvraag gaat daarbij naar *in behandeling*. Er kan maar één deal per aanvraag zijn.

5. **Intelligence gaat vanzelf.** Is een Intelligence-aanvraag af, dan doet het portaal meteen, in één keer:
   - bedrijf, contactpersoon en deal zoals bij *Maak een deal* (eigenaar: de eigenaar van James Robinson), en de aanvraag hangt aan het bedrijf;
   - bij het bedrijf staat *Intelligence: aangevraagd*, met de datum;
   - de concurrenten uit het antwoord `concurrenten` (een per regel, of met komma's) staan bij het bedrijf, zonder dubbele;
   - er staat een meetset klaar onder AI-vindbaarheid, met de bedrijfsnaam en het domein als merknamen en de concurrenten;
   - het mailadres krijgt een klantaccount bij dit bedrijf en een uitnodiging met een inloglink die drie dagen werkt. Hoort het adres bij een collega, een geblokkeerd account of een klant van een ander bedrijf, dan wordt er niets aangepast en niets verstuurd; dat staat dan in de mail aan sales.

   Sales krijgt in de mail met alle antwoorden ook wat er gekoppeld is en een link naar het bedrijf. Twee keer afronden of twee keer koppelen maakt niets dubbel. Er gaat hooguit één uitnodiging per mailadres per 24 uur.

   Bij een Intelligence-aanvraag staat de Intelligence-status (wijzigen kan daar en op de pagina van het bedrijf) en de knop **Stuur portaaltoegang**: die koppelt alsnog als dat nog niet gebeurd was, en verstuurt de uitnodiging opnieuw (niet binnen 24 uur na de vorige). Met `INTELLIGENCE_AUTO_UITNODIGEN=uit` in Netlify gaat de uitnodiging niet vanzelf; de rest wel, en dan verstuur je de toegang met deze knop.

   De klant ziet op de startpagina *Jouw Intelligence* zolang er geen wallet is: de status, de concurrenten, per bron of hij gekoppeld is en hoe je ons toegang geeft, met een knop *Hulp nodig bij koppelen* (een mail aan sales), en de AI-vindbaarheid zodra er gemeten is. Het adres dat klanten als lezer toevoegen, staat in `INTELLIGENCE_TOEGANG_EMAIL`, het bedrijfs-ID van Meta in `INTELLIGENCE_META_BUSINESS_ID`. Staan die er niet, dan ziet de klant *[in te vullen]*.

Het portaal herkent bedrijfsnaam, website, naam en telefoon onder de gangbare namen van de vragen (bijvoorbeeld `bedrijfsnaam` of `bedrijf`, `website`, `naam` of `voornaam` en `achternaam`, `telefoon`).

**Rechten.** Zelfde als Nalezen: iedereen van het team mag kijken, de status zetten en een deal maken.

**Hoe de site praat met het portaal.** Server-tot-server, met `SOLLICITATIE_SECRET` als `Authorization: Bearer` (hetzelfde geheim als de sollicitaties; het komt nooit in de HTML van de site).

- `POST /api/aanvraag` met `{ soort, email, bron?, utm? }`, waarbij `soort` `past_het` of `intelligence` is. Antwoord: `{ ok: true, id, sleutel }`. Met de sleutel mag de site alleen deze aanvraag aanvullen; het portaal bewaart er alleen een hash van. Start hetzelfde mailadres binnen 24 uur opnieuw dezelfde soort terwijl de vorige nog open en niet afgerond is, dan gaat het verder op die aanvraag (met een nieuwe sleutel; de oude werkt dan niet meer).
- `PATCH /api/aanvraag` met `{ id, sleutel, antwoorden, stap, afgerond? }`. De antwoorden worden samengevoegd (wat meekomt overschrijft, de rest blijft staan), de stap gaat nooit terug en afgerond blijft afgerond. Antwoord: `{ ok: true, afgerond }`.
- Grenzen: antwoorden samen hooguit 20 KB, een tekst hooguit 2000 tekens. Antwoorden zijn tekst, getal, ja/nee, leeg of een lijst met tekst of getallen.
- Bescherming: zonder het geheim 401; een verkeerde sleutel of onbekend id 403; ongeldige invoer 422 met de reden; meer dan 60 nieuwe aanvragen per uur 429. Een gevuld lokvakje (`website` in de POST) krijgt een gewoon antwoord, maar er wordt niets opgeslagen.

**Instellen.** Migratie `0069_website_aanvragen`, `SOLLICITATIE_SECRET` bij portaal en website, `RESEND_API_KEY` voor de mails, en optioneel `AANVRAAG_MAIL_AAN`. Zie [SETUP.md](../../SETUP.md#aanvragen-van-jamesrobinsonnl).

## Kwaliteit

Naast Nalezen staat **Kwaliteit**. De website rekent per inhoudspagina een score uit, van 0 tot 100. Die score is een hulpmiddel om te sorteren: welke pagina moet eerst beter. Hij is gebaseerd op wat Google zegt te waarderen (ervaring uit de praktijk, eigenheid, behulpzame inhoud, leesbaarheid), maar het is geen oordeel van Google zelf. Overzichtspagina's (hubs) hebben geen score en staan hier niet.

1. **Scores ophalen.** De knop rechtsboven vraagt de website de scores (`GET /api/kwaliteit`). Dat gebeurt ook vanzelf na *Pagina's ophalen* onder Nalezen. Elke meting blijft bewaard, zodat je het verloop ziet; dezelfde berekening twee keer ophalen geeft geen dubbele regel. Een score voor een pagina die nog niet onder Nalezen staat, wordt overgeslagen: haal dan eerst de pagina's op.
2. **Bovenaan** staan de gemiddelde score, hoeveel pagina's onder de 60 zitten, hoeveel geen voorbeeld uit de praktijk hebben, hoeveel taalpunten van de site hebben en hoeveel spellingfouten volgens LanguageTool. Daaronder het gemiddelde per onderdeel.
3. **De tabel** staat standaard op de laagste score eerst. Per pagina: de score (groen vanaf 80, oranje van 60 tot 79, rood onder 60) met de laatste metingen ernaast, de redenen van aftrek, leesbaarheid, aantal woorden, interne links, op welke andere pagina hij lijkt (overlap), of er een praktijkvoorbeeld in staat, de spellingfouten (klik om ze te zien) en de status uit Nalezen. Filter op onderdeel, soort, status in Nalezen of alleen pagina's met spellingfouten, of zoek op titel of pad.
4. **Spelling controleren.** Per pagina met de knop in de kolom Spelling, of voor de aangevinkte pagina's (hooguit twintig per keer). Het portaal haalt de lopende tekst op bij de site (`/api/kwaliteit?pad=…&tekst=1`) en stuurt die naar LanguageTool (Nederlands). De gratis versie van LanguageTool staat maar een paar verzoeken per minuut toe; het portaal wacht daarom tussen verzoeken en doet een paar pagina's per klik. Klik nog eens voor de rest: wat het afgelopen uur al gecontroleerd is, slaat hij bij een selectie over. Met een betaald account (`LANGUAGETOOL_USERNAME` en `LANGUAGETOOL_API_KEY`) gaat het sneller.
5. **Merk- en vaktermen** zoals James Robinson, Hulsberg, Engine, ROAS, GA4, GEO, CRO, SEO, Ahrefs en ClickUp tellen niet als fout. De lijst staat in `src/lib/marketing/kwaliteit-regels.ts` (`UITZONDERINGEN`); een term erbij is één regel.

Een fout pas je aan in de code van de website, net als bij Nalezen. Daarna scores ophalen en de spelling van die pagina opnieuw controleren.

**Rechten.** Zelfde als Nalezen: iedereen van het team mag kijken, scores ophalen en de spelling laten controleren.

**Search Console.** Na de lancering komen indexering en prestaties uit Search Console erbij. Het portaal haalt Search Console nu alleen per site en per dag op (voor klanten, onder Performance), niet per pagina; daarvoor is nog een uitbreiding nodig.

**Instellen.** Migratie `0068_website_kwaliteit` en, optioneel, de LanguageTool-variabelen. Zie [SETUP.md](../../SETUP.md#kwaliteit-van-jamesrobinsonnl).

## Melding

Onder **Melding** schrijf je de melding die de website onder het hoofdmenu toont. Er staat hooguit één melding tegelijk aan: zet je er een aan, dan gaat de andere uit.

1. **Soort kiezen.** Een soort bepaalt het label (optioneel), de kleur van het label en hoeveel tekens de tekst mag hebben. Standaard zijn er drie: *Commercieel* (label Nieuw, blauw, 45 tekens), *Alert* (label Let op, rood, 45) en *Melding* (geen label, zwart, 120).
2. **Tekst schrijven.** De teller toont hoeveel tekens de soort toestaat; is de tekst te lang, dan kun je niet opslaan. Met een label moet de tekst op één regel passen, dus hooguit 45 tekens. Zonder label hooguit 120.
3. **Eigen label (optioneel).** Vervangt het label van de soort, bijvoorbeeld *Event* of *Vacature*. Kan alleen bij een soort met label.
4. **Link (optioneel).** Een pad op de site, zoals `/intelligence`, of een volledige link met `https://`.
5. **Tonen vanaf en tot (optioneel).** Nederlandse tijd. Buiten die tijden toont de site niets, ook als de melding aan staat.

Soorten voeg je onderaan toe of wijzig je daar. Kleuren alleen uit de vaste lijst: blauw, rood, oranje, paars, groen, zwart. De naam voor de website (zoals `commercieel`) ligt vast na het aanmaken. Een soort strenger maken (lager maximum, of er komt een label bij) kan pas als alle meldingen van die soort nog passen.

**Naar de site.** De website leest `GET /api/publiek/website-melding` (met `PUBLIEK_API_TOKEN`) en krijgt `{ melding: { soort, label, kleur, tekst, href, maxTekens } }`, of `{ melding: null }` als er niets aan staat of de melding buiten zijn tijden valt. Het label is al opgelost: eigen label, anders dat van de soort, anders null. Bij elke wijziging seint het portaal de site (`melding`).

**Instellen.** Migratie `0070_website_melding`.

## Regels die het systeem bewaakt

- Een goedgekeurde tekst bewerken maakt er weer een concept van. De goedgekeurde revisie blijft bewaard.
- Een variant goedkeuren kan pas als zijn algemene bron is goedgekeurd.
- Wijzigt een veld in de algemene pagina, dan krijgt elke goedgekeurde of gepubliceerde variant die dat veld overneemt de vlag "herbeoordeling nodig". De gepubliceerde tekst verandert niet vanzelf.
- Per onderwerp is er één algemene pagina, per onderwerp en branche één variant en per branche één hub. Gearchiveerde pagina's tellen niet mee.
- Publicatie vastleggen kan alleen met een goedgekeurde revisie.
- Een onderwerp of branche die nog gebruikt wordt, kun je niet verwijderen. Archiveer hem dan.

## Bewijs

Cases, reviews, FAQ's en insights koppel je aan onderwerpen, branches en klanten. Ze verschijnen bij een pagina als ze aan het onderwerp én de branche hangen.

- **Branche via de klant.** Heeft een case geen branche, maar wel een klant in die branche, dan telt hij ook mee. Er staat dan "branche via de klant" bij.
- **Toestemming.** Bewijs van een klant zonder publicatietoestemming staat wel in het portaal, maar gaat niet mee in een export. De export meldt hoeveel er is weggelaten.

## Exports

| Wat | Waar | Inhoud |
|---|---|---|
| Eén pagina als Markdown of JSON | links onder Gegevens in de editor, of `/api/marketing/content/<id>?format=md` of `json` | effectieve tekst per veld met herkomst, Engine-data bij een pakket of de Engine, beeld, bewijs met toestemming |
| Matrix als CSV | link "CSV" in de matrix, of `/api/marketing/matrix?type=service`, `package` of `objective` | status per onderwerp per branche |

Alleen staff en admin kunnen exporteren.

## Bestanden

- **Data en logica:**
  - `src/db/schema.ts`: tabellen `marketing_*`;
  - `drizzle/0062_marketing_website.sql`;
  - `src/lib/db-errors.ts`: meldingen per constraint.
- **Veldschema per paginasoort:** `src/lib/marketing/velden.ts`.
- **Registers en rechten:** `src/lib/marketing/registers.ts`.
- **Content, workflow, overerving, matrix, voortgang en export:** `src/lib/marketing/content.ts`.
- **Acties:** `src/app/beheer/marketing-actions.ts`.
- **Schermen:**
  - `src/app/beheer/marketing/website/` (overzicht, architectuur, content, `content/[id]`, matrix, `matrix/cel`);
  - `src/components/marketing/WebsiteKop.tsx`.
- **Exportroutes:** `src/app/api/marketing/`.
- **Nalezen:** `src/lib/marketing/nalezen-regels.ts` (de regels, zonder database), `src/lib/marketing/nalezen.ts`, `src/app/beheer/nalezen-actions.ts`, `src/app/beheer/marketing/website/nalezen/` en `src/app/api/publiek/website-akkoord/`.
- **Kwaliteit:** `src/lib/marketing/kwaliteit-regels.ts` (de regels, zonder netwerk en database), `src/lib/marketing/languagetool.ts`, `src/lib/marketing/kwaliteit.ts`, `src/app/beheer/kwaliteit-actions.ts` en `src/app/beheer/marketing/website/kwaliteit/`.
- **Intelligence:** `src/lib/marketing/intelligence-regels.ts` (concurrenten, naam uit domein, wie toegang krijgt, teksten, zonder database), `src/lib/marketing/intelligence.ts`, `src/lib/marketing/aanvraag-deal.ts` (bedrijf, contactpersoon en deal in een transactie), `src/app/beheer/intelligence-actions.ts`, `src/app/intelligence-actions.ts` en `src/components/IntelligenceStart.tsx`. Tests: `intelligence.test.ts` en `intelligence-db.test.ts`.
- **Aanvragen en Uit de praktijk:** `src/lib/marketing/aanvragen-regels.ts` (validatie, samenvoegen, sleutel, hergebruik, mails, zonder database), `src/lib/marketing/aanvragen.ts`, `src/lib/publiek/ingang.ts` (het geheim van de website), `src/app/api/aanvraag/`, `src/app/beheer/aanvraag-actions.ts`, `src/app/beheer/marketing/website/aanvragen/` en `src/app/api/publiek/website-praktijk/`.
- **Melding:** `src/lib/marketing/melding-regels.ts` (de regels, zonder database), `src/lib/marketing/melding.ts`, `src/app/beheer/melding-actions.ts`, `src/app/beheer/marketing/website/melding/`, `src/components/marketing/MeldingVelden.tsx` en `MeldingBalk.tsx`, en `src/app/api/publiek/website-melding/`.
- **Tests:** `src/lib/__tests__/marketing-website.test.ts`, voor Nalezen `nalezen.test.ts` (zonder database) en `nalezen-db.test.ts`, voor Kwaliteit `kwaliteit.test.ts` (zonder netwerk en database) en `kwaliteit-db.test.ts`, voor Aanvragen en Uit de praktijk `aanvragen.test.ts` (zonder netwerk en database) en `aanvragen-db.test.ts`, en voor Melding `melding.test.ts` (zonder database) en `melding-db.test.ts`.

## Migratie

Migratie `0062_marketing_website` maakt 16 nieuwe tabellen aan, met RLS aan. Netlify draait hem bij de deploy (`npm run db:migrate`). Er worden geen bestaande tabellen gewijzigd.

## Getest

- **Unittests (6, alle groen).** Ze dekken:
  - rechten per rol;
  - uniciteit;
  - overerving en herbeoordeling;
  - workflow;
  - bewijs (EN-filter, afgeleide branche, ontdubbeling);
  - exports;
  - planning, voortgang en CSV.
- **End-to-end in de browser.** Uitgevoerd met records die als demo gemarkeerd waren: Google Ads, Advocatuur, Visibility, Growth, Accelerate en twee demokantoren. De test liep door:
  1. kader laden en een activatie zetten;
  2. een algemene pagina maken, aanbieden en goedkeuren;
  3. een variant via de matrix maken. De validatie hield hem eerst tegen op de unieke velden, daarna werd hij goedgekeurd;
  4. een gewijzigde bron, waarna de variant op herbeoordeling ging;
  5. twee cases, waarvan alleen die met toestemming in de export kwam;
  6. de Markdown-, JSON- en CSV-export;
  7. de filters.

  Er waren geen fouten in de browser. De demorecords zijn daarna verwijderd.

## Bewust niet in de MVP

- Publiceren naar WordPress.
- AI-teksten.
- Toegang voor klanten.
- Bestanden uploaden. Bij beeld leg je vast waar het staat, bijvoorbeeld in Kive.
- Opmerkingen per veld. Opmerkingen gelden nu voor de hele pagina.
- Prijzen.
- Een verschilweergave tussen revisies.

## Open keuzes voor James Robinson

De module maakt geen inhoudelijke keuzes. Deze liggen bij jullie:

1. **Engine-begrippen.** Het voorlopige kader (Direction, Core drivers, Fuel, Booster, Integrated optimisers, Intelligence, Infrastructure) komt uit de specificatie. Het wijkt af van de Engine-tekening in de James Robinson-gids, met drie domeinen die elk betaald en organisch zijn. Kies er één en laat de andere volgen.
2. **Pakketten.** Visibility, Growth en Accelerate staan niet in de huidige propositie (Starter tot en met Champion, plus de modulaire generator).
3. **Doelbranches.** Advocatuur, notariaat en accountancy zijn nieuw ten opzichte van de huidige branchelijst.
4. **Engelse of Nederlandse namen.** De tone of voice is Nederlands.
5. **Gereguleerde beroepen.** Voor advocatuur en notariaat gelden regels voor reclame. Een claimcheck voor goedkeuring zit nog niet in de workflow.
