# Grafieken, regiovergelijking en makergegevens. Wordt door maak.py ingelezen.
import re as _re
EXTRA = {}
def nl(x, d=1): return f'{x:,.{d}f}'.replace(',', 'X').replace('.', ',').replace('X', '.')

# --- grafiek 1: zoekopdrachten 'chatgpt' per maand ---
serie = json.load(open(os.path.join(D, 'chatgpt.json')))
W, H, L, R, T, B = 560, 190, 44, 70, 12, 24
mx = 10_000_000
def X(i): return L + i * (W - L - R) / (len(serie) - 1)
def Y(v): return T + (H - T - B) * (1 - v / mx)
pts = ' '.join(f'{X(i):.1f},{Y(v):.1f}' for i, (_, v) in enumerate(serie))
g = [f'<svg viewBox="0 0 {W} {H}" xmlns="http://www.w3.org/2000/svg" font-family="Helvetica, Liberation Sans, Arial, sans-serif">',
     '<defs><linearGradient id="vl" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#007AFF" stop-opacity=".18"/><stop offset="1" stop-color="#007AFF" stop-opacity="0"/></linearGradient>',
     '<linearGradient id="ln" x1="0" x2="1"><stop offset="0" stop-color="#007AFF"/><stop offset="1" stop-color="#AF52DE"/></linearGradient></defs>']
for v in [0, 2.5e6, 5e6, 7.5e6, 10e6]:
    g.append(f'<line x1="{L}" x2="{W-R}" y1="{Y(v):.1f}" y2="{Y(v):.1f}" stroke="#E5E5EA" stroke-width="1"/>')
    g.append(f'<text x="{L-6}" y="{Y(v)+3:.1f}" font-size="8.5" fill="#6E6E73" text-anchor="end">{"0" if v==0 else nl(v/1e6, 1 if v%1e6 else 0)+" mln"}</text>')
for i, (m, _) in enumerate(serie):
    if m.endswith('-01'):
        g.append(f'<text x="{X(i):.1f}" y="{H-8}" font-size="8.5" fill="#6E6E73" text-anchor="middle">{m[:4]}</text>')
        g.append(f'<line x1="{X(i):.1f}" x2="{X(i):.1f}" y1="{H-B}" y2="{H-B+3}" stroke="#C8C8CD"/>')
g.append(f'<polygon points="{X(0):.1f},{Y(0):.1f} {pts} {X(len(serie)-1):.1f},{Y(0):.1f}" fill="url(#vl)"/>')
g.append(f'<polyline points="{pts}" fill="none" stroke="url(#ln)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>')
lx, ly = X(len(serie)-1), Y(serie[-1][1])
g.append(f'<circle cx="{lx:.1f}" cy="{ly:.1f}" r="3.5" fill="#AF52DE" stroke="#fff" stroke-width="2"/>')
g.append(f'<text x="{lx+8:.1f}" y="{ly-2:.1f}" font-size="10" fill="#1D1D1F">{nl(serie[-1][1]/1e6)} mln</text><text x="{lx+8:.1f}" y="{ly+10:.1f}" font-size="8" fill="#6E6E73">nov 2026</text>')
g.append(f'<circle cx="{X(0):.1f}" cy="{Y(0):.1f}" r="3" fill="#007AFF" stroke="#fff" stroke-width="1.5"/>')
pass  # label bij de start weggelaten: staat in de ondertitel
g.append('</svg>')
EXTRA['grafiek_chatgpt'] = '\n'.join(g)

