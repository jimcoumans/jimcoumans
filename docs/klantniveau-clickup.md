# Partnervoordeel: van ClickUp naar budget en factuur

Briefing voor Jim Kikken, december 2026. De regels voor de niveaus en kortingen staan in `src/lib/klantniveau.ts`; het budget wordt berekend in `src/lib/retainer-wallet/bereken.ts`.

## Het principe

**In ClickUp staan alleen brutoprijzen.**
- Niemand in ClickUp rekent met een klantkorting.
- Het veld Verkooptarief blijft wat het nu is: de verkoopprijs volgens de tarieven die in ClickUp zijn ingesteld.

**Het portaal is leidend voor het budget.**
- Het portaal rekent de korting af en toont per opdracht het partnervoordeel.
- Het netto bedrag gaat van het budget af.

Voorbeeld: Thiessen (Goud, 8%), een taak à € 125 per uur, 8 uur getrackt.

| | |
|---|---|
| Bruto, uit ClickUp | € 1.000,00 |
| Partnervoordeel Goud (8%) | − € 80,00 |
| Incassovoordeel (1%), alleen bij automatische incasso | − € 10,00 |
| **Netto, van het budget af** | **€ 910,00** |

Beide kortingen worden over het bruto bedrag berekend, niet over elkaar heen.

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
   - Bij een afspraak vervalt de korting van het niveau. Of de incassokorting er dan nog bij komt, is een open vraag (zie onder).
5. **Een taak zonder Verkooptarief** telt nu niet mee (`zonderTarief`). Dat blijft zo.

## Factuur in Moneybird

Bij een factuur voor losse opdrachten staan de kortingen als eigen regels:

```
Opdracht: [omschrijving]                              € 1.000,00
Partnervoordeel Goud-partner (8% korting)             −   € 80,00
Incassovoordeel (1% korting)                          −   € 10,00
```

- Elke kortingsregel krijgt een eigen grootboekrekening, bijvoorbeeld *Partnervoordeel* en *Incassovoordeel*. Dan laat Moneybird per periode zien hoeveel korting we geven, zonder dat iemand dat uitzoekt.
- Die twee grootboekrekeningen moeten nog worden aangemaakt in Moneybird.
- Het niveau van een klant wordt op de netto-omzet berekend: wat er na de korting op de factuur staat. Dat blijft dus kloppen.

## Wat er al is

- `berekenRetainerWallet` leest de ClickUp-taken met deze voorwaarden:
  - de status is Afgerond;
  - Boekplaats is Marketing abonnement;
  - Balans is Opdracht.
- Van die taken haalt het Verkooptarief van het budget af.
- Daar komt de korting tussen: per taak bruto, voordeel en netto, in plaats van één bedrag.
- `klantPrijzen()` in `src/lib/klantniveau-db.ts` geeft voor een klant op een dag het niveau, de incasso, de afspraak en de korting die daaruit volgt.

## Open vragen

- Komt de incassokorting ook bovenop een prijsafspraak? Nu: nee, de afspraak gaat boven het niveau én de incasso.
- Retainerklanten: daar maakt een opdracht geen eigen factuur, want het budget is vooraf betaald. Het partnervoordeel staat dan alleen in het portaal, niet in Moneybird. Wil Jim het totaal per jaar ook dan in Moneybird zien, dan zijn er twee opties:
  - een overzicht uit het portaal;
  - een memoriaalboeking per maand.
- Op de lange termijn: ClickUp-taken aanmaken vanuit de catalogus (two-way sync), zodat er in ClickUp niets meer met de hand wordt ingevuld.
