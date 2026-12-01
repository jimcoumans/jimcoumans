import { ActionForm } from '@/components/ActionForm'
import { hulpBijKoppelenActie } from '@/app/intelligence-actions'
import { maandNaam } from '@/lib/ai-vindbaarheid'
import type { IntelligenceOverzicht } from '@/lib/marketing/intelligence'
import { bronUitleg, toegangGegevens } from '@/lib/marketing/intelligence-regels'
import { formatDate } from '@/lib/dates'

/* De startpagina van een klant met Intelligence: de status, met wie we
   vergelijken, welke bronnen gekoppeld zijn en hoe je de rest koppelt, en
   de AI-vindbaarheid zodra er gemeten is. Alles vanaf de server. */

const STATUS_TEKST = {
  aangevraagd: { kop: 'Aangevraagd', uitleg: 'Je aanmelding is binnen. De eerste meting volgt; binnen één werkdag nemen we contact met je op.' },
  actief: { kop: 'Actief', uitleg: 'We meten elke maand hoe je ervoor staat en zetten de uitkomst hier.' },
  gestopt: { kop: 'Gestopt', uitleg: 'Intelligence staat stil. Wil je weer beginnen? Laat het je contactpersoon weten.' },
} as const

export function IntelligenceStart({ organisatieNaam, data }: { organisatieNaam: string; data: IntelligenceOverzicht }) {
  const status = STATUS_TEKST[data.status]
  const bronnen = bronUitleg(toegangGegevens())

  return (
    <div className="space-y-8">
      <section className="bg-jr-black rounded-xl p-6 text-white sm:p-8">
        <p className="text-sm text-gray-400">{organisatieNaam}</p>
        <h1 className="mt-1 text-[28px] sm:text-[32px]">Jouw Intelligence</h1>
        <p className="mt-3 text-sm">
          <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-xs">{status.kop}</span>
          <span className="ml-2 text-gray-300">sinds {formatDate(data.sinds)}</span>
        </p>
        <p className="mt-3 max-w-prose text-sm text-gray-300">{status.uitleg}</p>
      </section>

      <section className="rounded-xl bg-white p-6 shadow-sm">
        <h2 className="text-lg">AI-vindbaarheid</h2>
        <p className="mt-1 text-sm text-gray-600">Of je genoemd wordt als iemand ChatGPT, Gemini, Claude of Google om advies vraagt.</p>
        {data.ai ? (
          <div className="mt-4 space-y-4">
            <p className="text-xs text-gray-500">Meting van {maandNaam(data.ai.maand)}. Elke vraag stellen we drie keer, steeds in een nieuw gesprek.</p>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-gray-500">
                  <th className="pb-2 pr-3 font-normal">Platform</th>
                  <th className="pb-2 pr-3 font-normal">Genoemd</th>
                  <th className="pb-2 font-normal">Beste plek</th>
                </tr>
              </thead>
              <tbody>
                {data.ai.platformen.map((p) => (
                  <tr key={p.id} className="border-t border-gray-100">
                    <td className="py-2 pr-3">{p.naam}</td>
                    <td className="py-2 pr-3">
                      {p.genoemd > 0 ? <span className="text-[#1D7D3F]">Ja</span> : <span className="text-gray-700">Nee</span>}
                      <span className="text-xs text-gray-500"> · {p.genoemd} van {p.totaal} keer</span>
                    </td>
                    <td className="py-2">{p.besteplek ?? '–'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div>
              <h3 className="text-sm">Concurrenten in dezelfde antwoorden</h3>
              {data.ai.concurrenten.length ? (
                <ul className="mt-1 text-sm text-gray-700">
                  {data.ai.concurrenten.map((c) => (
                    <li key={c.naam}>
                      {c.naam} <span className="text-xs text-gray-500">· {c.aantal} keer genoemd</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1 text-sm text-gray-600">Geen van je concurrenten werd genoemd.</p>
              )}
            </div>
          </div>
        ) : (
          <p className="mt-4 text-sm text-gray-700">De eerste meting volgt.</p>
        )}
      </section>

      <section className="rounded-xl bg-white p-6 shadow-sm">
        <h2 className="text-lg">Concurrenten</h2>
        <p className="mt-1 text-sm text-gray-600">Met deze bedrijven vergelijken we je. Wil je er een bij of eraf? Laat het ons weten.</p>
        {data.concurrenten.length ? (
          <ul className="mt-3 flex flex-wrap gap-2">
            {data.concurrenten.map((c) => (
              <li key={c} className="rounded-full bg-gray-100 px-3 py-1 text-sm">{c}</li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-sm text-gray-700">Nog geen concurrenten. We vullen ze samen met je in.</p>
        )}
      </section>

      <section className="rounded-xl bg-white p-6 shadow-sm">
        <h2 className="text-lg">Bronnen</h2>
        <p className="mt-1 text-sm text-gray-600">
          Hoe meer bronnen we kunnen lezen, hoe completer je rapportage. We kijken alleen mee; we wijzigen niets.
        </p>
        <ul className="mt-4 divide-y divide-gray-100">
          {bronnen.map((b) => {
            const gekoppeld = data.gekoppeld.has(b.bron)
            return (
              <li key={b.bron} className="py-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="text-sm font-medium">{b.naam}</h3>
                  {gekoppeld ? (
                    <span className="text-xs text-[#1D7D3F]"><span aria-hidden="true">✓ </span>Gekoppeld</span>
                  ) : (
                    <span className="text-xs text-gray-600">Nog niet gekoppeld</span>
                  )}
                </div>
                {!gekoppeld && (
                  <details className="mt-1 text-sm">
                    <summary className="text-jr-link cursor-pointer">Wat het oplevert en hoe je koppelt</summary>
                    <p className="mt-2 text-gray-700">{b.levert}</p>
                    <p className="mt-1 text-gray-700">{b.hoe}</p>
                    <ActionForm action={hulpBijKoppelenActie} submitLabel="Hulp nodig bij koppelen" geluktTekst="Verstuurd. We nemen contact met je op." resetOnSuccess={false} bevestig={false} className="mt-2" submitClassName="bg-white text-jr-text border border-gray-300 hover:bg-gray-50">
                      <input type="hidden" name="bron" value={b.bron} />
                    </ActionForm>
                  </details>
                )}
              </li>
            )
          })}
        </ul>
      </section>
    </div>
  )
}