# --- grafiek 2 en 3: CBS, 2025 tegenover 2026 ---
def paren(data, mxv=80, W=255, H=150):
    L, B, T = 4, 30, 14
    n = len(data); bw = 15; gap = 3
    sl = (W - L) / n
    o = [f'<svg viewBox="0 0 {W} {H}" xmlns="http://www.w3.org/2000/svg" font-family="Helvetica, Liberation Sans, Arial, sans-serif">']
    yb = H - B
    o.append(f'<line x1="0" x2="{W}" y1="{yb}" y2="{yb}" stroke="#C8C8CD"/>')
    for i, (lab, a, b) in enumerate(data):
        cx = L + sl * i + sl / 2
        for j, (v, kl) in enumerate([(a, '#A9C9F5'), (b, '#007AFF')]):
            x = cx - bw - gap/2 if j == 0 else cx + gap/2
            h = (yb - T) * v / mxv
            o.append(f'<path d="M{x:.1f},{yb} V{yb-h+2:.1f} Q{x:.1f},{yb-h:.1f} {x+2:.1f},{yb-h:.1f} H{x+bw-2:.1f} Q{x+bw:.1f},{yb-h:.1f} {x+bw:.1f},{yb-h+2:.1f} V{yb} Z" fill="{kl}"/>')
            o.append(f'<text x="{x+bw/2:.1f}" y="{yb-h-3:.1f}" font-size="{7.5 if j==0 else 8.5}" fill="{"#6E6E73" if j==0 else "#1D1D1F"}" text-anchor="middle">{nl(v,0)}%</text>')
        for k, regel in enumerate(lab.split('|')):
            o.append(f'<text x="{cx:.1f}" y="{yb+11+k*9}" font-size="7.8" fill="#6E6E73" text-anchor="middle">{regel}</text>')
    o.append('</svg>')
    return '\n'.join(o)
EXTRA['grafiek_personen'] = paren([('Iedereen|12+', 41.4, 53.7), ('35 tot 45|jaar', 51.4, 66.9), ('45 tot 55|jaar', 46.4, 60.1), ('55 tot 65|jaar', 25.9, 43.2), ('65 tot 75|jaar', 11.0, 22.3)])
EXTRA['grafiek_bedrijven'] = paren([('Alle|bedrijven', 18, 41), ('2 tot 10|werkzame pers.', 15, 37), ('10 tot 50|werkzame pers.', 28, 55), ('Zakelijke|diensten', 34, 54)])

# --- regiovergelijking ---
from urllib.parse import urlparse as _up
GIDS = set('''advowijzer.nl legalrank.nl google.com trustoo.nl advocaatindebuurt.nl advocatenkantoren.nl juristi.nl zoekeenadvocaat.advocatenorde.nl advocatenorde.nl nl.linkedin.com topamsterdam.online amsterdamsbeste.nl advocaatportal.nl echtscheiding-wijzer.nl rechtwijzer.nl nationaletelefoongids.nl locallista.com lawzana.com lawspot.nl advocatengids.net mkb-bedrijvengids.nl legalista.nl nl.trustpilot.com scheidingsinformatie.nl allesoverscheiding.nl advocaat-kosten.nl verder-online.nl juristenblog.nl juridisch.nl pointer.kro-ncrv.nl pure.uva.nl magazine.advocatenblad.nl files.advocatenblad.nl tweedekamer.nl verenigingfas.nl zuidhollandbereikbaar.nl webservices.tangram.nl blocks.mvmm.nl mkblimburg.nl fo-jaarcongres.nl commissiemer.nl static1.squarespace.com reshark.io vbk.nl lnsc.nl'''.split())
PLR = ['chatgpt', 'claude', 'google_ai_mode']
HQ = {'Ik zoek een arbeidsrechtadvocaat in Heerlen. Welke kantoren raad je aan?', 'Welke advocaat in Heerlen kan mijn algemene voorwaarden en contracten controleren?',
      'Wat is een goede echtscheidingsadvocaat in Maastricht?', 'Welke advocaat in Parkstad is gespecialiseerd in echtscheidingen?'}
regio = json.load(open(os.path.join(D, 'regio.json')))
def _reg(q):
    for p in ['Amsterdam', 'Utrecht']:
        if p in q: return p
    return 'Zuid-Limburg'
