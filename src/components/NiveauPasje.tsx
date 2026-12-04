import { pasKleur, type Niveau } from '@/lib/klantniveau'

/**
 * Een piepklein pasje in de kleur van het klantniveau, voor lijsten. Dezelfde
 * doeken als de grote pas; de naam staat ernaast voor wie de kleur niet ziet.
 */
export function NiveauPasje({ niveau, naam, titel }: { niveau: Niveau; naam: string; titel?: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-gray-600" title={titel ?? naam}>
      <span
        aria-hidden
        data-kleur={pasKleur(niveau)}
        className="jr-pas relative inline-block h-[18px] w-[28px] shrink-0 overflow-hidden rounded-[3px] shadow-[0_1px_3px_rgba(0,0,0,0.25)] ring-1 ring-inset ring-black/10"
      >
        <span className="jr-pas-verloop absolute inset-0" />
      </span>
      {naam}
    </span>
  )
}
