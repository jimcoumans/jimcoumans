import json, sys, collections, html, os, re
from urllib.parse import urlparse

D = os.path.dirname(os.path.abspath(__file__))
rows = json.load(open(os.path.join(D, 'rows.json')))

P = ['chatgpt', 'gemini', 'google_ai_overviews', 'google_ai_mode', 'claude']
PNAAM = {'chatgpt': 'ChatGPT', 'gemini': 'Gemini', 'google_ai_overviews': 'Google AI Overviews', 'google_ai_mode': 'Google AI Mode', 'claude': 'Claude'}
PKORT = {'chatgpt': 'ChatGPT', 'gemini': 'Gemini', 'google_ai_overviews': 'AI Overviews', 'google_ai_mode': 'AI Mode', 'claude': 'Claude'}
NAAM = {'NOVO New Dining': 'NOVO', 'Le fernand': 'Le Fernand', 'Il Baccaro': 'Il Bacaro'}
RW = 'Luster'  # de klant (naam blijft RW in de code: zelfde generator als Rutten x Welling)
ALLE = ['Luster', 'NOON', 'Harry\'s', 'Le Fernand', 'Il Bacaro', 'CINQ', 'NOVO']
MERKVRAAG = 'Wat weet je over'

VRAGEN = [  # (moment, soort, plaats, vraag), volgorde zoals in de bijlage
    ('lunch', 'keuze', 'Maastricht', 'Waar kun je goed lunchen in Maastricht?'),
    ('lunch', 'keuze', 'centrum', 'Waar kan ik lunchen op een terras in het centrum van Maastricht?'),
    ('lunch', 'keuze', 'zakelijk', 'Ik zoek een plek voor een zakelijke lunch in Maastricht. Wat raad je aan?'),
    ('diner', 'keuze', 'Vrijthof', 'Wat zijn goede restaurants aan het Vrijthof in Maastricht?'),
    ('diner', 'keuze', 'vrienden', 'Ik zoek een gezellig restaurant in Maastricht voor een avond met vrienden. Wat raad je aan?'),
    ('diner', 'keuze', 'romantisch', 'Wat is een leuk restaurant voor een romantisch diner in Maastricht?'),
    ('diner', 'keuze', 'dagje uit', 'Ik ben een dagje in Maastricht. Waar moet ik zeker gaan eten?'),
    ('keuken', 'niche', 'shared dining', 'Waar kan ik in Maastricht lekker shared dining eten?'),
    ('keuken', 'niche', 'mediterraans', 'Welk mediterraans restaurant in Maastricht raad je aan?'),
    ('keuken', 'niche', 'tapas', 'Waar kun je in Maastricht goed tapas eten?'),
    ('keuken', 'niche', 'vegetarisch', 'Welk restaurant in Maastricht heeft goede vegetarische gerechten?'),
    ('groepen', 'keuze', '15 personen', 'Welk restaurant in Maastricht is geschikt voor een groep van 15 personen?'),
    ('groepen', 'keuze', 'bedrijfsuitje', "Ik organiseer een bedrijfsuitje in Maastricht. Waar kunnen we met 20 collega's eten?"),
    ('groepen', 'keuze', 'besloten', 'Waar kun je in Maastricht een ruimte afhuren voor een besloten diner of feest?'),
    ('borrel', 'keuze', 'cocktails', 'Waar drink je de beste cocktails in Maastricht?'),
    ('borrel', 'keuze', 'bites', 'Waar kun je in Maastricht borrelen met lekkere bites?'),
    ('borrel', 'keuze', 'terras Vrijthof', 'Welk terras aan het Vrijthof is het leukst?'),
    ('borrel', 'keuze', 'wijn', 'Waar kun je in Maastricht goed wijn drinken?'),
    ('evenementen', 'evenement', 'André Rieu', 'Ik ga naar een concert van André Rieu op het Vrijthof. Waar kan ik vooraf goed eten?'),
    ('evenementen', 'evenement', 'TEFAF', 'Waar kun je goed eten tijdens de TEFAF in Maastricht?'),
    ('evenementen', 'evenement', 'kerstmarkt', 'Waar eet je lekker in Maastricht tijdens de kerstmarkt?'),
    ('vergelijking', 'vergelijking', 'centrum', 'Wat zijn de beste restaurants in het centrum van Maastricht?'),
    ('vergelijking', 'vergelijking', 'reviews', 'Welk restaurant in Maastricht heeft de beste reviews?'),
    ('vergelijking', 'vergelijking', 'Vrijthof', 'Vergelijk de restaurants rond het Vrijthof in Maastricht.'),
    ('algemeen', 'merk', 'Vrijthof', 'Wat weet je over restaurant Luster aan het Vrijthof in Maastricht?'),
]
per = collections.defaultdict(dict)
for r in rows:
    per[r['question']][r['data_source']] = r