_alle = [r for r in regio if r['data_source'] in PLR] + [r for r in rows if r['question'] in HQ and r['data_source'] in PLR]
rg_rij = ''
for k in ['Amsterdam', 'Utrecht', 'Zuid-Limburg']:
    rs = [r for r in _alle if _reg(r['question']) == k]
    c = collections.Counter(); per_antw = []
    for r in rs:
        ks = {(_up(l['url']).hostname or '').replace('www.', '') for l in r.get('links') or []} - GIDS
        c.update(ks); per_antw.append(len(ks))
    tot = sum(c.values()); top3 = sum(v for _, v in c.most_common(3))
    cls = ' class="rwcel"' if k == 'Zuid-Limburg' else ''
    rg_rij += f'<tr><td{cls}>{k}</td><td class="num">{len(rs)}</td><td class="num">{nl(sum(per_antw)/len(per_antw))}</td><td class="num">{len(c)}</td><td class="num">{round(100*top3/tot)}%</td></tr>'
EXTRA['regio_rijen'] = rg_rij

# --- contact van de maker ---
_mail = 'support@jamesrobinson.nl'
try:
    for line in open(os.environ.get('SCAN_ENV', os.path.join(D, '..', '..', '..', '.env.local'))):
        if line.startswith('ADMIN_EMAILS'):
            for a in line.split('=', 1)[1].strip().strip('"').split(','):
                if a.strip().lower().startswith('jim@'): _mail = a.strip()
except Exception: pass
EXTRA['mail'] = _mail
EXTRA['img'] = 'img'

# --- omslag: stippenbol als vector (geen css-masker: dat rastert in pdf-lezers) ---
import math, random
_o = ['<svg class="bol" viewBox="0 0 135 135" xmlns="http://www.w3.org/2000/svg">']
_st = 3.6
for i in range(int(135 / _st) + 1):
    for j in range(int(135 / _st) + 1):
        x, y = 1.8 + i * _st, 1.8 + j * _st
        if (x - 67.5) ** 2 + (y - 67.5) ** 2 > 67.5 ** 2: continue
        d = math.hypot(x - 54, y - 54) / 135
        a = max(0.0, min(1.0, (0.62 - d) / 0.34))
        if a < 0.04: continue
        _o.append(f'<circle cx="{x:.2f}" cy="{y:.2f}" r="0.5" fill="#007AFF" fill-opacity="{0.6*a:.2f}"/>')
_o.append('</svg>')
EXTRA['cover_bol'] = ''.join(_o)

# --- omslag: logo's van de AI-platforms ---
_lp = json.load(open(os.path.join(D, 'logopaden.json')))
_G = ('<path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>'
      '<path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.990 20.53 7.7 23 12 23z"/>'
      '<path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>'
      '<path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.150C17.45 2.09 14.97 1 12 1 7.7 1 3.990 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>')
_GEM = ('<defs><linearGradient id="gem{n}" x1="0" y1="1" x2="1" y2="0"><stop offset="0%" stop-color="#1A73E8"/><stop offset="50%" stop-color="#4796E3"/>'
        '<stop offset="82%" stop-color="#9177C7"/><stop offset="100%" stop-color="#D96570"/></linearGradient></defs>'
        '<path fill="url(#gem{n})" d="M12 0C12 6.627 6.627 12 0 12c6.627 0 12 5.373 12 12 0-6.627 5.373-12 12-12-6.627 0-12-5.373-12-12Z"/>')
def _svg(binnen): return f'<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">{binnen}</svg>'
def _googleai(n): return f'<svg viewBox="-2 -5 29 29" xmlns="http://www.w3.org/2000/svg">{_G}<g transform="translate(15.5 -4.5) scale(0.42)">{_GEM.format(n=n)}</g></svg>'
_logos = [
    ('ChatGPT', _svg(f'<path fill="#1D1D1F" d="{_lp["ChatGPT"]["pad"]}"/>')),
    ('Gemini', _svg(_GEM.format(n=1))),
    ('AI Overviews', _googleai(2)),
    ('AI Mode', _googleai(3)),
    ('Claude', _svg(f'<path fill="{_lp["Claude"]["kleur"]}" d="{_lp["Claude"]["pad"]}"/>')),
]
EXTRA['cover_logos'] = ''.join(f'<div class="ai-logo"><span class="tegel">{s}</span><span class="naam">{n}</span></div>' for n, s in _logos)

