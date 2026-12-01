import Link from 'next/link'
import { AppShell } from '@/components/AppShell'
import { PaginaKop, type Cijfer } from '@/components/PaginaKop'
import { ActionForm } from '@/components/ActionForm'
import { WebsiteTabs } from '@/components/marketing/WebsiteKop'
import { SelecteerAlles } from '@/components/marketing/SelecteerAlles'
import { marketingGebruiker } from '@/lib/marketing/toegang'
import { lijstKwaliteit, spellingFouten, verloop } from '@/lib/marketing/kwaliteit'
import { MAX_SELECTIE, SORTERINGEN, filterKwaliteit, scoreKleur, telKwaliteit } from '@/lib/marketing/kwaliteit-regels'
import { REVIEW_STATUSSEN, STATUS_NAAM, ZONDER_ONDERDEEL, siteLink, type ReviewStatus } from '@/lib/marketing/nalezen-regels'
import { formatDate } from '@/lib/dates'
import type { WebsiteSpellingFout } from '@/db/schema'
import { kwaliteitOphalenActie, spellingPaginaActie, spellingSelectieActie } from '../../../kwaliteit-actions'

/**
 * Kwaliteit van jamesrobinson.nl. De website rekent per inhoudspagina een
 * score uit; hier staat die score met de redenen van aftrek, het verloop, en
 * de uitkomst van de spellingcontrole (LanguageTool). Bedoeld om te kiezen
 * welke pagina's eerst beter moeten, naast Nalezen.
 */

// De spellingcontrole wacht tussen verzoeken aan LanguageTool; geef de actie de ruimte.
export const maxDuration = 26

const PER_PAGINA = 100
const SELECTIE = 'kwaliteit-selectie'

const KLEUR = {
  goed: 'bg-[#E6F7EB] text-[#1D7D3F]',
  matig: 'bg-[#FFF6E5] text-[#7A4A00]',
  zwak: 'bg-[#FDECEA] text-[#C02A22]',
} as const
const KLEUR_NAAM = { goed: 'goed', matig: 'matig', zwak: 'zwak' } as const

const STATUS_STIJL: Record<ReviewStatus, string> = {
  te_lezen: 'text-gray-700',
  gelezen: 'text-[#0857C3]',
  aanpassen: 'text-[#94590A]',
  akkoord: 'text-[#1D7D3F] font-medium',
}

function Score({ score }: { score: number }) {
  const k = scoreKleur(score)
  return (
    <span className={`tabular inline-block min-w-10 rounded-full px-2 py-0.5 text-center font-medium ${KLEUR[k]}`}>
      {score}
      <span className="sr-only"> ({KLEUR_NAAM[k]})</span>
    </span>
  )
}

const tijdstip = (d: Date) =>
  d.toLocaleString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Amsterdam' })

function Fout({ f }: { f: WebsiteSpellingFout }) {
  const { tekst, begin, lengte } = f.context
  return (
    <li>
      <p className="text-gray-600">
        {tekst.slice(0, begin)}
        <mark className="rounded bg-[#FDECEA] px-0.5 text-[#C02A22]">{tekst.slice(begin, begin + lengte)}</mark>
        {tekst.slice(begin + lengte)}
      </p>
      <p>
        {f.bericht}
        {f.voorstellen.length > 0 && <> Voorstel: <strong>{f.voorstellen.slice(0, 3).join(', ')}</strong></>}
      </p>
      <p className="text-gray-400">{f.regel}</p>
    </li>
  )
}

