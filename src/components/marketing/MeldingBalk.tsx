import type { Kleur } from '@/lib/marketing/melding-regels'

/* Hoe de melding onder het hoofdmenu van de site er ongeveer uitziet: het
   label in de kleur van de soort, dan de tekst. Een voorbeeld, geen kopie
   van de site: de site bepaalt zelf de precieze opmaak. */

const LABEL_KLASSE: Record<Kleur, string> = {
  blauw: 'bg-jr-blue text-white',
  rood: 'bg-jr-red text-white',
  oranje: 'bg-jr-orange text-jr-text',
  paars: 'bg-jr-purple text-white',
  groen: 'bg-jr-green text-jr-text',
  zwart: 'bg-jr-black text-white',
}

export function MeldingLabel({ kleur, children }: { kleur: Kleur; children: React.ReactNode }) {
  return <span className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${LABEL_KLASSE[kleur]}`}>{children}</span>
}

export function MeldingBalk({ label, kleur, tekst, href }: { label: string | null; kleur: Kleur; tekst: string; href: string | null }) {
  return (
    <div className="flex items-center justify-center gap-3 border-y border-gray-200 bg-white px-4 py-2 text-sm text-jr-text">
      {label && <MeldingLabel kleur={kleur}>{label}</MeldingLabel>}
      <span className={tekst ? '' : 'text-gray-500'}>{tekst || 'Je tekst verschijnt hier'}</span>
      {href && <span aria-hidden="true" className="text-jr-link">→</span>}
    </div>
  )
}
