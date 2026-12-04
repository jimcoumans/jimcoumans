/* -------------------------------------------------------------------------
   Het overzicht van werkzaamheden dat een klant kan downloaden: per
   afgeronde opdracht bruto, partnervoordeel, incassovoordeel en netto, met
   de totalen eronder. Voor retainerklanten is dit de plek waar het voordeel
   zwart op wit staat, want zij krijgen geen factuur per opdracht.
   ------------------------------------------------------------------------- */

export type Opdracht = {
  afgerondOp: string | null
  titel: string
  minuten: number | null
  brutoCents: number
  partnerCents: number
  incassoCents: number
  nettoCents: number
}

export type Totalen = { brutoCents: number; partnerCents: number; incassoCents: number; nettoCents: number }

export function totalen(rijen: Opdracht[]): Totalen {
  return rijen.reduce(
    (t, r) => ({
      brutoCents: t.brutoCents + r.brutoCents,
      partnerCents: t.partnerCents + r.partnerCents,
      incassoCents: t.incassoCents + r.incassoCents,
      nettoCents: t.nettoCents + r.nettoCents,
    }),
    { brutoCents: 0, partnerCents: 0, incassoCents: 0, nettoCents: 0 },
  )
}

/** "MM" of "YYYY-MM" uit een formulier naar de eerste en laatste dag; null als het geen maand is. */
export function periode(van: string | null, tot: string | null): { van: string; tot: string } | null {
  const maand = /^(\d{4})-(0[1-9]|1[0-2])$/
  const a = maand.exec(van ?? '')
  const b = maand.exec(tot ?? '')
  if (!a || !b) return null
  const eind = new Date(Date.UTC(Number(b[1]), Number(b[2]), 0)).getUTCDate()
  const p = { van: `${a[1]}-${a[2]}-01`, tot: `${b[1]}-${b[2]}-${String(eind).padStart(2, '0')}` }
  return p.van <= p.tot ? p : null
}

/** Bedrag zoals een Nederlandse spreadsheet het leest: 1234,50 (geen duizendtallen, geen euroteken). */
const bedrag = (cents: number) => (cents / 100).toFixed(2).replace('.', ',')
const uren = (minuten: number | null) => (minuten === null ? '' : (minuten / 60).toFixed(2).replace('.', ','))
const veld = (s: string) => (/[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s)
/* Een cel die begint met =, +, - of @ voert Excel uit als formule. */
const veilig = (s: string) => (/^[=+\-@]/.test(s) ? `'${s}` : s)

/** CSV met puntkomma's, zoals Excel in het Nederlands verwacht, met een BOM voor de accenten. */
export function werkzaamhedenCsv(rijen: Opdracht[]): string {
  const kop = ['Datum', 'Werkzaamheid', 'Uren', 'Bruto', 'Partnervoordeel', 'Incassovoordeel', 'Netto']
  const regels = rijen.map((r) =>
    [r.afgerondOp ?? '', veld(veilig(r.titel)), uren(r.minuten), bedrag(r.brutoCents), bedrag(-r.partnerCents), bedrag(-r.incassoCents), bedrag(r.nettoCents)].join(';'),
  )
  const t = totalen(rijen)
  regels.push(['', 'Totaal', '', bedrag(t.brutoCents), bedrag(-t.partnerCents), bedrag(-t.incassoCents), bedrag(t.nettoCents)].join(';'))
  return '﻿' + [kop.join(';'), ...regels].join('\r\n') + '\r\n'
}