export default async function Kwaliteit({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await marketingGebruiker()
  const sp = await searchParams
  const rijen = await lijstKwaliteit()
  const stand = telKwaliteit(rijen)
  const lijst = filterKwaliteit(rijen, { onderdeel: sp.onderdeel, soort: sp.soort, status: sp.status, spelling: sp.spelling === 'ja', q: sp.q, sorteer: sp.sorteer })
  const pagina = Math.max(1, Number(sp.pagina) || 1)
  const zichtbaar = lijst.slice((pagina - 1) * PER_PAGINA, pagina * PER_PAGINA)
  const ids = zichtbaar.map((r) => r.id)
  const [metingen, fouten] = await Promise.all([verloop(ids), spellingFouten(ids)])
  const basis = process.env.WEBSITE_URL
  const opSite = rijen.filter((r) => !r.removedAt)
  const zonderScore = opSite.filter((r) => r.score === null).length
  const laatst = rijen.reduce<Date | null>((m, r) => (r.measuredAt && (!m || r.measuredAt > m) ? r.measuredAt : m), null)

  const metScore = opSite.filter((r) => r.score !== null)
  const onderdelen = [...new Set(metScore.map((r) => r.section ?? ZONDER_ONDERDEEL))].sort((a, b) => a.localeCompare(b, 'nl'))
  const soorten = [...new Set(metScore.map((r) => r.data?.soort ?? r.kind).filter((k): k is string => !!k))].sort((a, b) => a.localeCompare(b, 'nl'))

  const sel = (name: string, label: string, opties: [string, string][], leeg = 'Alle') => (
    <label className="text-xs text-gray-600">
      {label}
      <select name={name} defaultValue={sp[name] ?? ''} className="mt-1 block w-full rounded-md border border-gray-300 px-2 py-1.5 text-sm text-gray-900">
        <option value="">{leeg}</option>
        {opties.map(([v, l]) => (<option key={v} value={v}>{l}</option>))}
      </select>
    </label>
  )
  const link = (extra: Record<string, string>) =>
    `?${new URLSearchParams({ ...(Object.fromEntries(Object.entries(sp).filter(([, v]) => v)) as Record<string, string>), ...extra })}`

  const cijfers: Cijfer[] = [
    {
      label: 'Gemiddelde score',
      waarde: stand.gemiddelde === null ? '–' : String(stand.gemiddelde),
      hint: laatst ? `${stand.metScore} pagina’s, gemeten ${formatDate(laatst)}` : 'nog niet opgehaald',
      toon: stand.gemiddelde === null ? 'stil' : stand.gemiddelde >= 80 ? 'goed' : stand.gemiddelde < 60 ? 'let-op' : 'normaal',
    },
    { label: 'Onder 60', waarde: String(stand.onder60), toon: stand.onder60 ? 'let-op' : 'normaal' },
    { label: 'Zonder praktijkvoorbeeld', waarde: String(stand.zonderPraktijk), toon: stand.zonderPraktijk ? 'let-op' : 'normaal' },
    { label: 'Met taalfouten', waarde: String(stand.metTaalfouten), hint: 'volgens de site', toon: stand.metTaalfouten ? 'let-op' : 'normaal' },
    {
      label: 'Met spellingfouten',
      waarde: String(stand.metSpellingfouten),
      hint: stand.nietGecontroleerd ? `${stand.nietGecontroleerd} nog niet gecontroleerd` : 'alles gecontroleerd',
      toon: stand.metSpellingfouten ? 'let-op' : 'normaal',
    },
  ]

  return (
    <AppShell user={user} actief="mkt-website">
      <PaginaKop
        titel="Kwaliteit"
        uitleg={
          <>
            De score (0 tot 100) is een hulpmiddel om te sorteren: welke pagina moet eerst beter. De website rekent hem uit op basis van wat Google zegt te
            waarderen: ervaring uit de praktijk, eigenheid, behulpzame inhoud en leesbaarheid. Het is geen oordeel van Google zelf. Na de lancering komen
            indexering en prestaties uit Search Console erbij.
          </>
        }
        cijfers={cijfers}
        acties={
          <ActionForm action={kwaliteitOphalenActie} submitLabel="Scores ophalen" meldGelukt={false} resetOnSuccess={false} className="flex flex-col items-end gap-2">
            <span className="sr-only">Haalt de kwaliteitsscores op bij de website</span>
          </ActionForm>
        }
      />
      <WebsiteTabs actief="kwaliteit" />

      <section className="mb-6 overflow-x-auto rounded-xl bg-white p-4 shadow-sm">
        <h2 className="mb-1 text-base">Gemiddelde per onderdeel</h2>
        <p className="mb-3 text-xs text-gray-500">
          Alleen inhoudspagina’s die nog op de site staan. {zonderScore > 0 && `${zonderScore} pagina(’s) zonder score (zoals overzichtspagina’s) tellen niet mee.`}
        </p>
        {stand.perOnderdeel.length === 0 ? (
          <p className="text-sm text-gray-600">Nog geen scores. Klik op Scores ophalen, of haal onder Nalezen eerst de pagina’s op.</p>
        ) : (
          <table className="w-full min-w-[400px] text-sm">
            <thead>
              <tr className="text-left text-xs text-gray-500">
                <th className="pb-2 pr-3 font-normal">Onderdeel</th>
                <th className="pb-2 pr-3 text-right font-normal">Pagina’s</th>
                <th className="pb-2 pr-3 text-right font-normal">Gemiddelde score</th>
              </tr>
            </thead>
            <tbody>
              {stand.perOnderdeel.map((r) => (
                <tr key={r.onderdeel} className="border-t border-gray-100">
                  <td className="py-1.5 pr-3"><Link href={`?onderdeel=${encodeURIComponent(r.onderdeel)}`} className="text-jr-link">{r.onderdeel}</Link></td>
                  <td className="tabular py-1.5 pr-3 text-right">{r.paginas}</td>
                  <td className="py-1.5 pr-3 text-right"><Score score={r.gemiddelde} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <form method="get" className="mb-4 grid gap-3 rounded-xl bg-white p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-6">
        <label className="text-xs text-gray-600 sm:col-span-2 lg:col-span-6">
          Zoeken
          <input name="q" defaultValue={sp.q ?? ''} placeholder="Titel of pad" className="mt-1 block w-full rounded-md border border-gray-300 px-2 py-1.5 text-sm text-gray-900" />
        </label>
        {sel('onderdeel', 'Onderdeel', onderdelen.map((o) => [o, o]))}
        {sel('soort', 'Soort', soorten.map((s) => [s, s]))}
        {sel('status', 'Status in Nalezen', REVIEW_STATUSSEN.map((s) => [s, STATUS_NAAM[s]]))}
        {sel('spelling', 'Spelling', [['ja', 'Alleen met spellingfouten']])}
        {sel('sorteer', 'Sorteren', Object.entries(SORTERINGEN).filter(([k]) => k !== 'laagste'), SORTERINGEN.laagste)}
        <div className="flex items-end gap-2">
          <button className="bg-jr-btn hover:bg-jr-btnhover rounded-full px-4 py-1.5 text-sm text-white">Filteren</button>
          <Link href="/beheer/marketing/website/kwaliteit" className="text-sm text-gray-600">Wissen</Link>
        </div>
      </form>

      <section className="mb-4 rounded-xl bg-white p-4 shadow-sm">
        <ActionForm id={SELECTIE} action={spellingSelectieActie} submitLabel="Spelling controleren" meldGelukt={false} resetOnSuccess={false} bevestig={false} className="flex flex-wrap items-end gap-3" knopInRij>
          <p className="text-sm text-gray-700">Aangevinkte pagina’s (hooguit {MAX_SELECTIE} per keer)</p>
        </ActionForm>
        <p className="mt-2 text-xs text-gray-500">
          LanguageTool controleert spelling en grammatica. De gratis versie doet een paar pagina’s per klik; klik nog eens voor de rest. Merk- en vaktermen
          zoals James Robinson, ROAS en GA4 tellen niet als fout.
        </p>
      </section>

      <section className="mb-6 overflow-x-auto rounded-xl bg-white p-4 shadow-sm">
        <p className="mb-2 text-xs text-gray-500">{lijst.length} pagina(’s){lijst.length > PER_PAGINA ? `, pagina ${pagina}` : ''}</p>
        {zichtbaar.length === 0 ? <p className="text-sm text-gray-600">Niets gevonden.</p> : (
          <table className="w-full min-w-[1200px] text-sm">
            <thead>
              <tr className="text-left text-xs text-gray-500">
                <th className="pb-2 pr-3 font-normal"><SelecteerAlles formulier={SELECTIE} naam="ids" /></th>
                <th className="pb-2 pr-3 font-normal">Pagina</th>
                <th className="pb-2 pr-3 font-normal">Onderdeel · soort</th>
                <th className="pb-2 pr-3 font-normal">Score</th>
                <th className="pb-2 pr-3 font-normal">Aftrek</th>
                <th className="pb-2 pr-3 text-right font-normal">Leesbaarheid</th>
                <th className="pb-2 pr-3 text-right font-normal">Woorden</th>
                <th className="pb-2 pr-3 text-right font-normal">Interne links</th>
                <th className="pb-2 pr-3 font-normal">Lijkt op</th>
                <th className="pb-2 pr-3 font-normal">Praktijk</th>
                <th className="pb-2 pr-3 font-normal">Spelling</th>
                <th className="pb-2 font-normal">Status in Nalezen</th>
              </tr>
            </thead>
            <tbody>
              {zichtbaar.map((r) => {
                const d = r.data
                const url = siteLink(basis, r.path)
                const hist = (metingen.get(r.id) ?? []).slice().reverse()
                const lijstFouten = fouten.get(r.id) ?? []
                const lijkt = d?.overlap?.met ? siteLink(basis, d.overlap.met) : null
                return (
                  <tr key={r.id} className="border-t border-gray-100 align-top">
                    <td className="py-2 pr-3">
                      <input type="checkbox" name="ids" value={r.id} form={SELECTIE} aria-label={`Selecteer ${r.title}`} className="accent-jr-blue h-4 w-4" />
                    </td>
                    <td className="py-2 pr-3">
                      <div className="font-medium">{r.title}</div>
                      {url ? (
                        <a href={url} target="_blank" rel="noopener noreferrer" className="text-jr-link text-xs">{r.path} ↗<span className="sr-only"> (opent in een nieuw tabblad)</span></a>
                      ) : (
                        <span className="text-xs text-gray-500">{r.path}</span>
                      )}
                    </td>
                    <td className="py-2 pr-3 text-gray-600">{r.section ?? '–'}{(d?.soort ?? r.kind) ? ` · ${d?.soort ?? r.kind}` : ''}</td>
                    <td className="py-2 pr-3">
                      <Score score={r.score!} />
                      {hist.length > 1 && (
                        <p className="mt-1 whitespace-nowrap text-xs text-gray-500" aria-label="Verloop van de score, oudste eerst">
                          {hist.map((m, i) => (
                            <span key={m.measuredAt.toISOString()} title={tijdstip(m.measuredAt)}>{i > 0 ? ' → ' : ''}{m.score}</span>
                          ))}
                        </p>
                      )}
                    </td>
                    <td className="py-2 pr-3 text-xs">
                      {d && d.aftrek.length > 0 ? (
                        <ul className="space-y-0.5">
                          {d.aftrek.map((a, i) => (<li key={i}><span className="tabular text-[#C02A22]">−{a.punten}</span> {a.reden}</li>))}
                        </ul>
                      ) : <span className="text-gray-500">Geen</span>}
                      {d && d.taal.length > 0 && (
                        <details className="mt-1">
                          <summary className="cursor-pointer text-gray-500">Taalpunten van de site ({d.taal.length})</summary>
                          <ul className="mt-1 space-y-0.5 text-gray-600">
                            {d.taal.map((t, i) => (<li key={i}>{t.regel}{t.fragment ? `: “${t.fragment}”` : ''}</li>))}
                          </ul>
                        </details>
                      )}
                    </td>
                    <td className="tabular py-2 pr-3 text-right">{d?.leesbaarheid ?? '–'}</td>
                    <td className="tabular py-2 pr-3 text-right">{d?.woorden ?? '–'}</td>
                    <td className="tabular py-2 pr-3 text-right">{d?.interneLinks ?? '–'}</td>
                    <td className="py-2 pr-3 text-xs">
                      {d?.overlap ? (
                        <>
                          <span className="tabular">{Math.round(d.overlap.score * 100)}%</span>
                          {d.overlap.met && (lijkt ? <> met <a href={lijkt} target="_blank" rel="noopener noreferrer" className="text-jr-link">{d.overlap.met}</a></> : <> met {d.overlap.met}</>)}
                        </>
                      ) : '–'}
                    </td>
                    <td className="py-2 pr-3">{d?.praktijk === true ? 'Ja' : d?.praktijk === false ? <span className="text-[#94590A]">Nee</span> : '–'}</td>
                    <td className="py-2 pr-3 text-xs">
                      {r.spelling === null ? (
                        <span className="text-gray-500">Nog niet</span>
                      ) : r.spelling === 0 ? (
                        <span className="text-[#1D7D3F]">Geen fouten</span>
                      ) : (
                        <details>
                          <summary className="cursor-pointer text-[#C02A22]">{r.spelling} fout(en)</summary>
                          <ol className="mt-1 max-w-sm space-y-2 border-l border-gray-200 pl-3">
                            {lijstFouten.map((f, i) => (<Fout key={i} f={f} />))}
                          </ol>
                        </details>
                      )}
                      {r.checkedAt && <div className="text-gray-400">{formatDate(r.checkedAt)}</div>}
                      <ActionForm action={spellingPaginaActie} submitLabel="Spelling controleren" meldGelukt={false} resetOnSuccess={false} bevestig={false} className="mt-1 grid gap-1" submitClassName="bg-white text-jr-text border border-gray-300 hover:bg-gray-50 whitespace-nowrap">
                        <input type="hidden" name="id" value={r.id} />
                      </ActionForm>
                    </td>
                    <td className={`py-2 whitespace-nowrap ${STATUS_STIJL[r.status]}`}>{STATUS_NAAM[r.status]}</td>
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