# --- Venn: AI, Social en Search, zonder raster ---
def _venn():
    r = 150.0; dd = 159.0
    C = {'AI': (300.0, 215.0), 'Social': (300 - dd / 2, 215 + dd * math.sqrt(3) / 2), 'Search': (300 + dd / 2, 215 + dd * math.sqrt(3) / 2)}
    cx = sum(p[0] for p in C.values()) / 3; cy = sum(p[1] for p in C.values()) / 3
    def snij(a, b):
        (x0, y0), (x1, y1) = C[a], C[b]
        d = math.hypot(x1 - x0, y1 - y0); h = math.sqrt(r * r - (d / 2) ** 2)
        mx, my = (x0 + x1) / 2, (y0 + y1) / 2; ux, uy = (x1 - x0) / d, (y1 - y0) / d
        return [(mx - uy * h, my + ux * h), (mx + uy * h, my - ux * h)]
    paren = [('AI', 'Social'), ('AI', 'Search'), ('Social', 'Search')]
    binnen = {}; knopen = []
    for a, b in paren:
        p = snij(a, b); p.sort(key=lambda q: math.hypot(q[0] - cx, q[1] - cy))
        binnen[(a, b)] = p[0]; knopen += p
    rnd = random.Random(7)
    o = ['<svg viewBox="0 0 600 600" xmlns="http://www.w3.org/2000/svg" font-family="Helvetica, Arial, sans-serif">']
    for (x, y) in C.values():
        o.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{r}" fill="none" stroke="#FFFFFF" stroke-opacity=".55" stroke-width="1.3"/>')
        for f in (0.715, 0.43):
            o.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{r*f:.1f}" fill="none" stroke="#FFFFFF" stroke-opacity=".16" stroke-width="1"/>')
    # verspreide blokjes
    for (x, y) in C.values():
        for _ in range(26):
            a = rnd.uniform(0, 2 * math.pi); d = r * math.sqrt(rnd.uniform(0.15, 1.0)) * 0.97
            px, py = x + d * math.cos(a), y + d * math.sin(a); s = rnd.uniform(5, 8)
            o.append(f'<rect x="{px-s/2:.1f}" y="{py-s/2:.1f}" width="{s:.1f}" height="{s:.1f}" fill="#FFFFFF" fill-opacity="{rnd.uniform(.1,.24):.2f}"/>')
    A = binnen[('Social', 'Search')]; B = binnen[('AI', 'Search')]; Cc = binnen[('AI', 'Social')]
    pad = f'M{A[0]:.1f},{A[1]:.1f} A{r},{r} 0 0 0 {B[0]:.1f},{B[1]:.1f} A{r},{r} 0 0 0 {Cc[0]:.1f},{Cc[1]:.1f} A{r},{r} 0 0 0 {A[0]:.1f},{A[1]:.1f} Z'
    o.append(f'<path d="{pad}" fill="#DDE180" fill-opacity=".14" stroke="#DDE180" stroke-width="2.2"/>')
    for _ in range(26):
        px, py = cx + rnd.uniform(-32, 32), cy + rnd.uniform(-30, 34); s = rnd.uniform(5, 8)
        o.append(f'<rect x="{px-s/2:.1f}" y="{py-s/2:.1f}" width="{s:.1f}" height="{s:.1f}" fill="#DDE180" fill-opacity="{rnd.uniform(.35,.8):.2f}"/>')
    for (x, y) in knopen:
        o.append(f'<rect x="{x-5:.1f}" y="{y-5:.1f}" width="10" height="10" fill="#FFFFFF"/>')
    o.append(f'<rect x="{cx-8:.1f}" y="{cy-8:.1f}" width="16" height="16" fill="#FFFFFF"/>')
    ax, ay = C['AI']; sx, sy = C['Social']; ex, ey = C['Search']
    o.append(f'<text x="{ax:.1f}" y="{ay-r+34:.1f}" font-size="17" fill="#FFFFFF" fill-opacity=".9" text-anchor="middle">AI</text>')
    o.append(f'<text x="{sx-r*0.5:.1f}" y="{sy+r*0.32:.1f}" font-size="17" fill="#FFFFFF" fill-opacity=".9" text-anchor="middle">Social</text>')
    o.append(f'<text x="{ex+r*0.5:.1f}" y="{ey+r*0.32:.1f}" font-size="17" fill="#FFFFFF" fill-opacity=".9" text-anchor="middle">Search</text>')
    o.append('</svg>')
    return ''.join(o)
