import Link from 'next/link'
import { AppShell } from '@/components/AppShell'
import { PaginaKop, type Cijfer } from '@/components/PaginaKop'
import { ActionForm } from '@/components/ActionForm'
import { WebsiteTabs } from '@/components/marketing/WebsiteKop'
import { marketingGebruiker } from '@/lib/marketing/toegang'
import { lijstAanvragen } from '@/lib/marketing/aanvragen'
import {
  AANVRAAG_SOORTEN,
  AANVRAAG_STATUSSEN,
  AANVRAAG_STATUS_NAAM,
  SOORT_NAAM,
  antwoordTekst,
  vraagNaam,
  crmGegevens,
  type AanvraagStatus,
} from '@/lib/marketing/aanvragen-regels'
import { aanvraagBijwerkenActie, aanvraagDealActie, aanvraagVerwijderActie } from '../../../aanvraag-actions'
import { stuurPortaaltoegangActie, zetIntelligenceStatusActie } from '../../../intelligence-actions'
import { INTELLIGENCE_STATUSSEN, INTELLIGENCE_STATUS_NAAM, autoUitnodigen } from '@/lib/marketing/intelligence-regels'

/**
 * Aanvragen van jamesrobinson.nl: "Past het bij ons?" en Intelligence. De site
 * stuurt eerst het mailadres en daarna de antwoorden een voor een; hier zie
 * je hoe ver iemand kwam, en maak je er met één klik een deal van.
 */
const PER_PAGINA = 100

const STIJL: Record<AanvraagStatus, { teken: string; klasse: string }> = {
  nieuw: { teken: '●', klasse: 'text-[#0857C3] font-medium' },
  in_behandeling: { teken: '→', klasse: 'text-[#94590A]' },
  afgehandeld: { teken: '✓', klasse: 'text-[#1D7D3F]' },
  geen_match: { teken: '–', klasse: 'text-gray-500' },
}