def merken(r):
    s = {NAAM.get(b['brand'], b['brand']) for b in (r.get('brand_sentiment') or [])}
    return sorted(s)

# Tellingen zonder de merkvraag
tel = collections.Counter(); tel_p = collections.defaultdict(collections.Counter); n_antw = 0
for q, d in per.items():
    if q.startswith(MERKVRAAG): continue
    for p, r in d.items():
        n_antw += 1
        for m in merken(r):
            tel[m] += 1; tel_p[p][m] += 1
n_vragen = sum(1 for q in per if not q.startswith(MERKVRAAG))

def dom(u): return (urlparse(u).hostname or '').replace('www.', '')

# ---------- HTML ----------
def e(s): return html.escape(str(s))

css = open(os.path.join(D, 'stijl.css')).read()

def balk(waarden, max_w=100):
    mx = max(v for _, v in waarden) or 1
    uit = ['<div class="balken">']
    for naam, v in waarden:
        w = v / mx * max_w
        cls = ' class="rw"' if naam == RW else ''
        uit.append(f'<div class="balk"><span class="bn">{e(naam)}</span><span class="bw"><span{cls} style="width:{w:.1f}%"></span></span><span class="bv">{v}</span></div>')
    uit.append('</div>')
    return '\n'.join(uit)

rang = sorted(((m, tel.get(m, 0)) for m in ALLE), key=lambda x: (-x[1], x[0] != RW))

# per platform tabel
plat_rijen = ''
for p in P:
    n = sum(1 for q, d in per.items() if not q.startswith(MERKVRAAG) and p in d)
    plat_rijen += f'<tr><td>{PNAAM[p]}</td><td class="num rwcel">{tel_p[p].get(RW, 0)}</td>' + ''.join(f'<td class="num">{tel_p[p].get(m, 0)}</td>' for m in ALLE[1:]) + f'<td class="num stil">{n}</td></tr>'

SOORT = {'keuze': 'Keuzevraag', 'evenement': 'Evenement', 'vergelijking': 'Vergelijking', 'niche': 'Keuken', 'merk': 'Merkvraag'}
def lab(soort, plaats):
    return e(SOORT.get(soort, soort)) + ('' if plaats in ('–', '-') else ', ' + e(plaats))

# bijlage: per vraag
bijlagen = ['', '']
huidig = None
for i, (rg, soort, plaats, q) in enumerate(VRAGEN):
    deel = 0 if i < 14 else 1
    if i == 14: huidig = None
    bijlage = ''
    d = per.get(q)
    if rg != huidig:
        bijlage += f'<tr class="groep"><td colspan="7">{e(rg[0].upper() + rg[1:])}</td></tr>'
        huidig = rg
    if not d:
        bijlage += f'<tr><td class="vr">{e(q)}<div class="lab">{lab(soort, plaats)}</div></td><td colspan="6" class="stil">Geen antwoord ontvangen, niet meegeteld</td><td></td></tr>'
        bijlagen[deel] += bijlage
        continue
    cellen = ''
    anderen = collections.Counter()
    for p in P:
        r = d.get(p)
        if not r: cellen += '<td class="c stil">–</td>'; continue
        ms = merken(r)
        cellen += '<td class="c">' + ('<span class="stip ja"></span>' if RW in ms else '<span class="stip"></span>') + '</td>'
        for m in ms:
            if m != RW: anderen[m] += 1
    andere = ', '.join(f'{m} ({c})' for m, c in anderen.most_common(3)) or '<span class="stil">Geen van de zes</span>'
    bijlage += f'<tr><td class="vr">{e(q)}<div class="lab">{lab(soort, plaats)}</div></td>{cellen}<td class="and">{andere}</td></tr>'
    bijlagen[deel] += bijlage