EXTRA['venn'] = _venn()

# --- regio: balken met het aantal kantoren in de antwoorden ---
_rb = [('Utrecht', 50), ('Amsterdam', 41), ('Zuid-Limburg', 33)]
def _rbalk(n, v):
    kl = ' class="rw"' if n == 'Zuid-Limburg' else ''
    return f'<div class="balk"><span class="bn">{n}</span><span class="bw"><span{kl} style="width:{v/50*100:.0f}%"></span></span><span class="bv">{v}</span></div>'
EXTRA['regio_balken'] = '<div class="balken">' + ''.join(_rbalk(n, v) for n, v in _rb) + '</div>'

# --- regio: AI-gebruik per inwoner per provincie (Anthropic Economic Index, mei 2026; bevolking CBS) ---
def _balken(rijen, mx, fmt, hl):
    uit = []
    for n, v in rijen:
        kl = ' class="rw"' if n == hl else ''
        uit.append(f'<div class="balk"><span class="bn">{n}</span><span class="bw"><span{kl} style="width:{v/mx*100:.0f}%"></span></span><span class="bv">{fmt(v)}</span></div>')
    return '<div class="balken">' + ''.join(uit) + '</div>'
EXTRA['prov_balken'] = _balken([('Noord-Holland', 1.91), ('Zuid-Holland', 1.39), ('Utrecht', 0.83), ('Noord-Brabant', 0.65), ('Limburg', 0.58)], 1.91, lambda v: nl(v, 2), 'Limburg')
EXTRA['eu_balken'] = _balken([('Grote steden', 51), ('Kleinere steden en voorsteden', 38), ('Platteland', 31)], 51, lambda v: f'{v}%', '')

# --- factordiagram: AI Visibility in het midden, zes onderdelen eromheen ---
def _factoren():
    W, H = 640, 300
    cx, cy, R = W / 2, H / 2, 120
    namen = [('Identiteit', 'Bedrijfsgegevens'), ('Expertise', 'Content'), ('Techniek', 'Gestructureerde gegevens'),
             ('Reputatie', 'Reviews'), ('Autoriteit', 'Externe bronnen'), ('Vindbaarheid', 'SEO')]
    pos = [(-1, -1), (0, -1), (1, -1), (-1, 1), (0, 1), (1, 1)]
    o = [f'<svg viewBox="0 0 {W} {H}" xmlns="http://www.w3.org/2000/svg" font-family="Helvetica, Arial, sans-serif">',
         '<defs><linearGradient id="fk" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#007AFF"/><stop offset="1" stop-color="#AF52DE"/></linearGradient></defs>']
    punten = []
    for (gx, gy) in pos:
        x = cx + gx * 225; y = cy + gy * 95
        punten.append((x, y))
    for (x, y) in punten:
        o.append(f'<line x1="{cx}" y1="{cy}" x2="{x:.0f}" y2="{y:.0f}" stroke="#A9C9F5" stroke-width="1.5" stroke-dasharray="4 4"/>')
    for (x, y), (n, s) in zip(punten, namen):
        o.append(f'<rect x="{x-82:.0f}" y="{y-27:.0f}" width="164" height="54" rx="12" fill="#FFFFFF" stroke="#D6E4F5" stroke-width="1.2"/>')
        o.append(f'<text x="{x:.0f}" y="{y-3:.0f}" font-size="15" fill="#1D1D1F" text-anchor="middle">{n}</text>')
        o.append(f'<text x="{x:.0f}" y="{y+15:.0f}" font-size="10.5" fill="#6E6E73" text-anchor="middle" font-weight="300">{s}</text>')
    o.append(f'<circle cx="{cx}" cy="{cy}" r="62" fill="url(#fk)"/>')
    o.append(f'<text x="{cx}" y="{cy-2}" font-size="24" fill="#FFFFFF" text-anchor="middle">AI</text>')
    o.append(f'<text x="{cx}" y="{cy+20}" font-size="13" fill="#FFFFFF" text-anchor="middle" font-weight="300">Visibility</text>')
    o.append('</svg>')
    return ''.join(o)
