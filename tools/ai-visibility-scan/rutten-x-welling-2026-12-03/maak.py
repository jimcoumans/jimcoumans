import json, sys, collections, html, os, re
from urllib.parse import urlparse

D = os.path.dirname(os.path.abspath(__file__))
rows = json.load(open(os.path.join(D, 'rows.json')))

P = ['chatgpt', 'gemini', 'google_ai_overviews', 'google_ai_mode', 'claude']
PNAAM = {'chatgpt': 'ChatGPT', 'gemini': 'Gemini', 'google_ai_overviews': 'Google AI Overviews', 'google_ai_mode': 'Google AI Mode', 'claude': 'Claude'}
PKORT = {'chatgpt': 'ChatGPT', 'gemini': 'Gemini', 'google_ai_overviews': 'AI Overviews', 'google_ai_mode': 'AI Mode', 'claude': 'Claude'}
NAAM = {
    'Rutten x Welling Advocaten': 'Rutten x Welling', 'Sijben & partners advocaten': 'Sijben & Partners',
    'AdvocatenGroep Lückers': 'Lückers', 'Paulussen Advocaten': 'Paulussen', 'Sterk Ummelen advocaten': 'Sterk Ummelen',
    'Thuis & Partners': 'Thuis & Partners', 'Quattro Advocaten': 'Quattro', 'Bouman advocaten': 'Boumans',
}
RW = 'Rutten x Welling'
ALLE = ['Rutten x Welling', 'Sijben & Partners', 'Lückers', 'Paulussen', 'Sterk Ummelen', 'Thuis & Partners', 'Quattro', 'Boumans']

VRAGEN = [  # volgorde en labels zoals opgesteld
    ('ondernemingsrecht', 'categorie', 'Heerlen', 'Welk advocatenkantoor in Heerlen is goed voor ondernemers?'),
    ('ondernemingsrecht', 'categorie', 'Zuid-Limburg', 'Ik wil een bedrijf overnemen in Zuid-Limburg. Welke advocaat kan me daarbij helpen?'),
    ('ondernemingsrecht', 'vergelijking', 'Heerlen en Maastricht', 'Vergelijk advocatenkantoren in Heerlen en Maastricht voor ondernemingsrecht.'),
    ('ondernemingsrecht', 'probleem', '–', 'Ik heb een conflict met mijn medeaandeelhouder. Wat kan ik doen?'),
    ('arbeidsrecht', 'categorie', 'Heerlen', 'Ik zoek een arbeidsrechtadvocaat in Heerlen. Welke kantoren raad je aan?'),
    ('arbeidsrecht', 'categorie', 'Sittard', 'Wat is een goede advocaat arbeidsrecht in Sittard?'),
    ('arbeidsrecht', 'probleem', '–', 'Mijn werkgever wil mij ontslaan. Wat moet ik doen en heb ik een advocaat nodig?'),
    ('arbeidsrecht', 'niche', 'grensregio', 'Ik woon in Zuid-Limburg en werk in Duitsland. Welke advocaat helpt bij een arbeidsconflict over de grens?'),
    ('contractenrecht', 'categorie', 'Heerlen', 'Welke advocaat in Heerlen kan mijn algemene voorwaarden en contracten controleren?'),
    ('contractenrecht', 'categorie', 'Sittard', 'Ik ben ondernemer in Sittard en heb een conflict met een leverancier. Welke advocaat raad je aan?'),
    ('contractenrecht', 'probleem', 'Limburg', 'Een klant betaalt zijn facturen niet. Hoe pak ik dat aan als ondernemer in Limburg?'),
    ('familierecht', 'categorie', 'Parkstad', 'Welke advocaat in Parkstad is gespecialiseerd in echtscheidingen?'),
    ('familierecht', 'categorie', 'Maastricht', 'Wat is een goede echtscheidingsadvocaat in Maastricht?'),
    ('familierecht', 'probleem', '–', 'We gaan scheiden en hebben samen een bedrijf. Waar moet ik op letten?'),
    ('sport en recht', 'niche', 'Limburg', 'Welke advocaat in Limburg is gespecialiseerd in sportrecht?'),
    ('sport en recht', 'categorie', 'Zuid-Limburg', 'Welk advocatenkantoor in Zuid-Limburg helpt sportclubs en verenigingen met juridische vragen?'),
    ('sport en recht', 'probleem', '–', 'Ik ben profsporter en mijn club wil mijn contract ontbinden. Welke advocaat kan me helpen?'),
    ('insolventierecht', 'categorie', 'Limburg', 'Welke advocatenkantoren in Limburg treden op als curator bij faillissementen?'),
    ('huurrecht', 'probleem', '–', 'Mijn verhuurder wil de huur van mijn bedrijfspand opzeggen. Wat zijn mijn rechten?'),
    ('aansprakelijkheidsrecht', 'categorie', 'Valkenburg', 'Welke advocaat in de buurt van Valkenburg helpt bij een schadeclaim?'),
    ('bestuursrecht', 'categorie', 'Limburg', 'Welke advocaat in Limburg helpt bij een conflict met de gemeente over een vergunning?'),
    ('privacyrecht', 'categorie', 'Maastricht', 'Welke advocaat in Maastricht heeft ervaring met privacyrecht en de AVG?'),
    ('algemeen', 'vergelijking', 'Zuid-Limburg', 'Wat zijn de beste advocatenkantoren in Zuid-Limburg voor het mkb?'),
    ('algemeen', 'vergelijking', 'Parkstad', 'Welk advocatenkantoor in Parkstad heeft de beste reviews?'),
    ('algemeen', 'merk', 'Heerlen', 'Wat weet je over Rutten x Welling Advocaten in Heerlen?'),
]

