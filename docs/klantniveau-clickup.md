# Partnervoordeel: van ClickUp naar budget en factuur

Briefing voor Jim Kikken, december 2026. De regels voor de niveaus en kortingen staan in `src/lib/klantniveau.ts`; het budget wordt berekend in `src/lib/retainer-wallet/bereken.ts`.

## Het principe

**In ClickUp staan alleen brutoprijzen.**
- Niemand in ClickUp rekent met een klantkorting.
- Het veld Verkooptarief blijft wat het nu is: de verkoopprijs volgens de tarieven die in ClickUp zijn ingesteld.

**Het portaal is leidend voor het budget.**
- Het portaal rekent de korting af en toont per opdracht het partnervoordeel.
- Het netto bedrag gaat van het budget af.

Voorbeeld: Thiessen (Gold, 8%), een taak à € 125 per uur, 8 uur getrackt.

| | |
|---|---|
| Bruto, uit ClickUp | € 1.000,00 |
| Partnervoordeel Gold-Partner (8%) | − € 80,00 |
| Incassovoordeel (1%), alleen bij automatische incasso | − € 10,00 |
| **Netto, van het budget af** | **€ 910,00** |

Beide kortingen worden over het bruto bedrag berekend, niet over elkaar heen.

**De incassokorting geldt altijd.** Ze geldt bij elke opdracht, hoe klein ook (een opdracht van € 50 geeft € 0,50), en ook bovenop een prijsafspraak. `kortingVoor()` geeft het partnervoordeel en het incassovoordeel apart terug (`partnerHonderdsten`, `incassoHonderdsten`).

## Regels

1. **De korting van het moment waarop de taak in ClickUp is aangemaakt** (`date_created`), niet die van het moment waarop hij is afgerond. Een taak die op 20 december is aangemaakt en in januari wordt afgerond, krijgt de korting van het oude jaar.
2. **Vastleggen bij het eerste zien.** Het niveau per jaar staat in de database (`klant_niveaus`), maar de incasso en een prijsafspraak kunnen in de loop van het jaar wijzigen, en daarvan bewaren we geen geschiedenis.
   - Daarom legt het portaal per ClickUp-taak de korting vast zodra het de taak voor het eerst ziet: het niveau, het percentage, de incasso en een eventuele afspraak.
   - Wordt de taak later afgerond, dan rekent het portaal met die vastgelegde korting.
   - Zo verandert de geschiedenis van een klant niet als die op 1 januari van niveau wisselt of de incasso uitzet.
   - Nodig hiervoor: een tabel, bijvoorbeeld `taak_kortingen` (ClickUp-taak-id, organisatie, aangemaakt op, niveau, percentages, afspraak, bruto, netto).
3. **Alles in ClickUp is eigen werk.** Advertentiebudget en doorbelastingen lopen niet via ClickUp-taken, dus de korting geldt op elke taak.
4. **Een prijsafspraak gaat voor.** ClickUp kent de afspraken niet; daar kan gewoon het gewone tarief staan. Het portaal controleert het en corrigeert het:
   - *Vast uurtarief:* netto = getrackte uren × het afgesproken tarief. Hiervoor heeft het portaal de getrackte tijd van de taak nodig (`time_spent`). Wijkt het verkooptarief in ClickUp af van uren × afgesproken tarief, dan toont het portaal dat als correctie.
   - *Vaste korting:* het afgesproken percentage in plaats van dat van het niveau.
   - Bij een afspraak vervalt de korting van het niveau. De incassokorting komt er wel altijd bij.
5. **Een taak zonder Verkooptarief** telt nu niet mee (`zonderTarief`). Dat blijft zo.

## Factuur in Moneybird

Bij een factuur voor losse opdrachten staan de kortingen als eigen regels:

```
Opdracht: [omschrijving]                              € 1.000,00
Partnervoordeel Gold-Partner (8% korting)             −   € 80,00
Incassovoordeel (1% korting)                          −   € 10,00
```

- Elke kortingsregel krijgt een eigen grootboekrekening, bijvoorbeeld *Partnervoordeel* en *Incassovoordeel*. Dan laat Moneybird per periode zien hoeveel korting we geven, zonder dat iemand dat uitzoekt.
- Die twee grootboekrekeningen moeten nog worden aangemaakt in Moneybird.
- Het niveau van een klant wordt op de netto-omzet berekend: wat er na de korting op de factuur staat. Dat blijft dus kloppen.

## Overzicht voor de klant

- De klant ziet in het portaal per opdracht drie bedragen: bruto, partnervoordeel en netto.
- Bij retainerklanten is dat de enige plek waar het voordeel zichtbaar is, want daar komt geen factuur per opdracht.
- De klant kan daarnaast een overzicht van de werkzaamheden **downloaden**, over een periode die hij zelf kiest. Per opdracht staat daarin:
  - de datum en de omschrijving;
  - de uren, waar die er zijn;
  - het bruto bedrag;
  - het partnervoordeel;
  - het incassovoordeel;
  - het netto bedrag.
- Onderaan staan de totalen, met het totale voordeel in de gekozen periode.
- Het overzicht moet als PDF met de huisstijl, en als CSV voor de eigen administratie van de klant.

## Gebouwd (december 2026)

- `taak_kortingen`: per ClickUp-taak de vastgelegde korting en de bedragen. Dit is de bron voor budget, overzicht en totalen.
- `incasso_wijzigingen`: wanneer de incasso aan of uit ging, zodat een taak de incassokorting krijgt van de dag waarop hij is aangemaakt.
- `verrekenTaken()` in `src/lib/partnervoordeel-db.ts`. Het legt de korting vast als het een taak voor het eerst ziet, op basis van `date_created`. Daarna werkt het alleen de bedragen bij.
- `verreken()` in `src/lib/partnervoordeel.ts`: de rekenregels.
- Het retainerbudget trekt het netto bedrag af en toont per boeking het bruto bedrag en het voordeel.
- Nachtrun `netlify/functions/partnervoordeel.mts` om 23:20 UTC: voor alle retainerklanten, ook als niemand hun pagina opent.
- Download via `/api/werkzaamheden`, als pdf of csv. De klant vindt het onder Activiteit, het team op de budgettab.
- Totalen per maand en per klant op `/beheer/klantniveaus`, en "jullie voordeel dit jaar" op Mijn niveau.

Nog niet gebouwd: de kortingsregels op facturen voor losse opdrachten in Moneybird, en de korting in de voorstelgenerator.

## Wat er al was

- `berekenRetainerWallet` leest de ClickUp-taken met deze voorwaarden:
  - de status is Afgerond;
  - Boekplaats is Marketing abonnement;
  - Balans is Opdracht.
- Van die taken haalt het Verkooptarief van het budget af.
- Daar komt de korting tussen: per taak bruto, voordeel en netto, in plaats van één bedrag.
- `klantPrijzen()` in `src/lib/klantniveau-db.ts` geeft voor een klant op een dag het niveau, de incasso, de afspraak en de korting die daaruit volgt.

## Open vragen

- Retainerklanten: daar maakt een opdracht geen eigen factuur, want het budget is vooraf betaald. Het voordeel staat dan alleen in het portaal en in het overzicht dat de klant downloadt. Een totaal over alle klanten voor onze eigen cijfers komt dan uit het portaal, niet uit Moneybird.
- Op de lange termijn: ClickUp-taken aanmaken vanuit de catalogus (two-way sync), zodat er in ClickUp niets meer met de hand wordt ingevuld.