EXTRA['factoren'] = _factoren()

# --- factorpagina v2: sterrenbeeld op de nacht-band ---
def _sterrenbeeld():
    W, H = 640, 300; cx, cy = 320, 150; rx, ry = 218, 108
    knopen = [(-90, 'Expertise', 'Content'), (-30, 'Techniek', 'Gestructureerde gegevens'), (30, 'Vindbaarheid', 'SEO'),
              (90, 'Autoriteit', 'Externe bronnen'), (150, 'Reputatie', 'Reviews'), (-150, 'Identiteit', 'Bedrijfsgegevens')]
    rnd = random.Random(11)
    o = [f'<svg viewBox="0 0 {W} {H}" xmlns="http://www.w3.org/2000/svg" font-family="Helvetica, Arial, sans-serif">',
         '<defs><linearGradient id="orb" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#007AFF"/><stop offset="1" stop-color="#AF52DE"/></linearGradient></defs>']
    # banen
    o.append(f'<ellipse cx="{cx}" cy="{cy}" rx="{rx}" ry="{ry}" fill="none" stroke="#FFFFFF" stroke-opacity=".22" stroke-width="1" stroke-dasharray="3 5"/>')
    for r, op in ((150, .07), (104, .1), (72, .14)):
        o.append(f'<circle cx="{cx}" cy="{cy}" r="{r}" fill="none" stroke="#FFFFFF" stroke-opacity="{op}" stroke-width="1"/>')
    # textuur
    for _ in range(70):
        a = rnd.uniform(0, 2 * math.pi); d = math.sqrt(rnd.uniform(0.05, 1.0))
        x = cx + rx * 1.05 * d * math.cos(a); y = cy + ry * 1.15 * d * math.sin(a); s = rnd.uniform(3.5, 6)
        o.append(f'<rect x="{x-s/2:.1f}" y="{y-s/2:.1f}" width="{s:.1f}" height="{s:.1f}" fill="#FFFFFF" fill-opacity="{rnd.uniform(.06,.18):.2f}"/>')
    pts = []
    for hoek, n, s in knopen:
        t = math.radians(hoek); x = cx + rx * math.cos(t); y = cy + ry * math.sin(t); pts.append((x, y, hoek, n, s))
        o.append(f'<line x1="{cx}" y1="{cy}" x2="{x:.1f}" y2="{y:.1f}" stroke="#FFFFFF" stroke-opacity=".28" stroke-width="1"/>')
    # gloed en kern
    for r, op in ((62, .10), (54, .16), (47, .25)):
        o.append(f'<circle cx="{cx}" cy="{cy}" r="{r}" fill="#7CB8FF" fill-opacity="{op}"/>')
    o.append(f'<circle cx="{cx}" cy="{cy}" r="41" fill="url(#orb)"/>')
    o.append(f'<text x="{cx}" y="{cy-1}" font-size="19" fill="#FFFFFF" text-anchor="middle">AI</text>')
    o.append(f'<text x="{cx}" y="{cy+15}" font-size="10.5" fill="#FFFFFF" fill-opacity=".9" text-anchor="middle" font-weight="300">Visibility</text>')
    for x, y, hoek, n, s in pts:
        o.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="11" fill="none" stroke="#FFFFFF" stroke-opacity=".3"/>')
        o.append(f'<rect x="{x-5:.1f}" y="{y-5:.1f}" width="10" height="10" fill="#FFFFFF"/>')
        if hoek in (-90, 90):
            tx, anchor = x + 20, 'start'
        elif abs(hoek) < 90:
            tx, anchor = x + 20, 'start'
        else:
            tx, anchor = x - 20, 'end'
        o.append(f'<text x="{tx:.1f}" y="{y-1:.1f}" font-size="14" fill="#FFFFFF" text-anchor="{anchor}">{n}</text>')
        o.append(f'<text x="{tx:.1f}" y="{y+13:.1f}" font-size="9.5" fill="#A9C9F5" text-anchor="{anchor}" font-weight="300">{s}</text>')
    o.append('</svg>')
    return ''.join(o)
