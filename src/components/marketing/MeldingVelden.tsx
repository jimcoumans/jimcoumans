'use client'

import { useEffect, useRef, useState } from 'react'
import { MAX_LABEL, telTekens, type Kleur } from '@/lib/marketing/melding-regels'
import { MeldingBalk } from './MeldingBalk'

/**
 * De velden van een melding, in een ActionForm. De teller toont de grens van
 * de gekozen soort; is de tekst te lang, dan weigert de browser het
 * formulier (setCustomValidity). De server controleert het daarna nog eens.
 */
type Soort = { id: string; naam: string; label: string | null; kleur: Kleur; maxTekens: number }

const veld = 'mt-1 block w-full rounded-md border border-gray-300 px-2 py-1.5 text-sm text-gray-900'

export function MeldingVelden({
  soorten,
  begin,
}: {
  soorten: Soort[]
  begin: { soortId: string; label: string; tekst: string; href: string; tonenVanaf: string; tonenTot: string; aan: boolean }
}) {
  const [soortId, setSoortId] = useState(begin.soortId || soorten[0]?.id || '')
  const [tekst, setTekst] = useState(begin.tekst)
  const [label, setLabel] = useState(begin.label)
  const [href, setHref] = useState(begin.href)
  const tekstVeld = useRef<HTMLTextAreaElement>(null)

  const soort = soorten.find((s) => s.id === soortId)
  const max = soort?.maxTekens ?? 120
  const lengte = telTekens(tekst.replace(/\s+/g, ' ').trim())
  const teLang = lengte > max

  useEffect(() => {
    tekstVeld.current?.setCustomValidity(teLang ? `De tekst is te lang: ${lengte} tekens, hooguit ${max} bij deze soort.` : '')
  }, [teLang, lengte, max])

  return (
    <>
      <label className="block text-xs text-gray-600">
        Soort
        <select name="soortId" value={soortId} onChange={(e) => setSoortId(e.target.value)} required className={veld}>
          {soorten.map((s) => (
            <option key={s.id} value={s.id}>
              {s.naam} ({s.label ? `label ${s.label}, ` : 'geen label, '}hooguit {s.maxTekens} tekens)
            </option>
          ))}
        </select>
      </label>

      <label className="block text-xs text-gray-600">
        Tekst
        <textarea
          ref={tekstVeld}
          name="tekst"
          value={tekst}
          onChange={(e) => setTekst(e.target.value)}
          rows={2}
          required
          aria-describedby="melding-teller"
          className={veld}
        />
        <span id="melding-teller" aria-live="polite" className={`mt-1 block text-xs ${teLang ? 'font-medium text-[#C02A22]' : 'text-gray-500'}`}>
          {lengte} van {max} tekens{teLang ? `: ${lengte - max} te veel` : ''}
        </span>
      </label>

      <label className="block text-xs text-gray-600">
        Eigen label (optioneel)
        <input
          name="label"
          value={soort?.label ? label : ''}
          onChange={(e) => setLabel(e.target.value)}
          disabled={!soort?.label}
          maxLength={MAX_LABEL}
          placeholder={soort?.label ? `Leeg = ${soort.label}` : 'Deze soort heeft geen label'}
          className={`${veld} disabled:bg-gray-100`}
        />
        <span className="mt-1 block text-xs text-gray-500">Vervangt het label van de soort, bijvoorbeeld Event of Vacature.</span>
      </label>

      <label className="block text-xs text-gray-600">
        Link (optioneel)
        <input name="href" value={href} onChange={(e) => setHref(e.target.value)} placeholder="/intelligence of https://…" className={veld} />
      </label>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-xs text-gray-600">
          Tonen vanaf (optioneel)
          <input type="datetime-local" name="tonenVanaf" defaultValue={begin.tonenVanaf} className={veld} />
        </label>
        <label className="block text-xs text-gray-600">
          Tonen tot (optioneel)
          <input type="datetime-local" name="tonenTot" defaultValue={begin.tonenTot} className={veld} />
        </label>
      </div>

      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="aan" defaultChecked={begin.aan} className="accent-jr-blue h-4 w-4" />
        Aanzetten (de melding die nu aan staat, gaat dan uit)
      </label>

      {soort && (
        <div>
          <p className="mb-1 text-xs text-gray-500">Voorbeeld</p>
          <MeldingBalk label={soort.label ? label.trim() || soort.label : null} kleur={soort.kleur} tekst={tekst.replace(/\s+/g, ' ').trim()} href={href.trim() || null} />
        </div>
      )}
    </>
  )
}
