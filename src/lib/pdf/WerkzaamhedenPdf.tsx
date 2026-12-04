import { Document, Page, View, Text, StyleSheet, renderToBuffer } from '@react-pdf/renderer'
import { getBedrijf, haalLogo } from '@/lib/bedrijf'
import { formatCents } from '@/lib/money'
import { totalen, type Opdracht } from '@/lib/werkzaamheden'
import { registreerFonts } from './fonts'
import { DocumentKop, KOP_RUIMTE, merkUit, merkRegel, type Merk, ZWART, GRIJS, BLAUW, LIJN, VLAK, KOPLETTER } from './huisstijl'

/* -------------------------------------------------------------------------
   Het overzicht van werkzaamheden als pdf, voor de klant: per opdracht wat
   het bruto kostte, het partner- en incassovoordeel en wat er van het budget
   af ging. Onderaan het totale voordeel in de periode.
   ------------------------------------------------------------------------- */

const s = StyleSheet.create({
  pagina: { fontFamily: 'Inter', fontSize: 8.5, color: ZWART, paddingTop: KOP_RUIMTE, paddingBottom: 48, paddingHorizontal: 48 },
  eyebrow: { fontSize: 8.5, color: BLAUW, fontWeight: 500, marginBottom: 6 },
  titel: { fontFamily: KOPLETTER, fontWeight: 700, fontSize: 22, lineHeight: 1.15, marginBottom: 4 },
  ondertitel: { fontSize: 10, color: GRIJS, marginBottom: 16 },
  voordeel: { flexDirection: 'row', backgroundColor: VLAK, borderRadius: 8, padding: 12, marginBottom: 18 },
  blok: { flex: 1 },
  blokLabel: { fontSize: 7.5, color: GRIJS, marginBottom: 3 },
  blokWaarde: { fontFamily: KOPLETTER, fontWeight: 700, fontSize: 13 },
  rij: { flexDirection: 'row', borderBottomWidth: 0.75, borderBottomColor: LIJN, paddingVertical: 5 },
  kopRij: { flexDirection: 'row', borderBottomWidth: 0.75, borderBottomColor: ZWART, paddingBottom: 5 },
  totaal: { flexDirection: 'row', paddingVertical: 6, fontWeight: 700 },
  datum: { width: 60, color: GRIJS },
  titelKol: { flex: 1, paddingRight: 6 },
  uren: { width: 34, textAlign: 'right' },
  geld: { width: 62, textAlign: 'right' },
  kopTekst: { fontSize: 7.5, color: GRIJS },
  noot: { fontSize: 7.5, color: GRIJS, lineHeight: 1.5, marginTop: 14 },
})

const datum = (d: string | null) => (d ? `${d.slice(8, 10)}-${d.slice(5, 7)}-${d.slice(0, 4)}` : '')
const min = (c: number) => (c === 0 ? '' : `− ${formatCents(c)}`)

export type WerkzaamhedenKop = { klant: string; periode: string; gemaakt: string; niveau: string | null }

export function WerkzaamhedenPdf({ kop, rijen, merk }: { kop: WerkzaamhedenKop; rijen: Opdracht[]; merk: Merk }) {
  const t = totalen(rijen)
  return (
    <Document title={`${kop.klant} - werkzaamheden ${kop.periode}`} author={merkRegel(merk)}>
      <Page size="A4" style={s.pagina}>
        <DocumentKop soort="Overzicht werkzaamheden" wie={kop.klant} merk={merk} />
        <Text style={s.eyebrow}>Overzicht werkzaamheden</Text>
        <Text style={s.titel}>{kop.klant}</Text>
        <Text style={s.ondertitel}>
          {kop.periode}
          {kop.niveau ? ` · ${kop.niveau}` : ''}
        </Text>

        <View style={s.voordeel} wrap={false}>
          <View style={s.blok}>
            <Text style={s.blokLabel}>Bruto</Text>
            <Text style={s.blokWaarde}>{formatCents(t.brutoCents)}</Text>
          </View>
          <View style={s.blok}>
            <Text style={s.blokLabel}>Jullie voordeel</Text>
            <Text style={[s.blokWaarde, { color: BLAUW }]}>{formatCents(t.partnerCents + t.incassoCents)}</Text>
          </View>
          <View style={s.blok}>
            <Text style={s.blokLabel}>Van het budget af</Text>
            <Text style={s.blokWaarde}>{formatCents(t.nettoCents)}</Text>
          </View>
        </View>

        <View style={s.kopRij} fixed>
          <Text style={[s.datum, s.kopTekst]}>Datum</Text>
          <Text style={[s.titelKol, s.kopTekst]}>Werkzaamheid</Text>
          <Text style={[s.uren, s.kopTekst]}>Uren</Text>
          <Text style={[s.geld, s.kopTekst]}>Bruto</Text>
          <Text style={[s.geld, s.kopTekst]}>Partner</Text>
          <Text style={[s.geld, s.kopTekst]}>Incasso</Text>
          <Text style={[s.geld, s.kopTekst]}>Netto</Text>
        </View>
        {rijen.length === 0 && <Text style={{ paddingVertical: 8, color: GRIJS }}>Geen afgeronde werkzaamheden in deze periode.</Text>}
        {rijen.map((r, i) => (
          <View key={i} style={s.rij} wrap={false}>
            <Text style={s.datum}>{datum(r.afgerondOp)}</Text>
            <Text style={s.titelKol}>{r.titel}</Text>
            <Text style={s.uren}>{r.minuten === null ? '' : (r.minuten / 60).toLocaleString('nl-NL', { maximumFractionDigits: 2 })}</Text>
            <Text style={s.geld}>{formatCents(r.brutoCents)}</Text>
            <Text style={s.geld}>{min(r.partnerCents)}</Text>
            <Text style={s.geld}>{min(r.incassoCents)}</Text>
            <Text style={s.geld}>{formatCents(r.nettoCents)}</Text>
          </View>
        ))}
        <View style={s.totaal} wrap={false}>
          <Text style={s.datum} />
          <Text style={s.titelKol}>Totaal</Text>
          <Text style={s.uren} />
          <Text style={s.geld}>{formatCents(t.brutoCents)}</Text>
          <Text style={s.geld}>{min(t.partnerCents)}</Text>
          <Text style={s.geld}>{min(t.incassoCents)}</Text>
          <Text style={s.geld}>{formatCents(t.nettoCents)}</Text>
        </View>

        <Text style={s.noot}>
          Bruto is de prijs van de opdracht. Het partnervoordeel hoort bij jullie klantniveau of prijsafspraak, het
          incassovoordeel bij betalen via automatische incasso. Netto is wat er van jullie budget af ging. Bedragen
          zonder btw. Gemaakt op {kop.gemaakt} uit het portaal van {merk.naam}.
        </Text>
      </Page>
    </Document>
  )
}

export async function maakWerkzaamhedenPdf(kop: WerkzaamhedenKop, rijen: Opdracht[]): Promise<Buffer> {
  registreerFonts()
  const bedrijf = await getBedrijf()
  const logo = await haalLogo(bedrijf?.werkgever ?? null)
  return renderToBuffer(<WerkzaamhedenPdf kop={kop} rijen={rijen} merk={merkUit(bedrijf?.werkgever ?? null, logo)} />)
}