EXTRA['factoren'] = _sterrenbeeld()

# --- squircles met iconen (lijniconen in de stijl van de website) ---
ICOON = {
    'Identiteit': '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="11" r="2.4"/><path d="M5.6 16.2a3.4 3.4 0 0 1 6.8 0M15 10h3M15 14h3"/>',
    'Expertise': '<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5M10 13h6M10 17h4"/>',
    'Techniek': '<path d="m9 8-5 4 5 4M15 8l5 4-5 4"/>',
    'Reputatie': '<path d="m12 3 2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.5 6.7 19.4l1.2-6L3.4 9.3l6-.7z"/>',
    'Autoriteit': '<path d="M12 3 4 7v5c0 5 3.5 8 8 9 4.5-1 8-4 8-9V7z"/><path d="m9 12 2 2 4-4"/>',
    'Vindbaarheid': '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
}
def squircle_pad(s, x=0.0, y=0.0):
    k = 0.06 * s
    return (f'M{x},{y+s/2} C{x},{y+k} {x+k},{y} {x+s/2},{y} S{x+s},{y+k} {x+s},{y+s/2} '
            f'S{x+s-k},{y+s} {x+s/2},{y+s} S{x},{y+s-k} {x},{y+s/2} Z')
def squircle_html(naam, n):
    return (f'<svg class="sq" viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="sqg{n}" x1="0" y1="0" x2="1" y2="1">'
            f'<stop offset="0" stop-color="#007AFF"/><stop offset="1" stop-color="#AF52DE"/></linearGradient></defs>'
            f'<path d="{squircle_pad(40)}" fill="url(#sqg{n})"/>'
            f'<g transform="translate(9 9) scale(0.9167)" fill="none" stroke="#FFFFFF" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">{ICOON[naam]}</g></svg>')
for _i, _n in enumerate(ICOON):
    EXTRA['sq_' + _n] = squircle_html(_n, _i)

