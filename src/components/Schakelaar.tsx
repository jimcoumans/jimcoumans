'use client'

import { useOptimistic, useState, useTransition } from 'react'
import type { ActionResult } from '@/app/beheer/actions'

/**
 * Een aan/uit-schakelaar die meteen omzet en op de achtergrond opslaat. Lukt
 * opslaan niet, dan springt hij terug en staat de melding eronder.
 */
export function Schakelaar({
  aan,
  label,
  action,
  velden,
}: {
  aan: boolean
  /** Voor schermlezers: waar de schakelaar over gaat. */
  label: string
  action: (formData: FormData) => Promise<ActionResult>
  /** Verborgen velden die mee moeten, zoals de klant. */
  velden: Record<string, string>
}) {
  const [stand, zet] = useOptimistic(aan)
  const [bezig, start] = useTransition()
  const [fout, zetFout] = useState<string | null>(null)

  function wissel() {
    const nieuw = !stand
    start(async () => {
      zet(nieuw)
      zetFout(null)
      const data = new FormData()
      for (const [k, v] of Object.entries(velden)) data.set(k, v)
      data.set('aan', nieuw ? '1' : '0')
      const uit = await action(data)
      if (!uit.ok) zetFout(uit.error)
    })
  }

  return (
    <span className="inline-flex flex-col items-end gap-1">
    <button
      type="button"
      role="switch"
      aria-checked={stand}
      aria-label={label}
      disabled={bezig}
      onClick={wissel}
      className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-jr-blue disabled:cursor-wait ${
        stand ? 'bg-jr-blue' : 'bg-gray-300'
      }`}
    >
      <span
        aria-hidden
        className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform duration-200 ${
          stand ? 'translate-x-6' : 'translate-x-1'
        }`}
      />
    </button>
    {fout && <span role="alert" className="text-xs text-jr-red">{fout}</span>}
    </span>
  )
}
