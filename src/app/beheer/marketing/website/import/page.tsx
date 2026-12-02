import { redirect } from 'next/navigation'
import { AppShell } from '@/components/AppShell'
import { PaginaKop } from '@/components/PaginaKop'
import { WebsiteTabs } from '@/components/marketing/WebsiteKop'
import { ImportFormulier } from '@/components/marketing/ImportFormulier'
import { marketingGebruiker } from '@/lib/marketing/toegang'
import { magMarketing } from '@/lib/marketing/registers'
import { ActionForm } from '@/components/ActionForm'
import { bekijkHerstelEersteSync, laatsteRuns } from '@/lib/marketing/sync'
import { herstelEersteSyncActie, importActie, syncActie } from '../../../marketing-actions'

/**
 * De eenmalige import van de inhoud die nu nog in de code van de website
 * staat. Alleen een beheerder. Eerst bekijken, dan inlezen; nooit
 * overschrijven.
 */
export default async function ContentImport() {
  const user = await marketingGebruiker()
  if (!magMarketing(user.role, 'beheren')) redirect('/beheer/marketing/website/content')
  const [runs, herstel] = await Promise.all([laatsteRuns(10), bekijkHerstelEersteSync(user)])
  const tijd = (d: Date) => d.toLocaleString('nl-NL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Amsterdam' })
  const WAARDOOR = { deploy: 'na een deploy', cron: 'elk uur', knop: 'de knop', handmatig: 'handmatig' } as Record<string, string>
  return (
    <AppShell user={user} actief="mkt-website">
      <PaginaKop
        titel="Import en sync van de website"
        uitleg="Leest de inhoud van jamesrobinson.nl in als Nederlandse versie, in concept of in review. Een item dat al bestaat (zelfde soort en slug) wordt overgeslagen: er wordt nooit iets overschreven, ook niet bij een tweede keer inlezen. Akkoord geeft daarna de eigenaar of een beheerder."
      />
      <WebsiteTabs actief="import" />
      <section className="mb-6 max-w-3xl rounded-xl bg-white p-6 shadow-sm">
        <h2 className="mb-1 text-base">Sync met de site</h2>
        <p className="mb-4 text-xs text-gray-500">
          Wat via de chat in de code van de site verandert, komt hier als concept binnen met een oranje markering: na elke deploy van de site, elk uur, of nu met deze knop. Nooit goedgekeurd, nooit overschreven: een concept dat iemand open heeft, blijft staan en het chatconcept komt ernaast.
        </p>
        <p className="mb-4 text-xs text-gray-500">
          De eerste sync van een soort is de import: kent de sync een soort nog niet, dan komen de items als import binnen, zonder oranje markering. Pas daarna is een nieuw item uit de chat.
        </p>
        <ActionForm action={syncActie} submitLabel="Nu synchroniseren" geluktTekst="Gesynchroniseerd." resetOnSuccess={false} bevestig={false}>
          <span className="sr-only">Haalt de content van de site op en zet wijzigingen als concept klaar</span>
        </ActionForm>
        {herstel.aantal > 0 && (
          <div className="mt-6 rounded-lg border border-gray-200 p-4">
            <h3 className="mb-1 text-sm font-medium">Markering wissen voor de eerste sync</h3>
            <p className="mb-2 text-xs text-gray-600">
              {herstel.aantal} item(s) kwamen binnen bij de eerste sync van hun soort en staan als uit de chat
              {herstel.markeringen < herstel.aantal ? ` (${herstel.markeringen} nog met de oranje markering; bij de rest kwam daarna een echte wijziging uit de chat, die markering blijft)` : ''}.
              Dit haalt bij die items de oranje markering weg en zet de herkomst van hun eerste versie op import. Inhoud, status en goedkeuring blijven zoals ze zijn; er wordt niets verwijderd.
            </p>
            <ul className="mb-3 text-xs text-gray-600">
              {herstel.perSoort.map((p) => (<li key={p.soort}><span className="tabular">{p.aantal}</span> × {p.soort}</li>))}
            </ul>
            <ActionForm action={herstelEersteSyncActie} submitLabel="Markering wissen voor de eerste sync" geluktTekst="Markering gewist." resetOnSuccess={false} bevestig>
              <input type="hidden" name="verwacht" value={herstel.aantal} />
            </ActionForm>
          </div>
        )}
        <h3 className="mb-2 mt-6 text-sm font-medium">Laatste runs</h3>
        {runs.length === 0 ? <p className="text-sm text-gray-600">Nog geen sync gedraaid.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead><tr className="text-left text-xs text-gray-500"><th className="pb-2 pr-3 font-normal">Wanneer</th><th className="pb-2 pr-3 font-normal">Waardoor</th><th className="pb-2 pr-3 font-normal">Versie</th><th className="pb-2 pr-3 text-right font-normal">Nieuw</th><th className="pb-2 pr-3 text-right font-normal">Gewijzigd</th><th className="pb-2 pr-3 text-right font-normal">Naast</th><th className="pb-2 pr-3 text-right font-normal">Ongewijzigd</th><th className="pb-2 text-right font-normal">Fouten</th></tr></thead>
              <tbody>
                {runs.map((r) => {
                  const meldingen = (r.messages as { plek: string; melding: string }[]) ?? []
                  return (
                    <tr key={r.id} className="border-t border-gray-100 align-top">
                      <td className="py-2 pr-3">
                        {tijd(r.startedAt)}
                        {meldingen.length > 0 && (
                          <details className="mt-1 text-xs text-gray-600">
                            <summary className="cursor-pointer">{meldingen.length} melding(en)</summary>
                            <ul className="mt-1 space-y-1">{meldingen.map((m, i) => (<li key={i}><span className="text-gray-500">{m.plek}:</span> {m.melding}</li>))}</ul>
                          </details>
                        )}
                      </td>
                      <td className="py-2 pr-3 text-gray-600">{WAARDOOR[r.trigger] ?? r.trigger}</td>
                      <td className="py-2 pr-3 text-xs text-gray-600">{r.version ? r.version.slice(0, 12) : '–'}</td>
                      <td className="tabular py-2 pr-3 text-right">{r.created}</td>
                      <td className="tabular py-2 pr-3 text-right">{r.changed}</td>
                      <td className="tabular py-2 pr-3 text-right">{r.alongside}</td>
                      <td className="tabular py-2 pr-3 text-right">{r.unchanged}{r.firstHash ? <span className="block text-xs text-gray-500">+{r.firstHash} eerste keer</span> : null}</td>
                      <td className={`tabular py-2 text-right ${r.errors || !r.ok ? 'text-[#B42318]' : ''}`}>{r.errors}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <section className="max-w-3xl rounded-xl bg-white p-6 shadow-sm">
        <h2 className="mb-1 text-base">Import uit bestanden</h2>
        <ImportFormulier actie={importActie} />
      </section>
    </AppShell>
  )
}