def _sterrenbeeld2():
    W, H = 640, 300; cx, cy = 320, 150; rx, ry = 218, 108
    knopen = [(-90, 'Expertise', 'Content'), (-30, 'Techniek', 'Gestructureerde gegevens'), (30, 'Vindbaarheid', 'SEO'),
              (90, 'Autoriteit', 'Externe bronnen'), (150, 'Reputatie', 'Reviews'), (-150, 'Identiteit', 'Bedrijfsgegevens')]
    rnd = random.Random(11)
    o = [f'<svg viewBox="0 0 {W} {H}" xmlns="http://www.w3.org/2000/svg" font-family="Helvetica, Arial, sans-serif">',
         '<defs><linearGradient id="orb" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#007AFF"/><stop offset="1" stop-color="#AF52DE"/></linearGradient></defs>']
    o.append(f'<ellipse cx="{cx}" cy="{cy}" rx="{rx}" ry="{ry}" fill="none" stroke="#FFFFFF" stroke-opacity=".22" stroke-width="1" stroke-dasharray="3 5"/>')
    for r, op in ((150, .07), (104, .1), (72, .14)):
        o.append(f'<circle cx="{cx}" cy="{cy}" r="{r}" fill="none" stroke="#FFFFFF" stroke-opacity="{op}" stroke-width="1"/>')
    for _ in range(70):
        a = rnd.uniform(0, 2 * math.pi); d = math.sqrt(rnd.uniform(0.05, 1.0))
        x = cx + rx * 1.05 * d * math.cos(a); y = cy + ry * 1.15 * d * math.sin(a); s = rnd.uniform(3.5, 6)
        o.append(f'<rect x="{x-s/2:.1f}" y="{y-s/2:.1f}" width="{s:.1f}" height="{s:.1f}" fill="#FFFFFF" fill-opacity="{rnd.uniform(.06,.18):.2f}"/>')
    pts = []
    for hoek, n, s in knopen:
        t = math.radians(hoek); x = cx + rx * math.cos(t); y = cy + ry * math.sin(t); pts.append((x, y, hoek, n, s))
        o.append(f'<line x1="{cx}" y1="{cy}" x2="{x:.1f}" y2="{y:.1f}" stroke="#FFFFFF" stroke-opacity=".28" stroke-width="1"/>')
    for r, op in ((62, .10), (54, .16), (47, .25)):
        o.append(f'<circle cx="{cx}" cy="{cy}" r="{r}" fill="#7CB8FF" fill-opacity="{op}"/>')
    o.append(f'<circle cx="{cx}" cy="{cy}" r="41" fill="url(#orb)"/>')
    o.append(f'<text x="{cx}" y="{cy-1}" font-size="19" fill="#FFFFFF" text-anchor="middle">AI</text>')
    o.append(f'<text x="{cx}" y="{cy+15}" font-size="10.5" fill="#FFFFFF" fill-opacity=".9" text-anchor="middle" font-weight="300">Visibility</text>')
    S = 30
    for x, y, hoek, n, s in pts:
        o.append(f'<path d="{squircle_pad(S, x-S/2, y-S/2)}" fill="#0E4C86" stroke="#FFFFFF" stroke-opacity=".5" stroke-width="1"/>')
        o.append(f'<g transform="translate({x-9:.1f} {y-9:.1f}) scale(0.75)" fill="none" stroke="#FFFFFF" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">{ICOON[n]}</g>')
        if abs(hoek) <= 90:
            tx, anchor = x + 24, 'start'
        else:
            tx, anchor = x - 24, 'end'
        o.append(f'<text x="{tx:.1f}" y="{y-1:.1f}" font-size="14" fill="#FFFFFF" text-anchor="{anchor}">{n}</text>')
        o.append(f'<text x="{tx:.1f}" y="{y+13:.1f}" font-size="9.5" fill="#A9C9F5" text-anchor="{anchor}" font-weight="300">{s}</text>')
    o.append('</svg>')
    return ''.join(o)
EXTRA['factoren'] = _sterrenbeeld2()

# --- zoekvraag in Google vandaag (Ahrefs-zoekwoorddata, NL, opgehaald 3 december 2026) ---
_zd = json.load(open(os.path.join(D, 'zoekdata.json')))
def _zrij(k, v, cpc, aio):
    prijs = ('€ ' + nl(round(cpc / 100 / 1.0856 * 20) / 20, 2)) if cpc else '<span class="stil">onbekend</span>'  # ECB 2-12-2026: 1 euro = 1,0856 dollar; afgerond op 5 cent
    stip = '<span class="stip ja"></span>' if aio else '<span class="stip"></span>'
    return f'<tr><td>{k}</td><td class="num">{nl(v,0)}</td><td class="num">{prijs}</td><td class="c">{stip}</td></tr>'
EXTRA['zoek_rijen'] = ('<tr class="groep"><td colspan="4">In de regio</td></tr>' + ''.join(_zrij(*r) for r in _zd['lokaal'])
                       + '<tr class="groep"><td colspan="4">Jullie rechtsgebieden, landelijk</td></tr>' + ''.join(_zrij(*r) for r in _zd['landelijk']))
_parkstad = [r for r in _zd['lokaal'] if any(p in r[0] for p in ('heerlen', 'kerkrade', 'landgraaf', 'brunssum'))]
EXTRA['zoek_parkstad'] = nl(sum(r[1] for r in _parkstad), 0)
EXTRA['zoek_landelijk'] = nl(sum(r[1] for r in _zd['landelijk']), 0)
_alle = _zd['lokaal'] + _zd['landelijk']
EXTRA['zoek_aio'] = f"{sum(r[3] for r in _alle)}"
EXTRA['zoek_n'] = f"{len(_alle)}"