per = collections.defaultdict(dict)
for r in rows:
    per[r['question']][r['data_source']] = r

def merken(r):
    s = {NAAM.get(b['brand'], b['brand']) for b in (r.get('brand_sentiment') or [])}
    # De meting volgde 'Bouman advocaten'; het kantoor heet Boumans Advocaten. Herken de naam in de tekst.
    if re.search(r'Boumans', r.get('response') or ''): s.add('Boumans')
    return sorted(s)

# Tellingen zonder de merkvraag
tel = collections.Counter(); tel_p = collections.defaultdict(collections.Counter); n_antw = 0
for q, d in per.items():
    if q.startswith('Wat weet je over'): continue
    for p, r in d.items():
        n_antw += 1
        for m in merken(r):
            tel[m] += 1; tel_p[p][m] += 1
n_vragen = sum(1 for q in per if not q.startswith('Wat weet je over'))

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
    n = sum(1 for q, d in per.items() if not q.startswith('Wat weet je over') and p in d)
    plat_rijen += f'<tr><td>{PNAAM[p]}</td><td class="num rwcel">{tel_p[p].get(RW, 0)}</td>' + ''.join(f'<td class="num">{tel_p[p].get(m, 0)}</td>' for m in ALLE[1:8]) + f'<td class="num stil">{n}</td></tr>'

SOORT = {'categorie': 'Keuzevraag', 'probleem': 'Probleemvraag', 'vergelijking': 'Vergelijking', 'niche': 'Nichevraag', 'merk': 'Merkvraag'}
def lab(soort, plaats):
    return e(SOORT.get(soort, soort)) + ('' if plaats in ('–', '-') else ', ' + e(plaats))

# bijlage: per vraag
bijlagen = ['', '']
huidig = None
for i, (rg, soort, plaats, q) in enumerate(VRAGEN):
    deel = 0 if i < 12 else 1
    if i == 12: huidig = None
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
    andere = ', '.join(f'{m} ({c})' for m, c in anderen.most_common(3)) or '<span class="stil">Geen van de zeven</span>'
    bijlage += f'<tr><td class="vr">{e(q)}<div class="lab">{lab(soort, plaats)}</div></td>{cellen}<td class="and">{andere}</td></tr>'
    bijlagen[deel] += bijlage

# per rechtsgebied (zonder merkvraag)
GROEP = [('Sport en recht', ['sport en recht']), ('Ondernemingsrecht', ['ondernemingsrecht']), ('Contractenrecht', ['contractenrecht']),
         ('Arbeidsrecht', ['arbeidsrecht']), ('Familierecht', ['familierecht']), ('Insolventie (curator)', ['insolventierecht']),
         ('Huur, bestuur, privacy, schade', ['huurrecht', 'aansprakelijkheidsrecht', 'bestuursrecht', 'privacyrecht']),
         ('Algemeen: mkb en reviews', ['algemeen'])]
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
    top = ', '.join(f'{m} ({c})' for m, c in anderen.most_common(3)) or '<span class="stil">Geen van de zeven</span>'
    rg_rijen += f'<tr><td>{e(titel)}</td><td class="num">{nv}</td><td class="num rwcel">{rw} van {n}</td><td class="and">{top}</td></tr>'

exec(open(os.path.join(D, 'extra.py')).read())
ctx = dict(
    **EXTRA,
    rg_rijen=rg_rijen,
    n_antw=n_antw, n_vragen=n_vragen, rw=tel.get(RW, 0), balken=balk(rang), plat_rijen=plat_rijen, bijlage=bijlagen[0], bijlage2=bijlagen[1],
    plat_kop=''.join(f'<th class="num">{e(m)}</th>' for m in ALLE[1:8]),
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
