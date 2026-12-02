'use client'

import { useState, useTransition } from 'react'
import type { ImportActieUitslag } from '@/app/beheer/marketing-actions'

/* Het formulier van de import: bestanden kiezen, bekijken, dan inlezen. De
   bestanden blijven gekozen tussen de twee stappen; daarom geen <form action>,
   want React maakt het formulier daarna leeg. */

const SOORT = 'rounded-full px-4 py-1.5 text-sm'

export function ImportFormulier({ actie }: { actie: (f: FormData) => Promise<ImportActieUitslag> }) {
  const [uitslag, setUitslag] = useState<ImportActieUitslag | null>(null)
  const [bezig, start] = useTransition()
  const v = uitslag?.ok ? (uitslag.stap === 'bekijk' ? uitslag.voorvertoning : uitslag.uitslag) : null
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault()
        const knop = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null
        const fd = new FormData(e.currentTarget, knop)
        if (fd.get('stap') === 'inlezen' && !window.confirm('Inlezen? Bestaande content blijft zoals hij is; alleen nieuwe items komen erbij.')) return
        start(async () => setUitslag(await actie(fd)))
      }}
    >
      <label className="block text-[13px] font-medium">
        Bestanden
        <input type="file" name="bestanden" accept="application/json,.json" multiple required className="mt-1 block w-full text-sm" onChange={() => setUitslag(null)} />
      </label>
      <p className="text-xs text-gray-500">Kies de bestanden uit export/portaal van de website. Kies ze het liefst allemaal tegelijk: dan worden ook de relaties tussen de soorten in één keer gekoppeld.</p>
      <label className="block text-[13px] font-medium">
        Status na het inlezen
        <select name="status" defaultValue="draft" className="mt-1 block rounded-md border border-gray-300 px-2 py-1.5 text-sm">
          <option value="draft">Concept</option>
          <option value="in_review">In review</option>
        </select>
      </label>
      <div className="flex flex-wrap gap-2">
        <button name="stap" value="bekijk" disabled={bezig} className={`${SOORT} border border-gray-300 bg-white text-gray-800`}>{bezig ? 'Bezig…' : 'Bekijken'}</button>
        <button name="stap" value="inlezen" disabled={bezig || !(uitslag?.ok && uitslag.stap === 'bekijk')} className={`${SOORT} bg-jr-btn hover:bg-jr-btnhover text-white disabled:opacity-50`}>Inlezen</button>
      </div>
      {uitslag && !uitslag.ok && <p role="alert" className="text-sm text-[#B42318]">{uitslag.error}</p>}
      {v && (
        <div className="space-y-3 rounded-lg bg-gray-50 p-4 text-sm" aria-live="polite">
          <p className="font-medium">
            {uitslag?.ok && uitslag.stap === 'inlezen'
              ? `Ingelezen: ${uitslag.uitslag.ingevoegd} nieuw, ${v.overgeslagen} overgeslagen, ${uitslag.uitslag.relatiesGekoppeld} relaties gekoppeld.`
              : `Voorvertoning: ${v.nieuw} nieuw, ${v.overgeslagen} overgeslagen. Er is nog niets ingelezen.`}
          </p>
          <table className="text-sm">
            <thead><tr className="text-left text-xs text-gray-500"><th className="pr-4 font-normal">Soort</th><th className="pr-4 font-normal">Nieuw</th><th className="font-normal">Overgeslagen</th></tr></thead>
            <tbody>{v.perSoort.map((p) => (<tr key={p.soort}><td className="pr-4">{p.soort}</td><td className="pr-4">{p.nieuw}</td><td>{p.overgeslagen}</td></tr>))}</tbody>
          </table>
          <p>Eigenaar gevonden bij {v.eigenaren.gevonden} item(s).{v.eigenaren.onbekend.length > 0 && ` Geen account voor: ${v.eigenaren.onbekend.join(', ')} (die items krijgen geen eigenaar).`}</p>
          {(v.klanten.gevonden.length > 0 || v.klanten.onbekend.length > 0) && (
            <p>
              Klanten gekoppeld: {v.klanten.gevonden.length ? v.klanten.gevonden.join(', ') : 'geen'}.
              {v.klanten.onbekend.length > 0 && ` Niet bij Architectuur bekend, dus niet gekoppeld: ${v.klanten.onbekend.join(', ')}. Klanten maakt de import nooit aan.`}
            </p>
          )}
          {v.onbekendeVelden.length > 0 && <p>Velden die het portaal niet kent en niet inleest: {v.onbekendeVelden.map((x) => `${x.soort}.${x.veld} (${x.aantal}×)`).join(', ')}.</p>}
          {v.redenen.length > 0 && (
            <details>
              <summary className="cursor-pointer">Overgeslagen en waarom ({v.redenen.length})</summary>
              <ul className="mt-2 max-h-64 space-y-1 overflow-auto text-xs">{v.redenen.map((r, i) => (<li key={i}>{r.plek}: {r.reden}</li>))}</ul>
            </details>
          )}
        </div>
      )}
    </form>
  )
}