function Status({ status }: { status: AanvraagStatus }) {
  const s = STIJL[status]
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap ${s.klasse}`}>
      <span aria-hidden="true">{s.teken}</span>
      {AANVRAAG_STATUS_NAAM[status]}
    </span>
  )
}

const moment = (d: Date) =>
  d.toLocaleString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Amsterdam' })

export default async function Aanvragen({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await marketingGebruiker()
  const sp = await searchParams
  const alle = await lijstAanvragen()
  const lijst = alle.filter((a) => (!sp.soort || a.soort === sp.soort) && (!sp.status || a.status === sp.status))
  const pagina = Math.max(1, Number(sp.pagina) || 1)
  const zichtbaar = lijst.slice((pagina - 1) * PER_PAGINA, pagina * PER_PAGINA)

  const telStatus = (s: AanvraagStatus) => alle.filter((a) => a.status === s).length
  const afgerond = alle.filter((a) => a.afgerond).length
  const cijfers: Cijfer[] = [
    { label: 'Aanvragen', waarde: String(alle.length) },
    { label: 'Nieuw', waarde: String(telStatus('nieuw')), toon: telStatus('nieuw') ? 'let-op' : 'normaal' },
    { label: 'Afgerond', waarde: alle.length ? `${afgerond} van ${alle.length}` : '0', hint: 'alle vragen beantwoord' },
    { label: 'Met deal', waarde: String(alle.filter((a) => a.dealId).length) },
  ]

  const sel = (name: string, label: string, opties: [string, string][]) => (
    <label className="text-xs text-gray-600">
      {label}
      <select name={name} defaultValue={sp[name] ?? ''} className="mt-1 block w-full rounded-md border border-gray-300 px-2 py-1.5 text-sm text-gray-900">
        <option value="">Alle</option>
        {opties.map(([v, l]) => (<option key={v} value={v}>{l}</option>))}
      </select>
    </label>
  )
  const link = (extra: Record<string, string>) =>
    `?${new URLSearchParams({ ...(Object.fromEntries(Object.entries(sp).filter(([, v]) => v)) as Record<string, string>), ...extra })}`

  return (
    <AppShell user={user} actief="mkt-website">
      <PaginaKop
        titel="Aanvragen"
        uitleg="Aanvragen van jamesrobinson.nl (Past het bij ons? en Intelligence). Het mailadres komt als eerste binnen, daarna de antwoorden een voor een. Haakt iemand af, dan staat het mailadres er toch."
        cijfers={cijfers}
      />
      <WebsiteTabs actief="aanvragen" />

      <form method="get" className="mb-4 grid gap-3 rounded-xl bg-white p-4 shadow-sm sm:grid-cols-3">
        {sel('soort', 'Soort', AANVRAAG_SOORTEN.map((s) => [s, SOORT_NAAM[s]]))}
        {sel('status', 'Status', AANVRAAG_STATUSSEN.map((s) => [s, AANVRAAG_STATUS_NAAM[s]]))}
        <div className="flex items-end gap-2">
          <button className="bg-jr-btn hover:bg-jr-btnhover rounded-full px-4 py-1.5 text-sm text-white">Filteren</button>
          <Link href="/beheer/marketing/website/aanvragen" className="text-sm text-gray-600">Wissen</Link>
        </div>
      </form>

      <section className="mb-6 overflow-x-auto rounded-xl bg-white p-4 shadow-sm">
        <p className="mb-2 text-xs text-gray-500">{lijst.length} {lijst.length === 1 ? 'aanvraag' : 'aanvragen'}{lijst.length > PER_PAGINA ? `, pagina ${pagina}` : ''}</p>
        {zichtbaar.length === 0 ? (
          <p className="text-sm text-gray-600">{alle.length === 0 ? 'Nog geen aanvragen. Zodra iemand op de site zijn mailadres invult, staat hij hier.' : 'Niets gevonden.'}</p>
        ) : (
          <table className="w-full min-w-[960px] text-sm">
            <thead>
              <tr className="text-left text-xs text-gray-500">
                <th className="pb-2 pr-3 font-normal">Binnen</th>
                <th className="pb-2 pr-3 font-normal">Aanvraag</th>
                <th className="pb-2 pr-3 font-normal">Hoe ver</th>
                <th className="pb-2 pr-3 font-normal">Status</th>
                <th className="pb-2 pr-3 font-normal">Status en notitie</th>
                <th className="pb-2 font-normal">Deal</th>
              </tr>
            </thead>
            <tbody>
              {zichtbaar.map((a) => {
                const antwoorden = Object.entries(a.antwoorden ?? {})
                const g = crmGegevens(a.antwoorden ?? {}, a.email)
                const versie = `${a.id}-${a.updatedAt.getTime()}`
                return (
                  <tr key={a.id} className="border-t border-gray-100 align-top">
                    <td className="whitespace-nowrap py-2 pr-3 text-xs text-gray-600">{moment(a.createdAt)}</td>
                    <td className="py-2 pr-3">
                      <div className="text-xs text-gray-500">{SOORT_NAAM[a.soort]}</div>
                      <a href={`mailto:${a.email}`} className="text-jr-link font-medium">{a.email}</a>
                      {(g.bedrijf || g.naam) && <div className="text-xs text-gray-600">{[g.naam, g.bedrijf].filter(Boolean).join(' · ')}</div>}
                      {a.bron && <div className="text-xs text-gray-500">Begonnen op {a.bron}</div>}
                      <details className="mt-1 text-xs">
                        <summary className="cursor-pointer text-gray-500">Antwoorden ({antwoorden.length})</summary>
                        {antwoorden.length === 0 ? (
                          <p className="mt-1 text-gray-500">Nog geen antwoorden.</p>
                        ) : (
                          <dl className="mt-1 space-y-1 border-l border-gray-200 pl-3">
                            {antwoorden.map(([k, v]) => (
                              <div key={k}>
                                <dt className="text-gray-500">{vraagNaam(k)}</dt>
                                <dd className="whitespace-pre-line text-gray-800">{antwoordTekst(v)}</dd>
                              </div>
                            ))}
                          </dl>
                        )}
                        {a.utm && Object.keys(a.utm).length > 0 && (
                          <p className="mt-1 text-gray-500">Campagne: {Object.entries(a.utm).map(([k, v]) => `${k}=${v}`).join(', ')}</p>
                        )}
                      </details>
                    </td>
                    <td className="whitespace-nowrap py-2 pr-3 text-xs">
                      {a.afgerond ? (
                        <span className="text-[#1D7D3F]"><span aria-hidden="true">✓ </span>Afgerond</span>
                      ) : (
                        <span className="text-gray-700">Niet afgerond</span>
                      )}
                      <div className="text-gray-500">stap {a.stap}</div>
                    </td>
                    <td className="py-2 pr-3"><Status status={a.status} /></td>
                    <td className="py-2 pr-3">
                      <ActionForm key={versie} action={aanvraagBijwerkenActie} submitLabel="Opslaan" meldGelukt={false} resetOnSuccess={false} bevestig={false} className="grid gap-2" submitClassName="bg-white text-jr-text border border-gray-300 hover:bg-gray-50">
                        <input type="hidden" name="id" value={a.id} />
                        <select name="status" defaultValue={a.status} aria-label={`Status van de aanvraag van ${a.email}`} className="rounded-md border border-gray-300 px-2 py-1.5 text-sm text-gray-900">
                          {AANVRAAG_STATUSSEN.map((s) => (<option key={s} value={s}>{AANVRAAG_STATUS_NAAM[s]}</option>))}
                        </select>
                        <textarea name="notitie" defaultValue={a.notitie ?? ''} rows={2} aria-label={`Notitie bij de aanvraag van ${a.email}`} placeholder="Notitie voor het team" className="min-w-[220px] rounded-md border border-gray-300 px-2 py-1.5 text-sm text-gray-900" />
                      </ActionForm>
                    </td>
                    <td className="py-2 text-xs">
                      {a.soort === 'intelligence' && (
                        <div className="mb-3 grid gap-2 border-b border-gray-100 pb-3">
                          <div className="font-medium text-gray-800">
                            Intelligence{a.intelligenceStatus ? `: ${INTELLIGENCE_STATUS_NAAM[a.intelligenceStatus]}` : ''}
                          </div>
                          {a.klantId && (
                            <ActionForm key={`intel-${versie}-${a.intelligenceStatus}`} action={zetIntelligenceStatusActie} submitLabel="Status opslaan" meldGelukt={false} resetOnSuccess={false} bevestig={false} className="flex flex-wrap items-center gap-2" submitClassName="bg-white text-jr-text border border-gray-300 hover:bg-gray-50">
                              <input type="hidden" name="organizationId" value={a.klantId} />
                              <input type="hidden" name="slug" value={a.klantSlug ?? ''} />
                              <select name="status" defaultValue={a.intelligenceStatus ?? ''} aria-label={`Intelligence-status van ${a.klantNaam ?? a.email}`} className="rounded-md border border-gray-300 px-2 py-1 text-xs text-gray-900">
                                <option value="">Geen Intelligence</option>
                                {INTELLIGENCE_STATUSSEN.map((st) => (<option key={st} value={st}>{INTELLIGENCE_STATUS_NAAM[st]}</option>))}
                              </select>
                            </ActionForm>
                          )}
                          <ActionForm key={`toegang-${versie}`} action={stuurPortaaltoegangActie} submitLabel="Stuur portaaltoegang" geluktTekst="Uitnodiging verstuurd." resetOnSuccess={false} bevestig className="grid gap-1">
                            <input type="hidden" name="id" value={a.id} />
                            <span className="text-gray-500">
                              {a.laatsteUitnodiging
                                ? `Laatste uitnodiging ${moment(a.laatsteUitnodiging)}. Hooguit één per 24 uur.`
                                : autoUitnodigen()
                                  ? 'Nog geen uitnodiging verstuurd. Koppelt het bedrijf als dat nog niet was.'
                                  : 'Automatisch uitnodigen staat uit. Koppelt het bedrijf als dat nog niet was.'}
                            </span>
                          </ActionForm>
                        </div>
                      )}
                      {a.dealId ? (
                        <div>
                          <div className="text-gray-800">{a.dealTitel ?? 'Deal'}</div>
                          {a.klantSlug ? (
                            <Link href={`/beheer/klanten/${a.klantSlug}`} className="text-jr-link">Naar {a.klantNaam ?? 'het bedrijf'}</Link>
                          ) : (
                            <Link href="/beheer/pijplijn" className="text-jr-link">Naar de pijplijn</Link>
                          )}
                        </div>
                      ) : (
                        <ActionForm key={`deal-${versie}`} action={aanvraagDealActie} submitLabel="Maak een deal" meldGelukt resetOnSuccess={false} bevestig className="grid gap-1">
                          <input type="hidden" name="id" value={a.id} />
                          <span className="text-gray-500">Bedrijf, contactpersoon en deal in de eerste fase. Wat al bestaat, wordt gekoppeld.</span>
                        </ActionForm>
                      )}
                      <ActionForm key={`weg-${versie}`} action={aanvraagVerwijderActie} submitLabel="Verwijderen" meldGelukt={false} resetOnSuccess={false} bevestig className="mt-3 grid gap-1" submitClassName="bg-white text-[#C02A22] border border-gray-300 hover:bg-gray-50">
                        <input type="hidden" name="id" value={a.id} />
                        <span className="text-gray-500">Bijvoorbeeld een test. Je klikt twee keer; daarna is hij weg.{a.dealId ? ' De deal blijft in de pijplijn staan.' : ''}</span>
                      </ActionForm>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
        {lijst.length > PER_PAGINA && (
          <div className="mt-3 flex gap-3 text-sm">
            {pagina > 1 && <Link href={link({ pagina: String(pagina - 1) })} className="text-jr-link">← Vorige</Link>}
            {pagina * PER_PAGINA < lijst.length && <Link href={link({ pagina: String(pagina + 1) })} className="text-jr-link">Volgende →</Link>}
          </div>
        )}
      </section>
    </AppShell>
  )
}