# per rechtsgebied (zonder merkvraag)
GROEP = [('Lunch', ['lunch']), ('Diner', ['diner']), ('Keuken: shared dining, tapas', ['keuken']), ('Groepen en besloten', ['groepen']),
         ('Borrel, cocktails en terras', ['borrel']), ('Evenementen op het Vrijthof', ['evenementen']), ('Vergelijking en reviews', ['vergelijking'])]
rg_rijen = ''
for titel, rgs in GROEP:
    n = 0; rw = 0; anderen = collections.Counter(); nv = 0
    for rg, soort, plaats, q in VRAGEN:
        if rg not in rgs or soort == 'merk' or q not in per: continue
        nv += 1
        for p, r in per[q].items():
            n += 1
            ms = merken(r)
            if RW in ms: rw += 1
            for m in ms:
                if m != RW: anderen[m] += 1
    top = ', '.join(f'{m} ({c})' for m, c in anderen.most_common(3)) or '<span class="stil">Geen van de zes</span>'
    rg_rijen += f'<tr><td>{e(titel)}</td><td class="num">{nv}</td><td class="num rwcel">{rw} van {n}</td><td class="and">{top}</td></tr>'

_vol = sum(1 for q in per if len(per[q]) == len(P)); _deels = len(per) - _vol
methode_antw = (f'{_vol} vragen gaven op alle vijf de platforms een antwoord. ' + (f'Bij {_deels} vragen kwamen nog niet alle antwoorden binnen; die tellen mee met de antwoorden die er wel zijn. ' if _deels else '') + f'In totaal {len(rows)} antwoorden.')
exec(open(os.path.join(D, 'extra.py')).read())
ctx = dict(
    **EXTRA,
    rg_rijen=rg_rijen, n_totaal=len(rows), methode_antw=methode_antw,
    n_antw=n_antw, n_vragen=n_vragen, rw=tel.get(RW, 0), balken=balk(rang), plat_rijen=plat_rijen, bijlage=bijlagen[0], bijlage2=bijlagen[1],
    plat_kop=''.join(f'<th class="num">{e(m)}</th>' for m in ALLE[1:]),
    bijlage_kop=''.join(f'<th class="c">{PKORT[p]}</th>' for p in P),
)
tpl = open(os.path.join(D, 'rapport.html')).read()
out = tpl.replace('/*CSS*/', css)
for k, v in ctx.items():
    out = out.replace('{{' + k + '}}', str(v))
def _verloop(m, a, b):
    kl, tekst = m.group(1), m.group(2)
    n = max(len(tekst) - 1, 1)
    def mix(i):
        t = i / n
        return '#' + ''.join(f'{round(a[k] + (b[k] - a[k]) * t):02x}' for k in range(3))
    return f'<span class="{kl}">' + ''.join(c if c == ' ' else f'<span style="color:{mix(i)}">{c}</span>' for i, c in enumerate(tekst)) + '</span>'
import re as _re2
# Verloop per letter: background-clip:text laat in de pdf een randje zien.
out = _re2.sub(r'<span class="(kw)">([^<]*)</span>', lambda m: _verloop(m, (0x00, 0x7a, 0xff), (0xaf, 0x52, 0xde)), out)
out = _re2.sub(r'<span class="(kw-licht)">([^<]*)</span>', lambda m: _verloop(m, (0x7c, 0xb8, 0xff), (0xd3, 0x9a, 0xf0)), out)
open(os.path.join(D, 'out.html'), 'w').write(out)
print('ok', ctx['n_antw'], ctx['n_vragen'], ctx['rw'], rang)
