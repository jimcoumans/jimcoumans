# AI Visibility Scan

Generator voor het pdf-rapport van de AI Visibility Scan. Per scan een map met de data van de peildatum, de template en het gegenereerde rapport.

Scans tot nu toe:

| Map | Klant | Brand Radar-rapport |
|---|---|---|
| `rutten-x-welling-2026-12-03` | Rutten x Welling Advocaten, Heerlen | `01a23aed-9eaf-7ba8-9219-aab919988a21` |
| `luster-2026-12-03` | Luster, restaurant aan het Vrijthof, Maastricht | `01a23b60-dfc2-7e00-a990-683f3d2f5665` |

Elke map heeft dezelfde generator; per klant verschillen de namen en vragen bovenin `maak.py`, de teksten in `rapport.html` en de data. In fase 3 en 4 komt de scan in het portaal: de meting via de Ahrefs-koppeling en het rapport in het klantportaal.

## Inhoud van een scanmap

| Bestand | Wat |
|---|---|
| `rows.json` | Alle antwoorden op de eigen vragen (vraag, platform, tags, antwoord, bronnen, genoemde merken) van de peildatum |
| `regio.json` | De vergelijkingsvragen voor Amsterdam en Utrecht (alleen Rutten x Welling) |
| `chatgpt.json` | Maandelijks zoekvolume van "chatgpt" in Google, Nederland |
| `zoekdata.json` | Zoekvolume, prijs per klik (dollarcent) en AI-antwoord voor de zoekopdrachten op de Google-pagina |
| `reviews.json` | Google-reviews van de vergeleken zaken (alleen Luster; bij Rutten x Welling staan ze in `rapport.html`) |
| `logopaden.json` | Logo's van ChatGPT en Claude (uit de website) |
| `maak.py` + `extra.py` | Bouwen `out.html` uit `rapport.html` en `stijl.css` |
| `pdf.js` | Drukt `out.html` af naar twee pdf's (Playwright, A4): de schermversie en een printversie met witte achtergrond |

## Draaien

```bash
cd tools/ai-visibility-scan/rutten-x-welling-2026-12-03
python3 maak.py                    # schrijft out.html
(cd /tmp && node "$PWD/pdf.js" "$OLDPWD")   # schrijft de pdf in deze map
```

Het rapport gebruikt Helvetica (Light, Regular, Bold). Die staat niet in deze repo, vanwege de licentie. Zet `Helvetica.ttc` uit de gedeelde Drive (fontmap) in `~/.local/share/fonts` en draai `fc-cache -f`. Zonder dat valt Chromium terug op een ander lettertype. Gebruik in de css `Helvetica`, niet `'Helvetica Neue'`: die naam valt op Linux terug op Inter.

Het contactadres komt uit `ADMIN_EMAILS` in `.env.local` (of het pad in `SCAN_ENV`); zonder dat staat er support@jamesrobinson.nl.

## Meting

- Brand Radar-rapport `01a23aed-9eaf-7ba8-9219-aab919988a21` (project 10816525), land nl, maandelijks op ChatGPT, Gemini, Google AI Overviews, Google AI Mode en Claude.
- Eigen vragen ophalen met `prompts: "custom"` (gratis). Zet de frequentie nooit op `off`: dan verdwijnen de antwoorden uit de API.
- Peildatum nulmeting: 3 december 2026. Concurrent "Bouman advocaten" is op 3 december hernoemd naar Boumans Advocaten (boumansadvocaten.nl); `maak.py` herkent Boumans in de nulmeting op naam in de tekst.

## Herhaalscan

Na 60 dagen dezelfde vragen langs dezelfde meetlat: is Rutten x Welling teruggevallen, of zijn concurrenten gestegen? Daarvoor staat een geplande taak op 5 februari 2027.

## Scherm en print

Dezelfde HTML werkt voor beide:

- **Op het scherm** (browser of portaal): de lichtgrijze versie met witte kaarten.
- **Bij printen** (`@media print`): witte pagina's en kaarten met een dunne lijn, zodat de printer niet leegloopt.

`pdf.js` maakt de schermversie met media `screen` en de printversie met media `print`. In het portaal (fase 4) tonen we de HTML of de schermversie, met daarnaast een printknop of de download van de printversie.
