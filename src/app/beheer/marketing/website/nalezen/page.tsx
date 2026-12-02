import Link from 'next/link'
import { AppShell } from '@/components/AppShell'
import { PaginaKop, type Cijfer } from '@/components/PaginaKop'
import { ActionForm } from '@/components/ActionForm'
import { ChatMarkering, WebsiteTabs } from '@/components/marketing/WebsiteKop'
import { SelecteerAlles } from '@/components/marketing/SelecteerAlles'
import { marketingGebruiker } from '@/lib/marketing/toegang'
import { magMarketing } from '@/lib/marketing/registers'
import { lijstWebsitePaginas, logboek } from '@/lib/marketing/nalezen'
import { MAX_PRAKTIJK, REVIEW_STATUSSEN, STATUS_NAAM, ZONDER_ONDERDEEL, filterPaginas, siteLink, telStand, type ReviewStatus } from '@/lib/marketing/nalezen-regels'
import { contentAkkoord } from '@/lib/publiek/content'
import { uitDeChat } from '@/lib/marketing/sync'
import { formatDate } from '@/lib/dates'
import { paginaBijwerkenActie, paginasOphalenActie, praktijkActie, selectieStatusActie } from '../../../nalezen-actions'

/**
 * Nalezen van jamesrobinson.nl. Elke pagina van de site staat hier, met wie
 * hem las en wie akkoord gaf. Een pagina gaat pas in Google als hij akkoord
 * is. De tekst zelf staat in de code van de website: dit scherm is de toets,
 * geen editor. Alleen "Uit de praktijk" schrijf je hier: een eigen voorbeeld
 * dat de site als apart blok op de pagina zet.
 */
const PER_PAGINA = 100
const SELECTIE = 'nalezen-selectie'

const STIJL: Record<ReviewStatus, { teken: string; klasse: string }> = {
  te_lezen: { teken: '○', klasse: 'text-gray-700' },
  gelezen: { teken: '→', klasse: 'text-[#0857C3]' },
  aanpassen: { teken: '✎', klasse: 'text-[#94590A]' },
  akkoord: { teken: '✓', klasse: 'text-[#1D7D3F] font-medium' },
}

function Status({ status }: { status: ReviewStatus }) {
  const s = STIJL[status]
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap ${s.klasse}`}>
      <span aria-hidden="true">{s.teken}</span>
      {STATUS_NAAM[status]}
    </span>
  )
}

export default async function Nalezen({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await marketingGebruiker()
  const sp = await searchParams
  const magAkkoord = magMarketing(user.role, 'beoordelen')
  const [rijen, uitContent, chat] = await Promise.all([lijstWebsitePaginas(), contentAkkoord(), uitDeChat()])
  // Uit de chat: een pagina waarvan de nieuwe tekst in Content op akkoord wacht.
  const chatOpPad = new Map(chat.filter((c) => c.pad).map((c) => [c.pad!, c]))
  // Nalezen gaat op in de goedkeuring: een goedgekeurde nl-versie in Content telt op de site als akkoord.
  const viaContent = new Map(uitContent.map((c) => [c.pad, c]))
  const stand = telStand(rijen)
  const verwijderd = sp.verwijderd === 'ja'
  const lijst = filterPaginas(rijen, { onderdeel: sp.onderdeel, soort: sp.soort, status: sp.status, q: sp.q, verwijderd })
  const pagina = Math.max(1, Number(sp.pagina) || 1)
  const zichtbaar = lijst.slice((pagina - 1) * PER_PAGINA, pagina * PER_PAGINA)
  const regels = await logboek(zichtbaar.map((r) => r.id))
  const aantalWeg = rijen.filter((r) => r.removedAt).length
  const laatst = rijen.reduce<Date | null>((m, r) => (r.lastSeenAt && (!m || r.lastSeenAt > m) ? r.lastSeenAt : m), null)
  const basis = process.env.WEBSITE_URL

  const onderdelen = [...new Set(rijen.map((r) => r.section ?? ZONDER_ONDERDEEL))].sort((a, b) => a.localeCompare(b, 'nl'))
  const soorten = [...new Set(rijen.map((r) => r.kind).filter((k): k is string => !!k))].sort((a, b) => a.localeCompare(b, 'nl'))
  const statusOpties = REVIEW_STATUSSEN.map((s) => ({ value: s, label: STATUS_NAAM[s], disabled: s === 'akkoord' && !magAkkoord }))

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

  const t = stand.totaal
  const cijfers: Cijfer[] = [
    { label: 'Pagina’s op de site', waarde: String(t.totaal), hint: laatst ? `laatst opgehaald ${formatDate(laatst)}` : 'nog niet opgehaald' },
    { label: 'Te lezen', waarde: String(t.te_lezen), toon: t.te_lezen ? 'let-op' : 'normaal' },
    { label: 'Gelezen', waarde: String(t.gelezen), hint: 'wacht op akkoord' },
    { label: 'Aanpassen', waarde: String(t.aanpassen), toon: t.aanpassen ? 'let-op' : 'normaal' },
    { label: 'Akkoord', waarde: t.totaal ? `${t.akkoord} van ${t.totaal}` : '0', toon: t.totaal && t.akkoord === t.totaal ? 'goed' : 'normaal', hint: 'mag in Google' },
  ]

  return (
    <AppShell user={user} actief="mkt-website">
      <PaginaKop
        titel="Nalezen"
        uitleg="Elke pagina van jamesrobinson.nl, met wie hem las en wie akkoord gaf. Een pagina gaat pas in Google als hij akkoord is: hier, of doordat zijn Nederlandse versie in Content is goedgekeurd. De tekst pas je aan in de code van de website of in Content, niet hier; alleen het blok Uit de praktijk schrijf je hier."
        cijfers={cijfers}
        acties={
          <ActionForm action={paginasOphalenActie} submitLabel="Pagina’s ophalen" meldGelukt={false} resetOnSuccess={false} className="flex flex-col items-end gap-2">
            <span className="sr-only">Haalt de lijst met pagina’s op bij de website</span>
          </ActionForm>
        }
      />
      <WebsiteTabs actief="nalezen" />

      <section className="mb-6 overflow-x-auto rounded-xl bg-white p-4 shadow-sm">
        <h2 className="mb-1 text-base">Stand per onderdeel</h2>
        <p className="mb-3 text-xs text-gray-500">Pagina’s die niet meer op de site staan, tellen niet mee.</p>
        {stand.perOnderdeel.length === 0 ? (
          <p className="text-sm text-gray-600">Nog geen pagina’s. Klik op Pagina’s ophalen om de lijst van de website binnen te halen.</p>
        ) : (
          <table className="w-full min-w-[560px] text-sm">
            <thead>
              <tr className="text-left text-xs text-gray-500">
                <th className="pb-2 pr-3 font-normal">Onderdeel</th>
                <th className="pb-2 pr-3 text-right font-normal">Pagina’s</th>
                {REVIEW_STATUSSEN.map((s) => (<th key={s} className="pb-2 pr-3 text-right font-normal">{STATUS_NAAM[s]}</th>))}
              </tr>
            </thead>
            <tbody>
              {[...stand.perOnderdeel, stand.totaal].map((r) => (
                <tr key={r.onderdeel} className={`border-t border-gray-100 ${r === stand.totaal ? 'font-medium' : ''}`}>
                  <td className="py-1.5 pr-3">
                    {r === stand.totaal ? r.onderdeel : <Link href={`?onderdeel=${encodeURIComponent(r.onderdeel)}`} className="text-jr-link">{r.onderdeel}</Link>}
                  </td>
                  <td className="tabular py-1.5 pr-3 text-right">{r.totaal}</td>
                  {REVIEW_STATUSSEN.map((s) => (<td key={s} className="tabular py-1.5 pr-3 text-right">{r[s]}</td>))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <form method="get" className="mb-4 grid gap-3 rounded-xl bg-white p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-5">
        <label className="text-xs text-gray-600 sm:col-span-2 lg:col-span-5">
          Zoeken
          <input name="q" defaultValue={sp.q ?? ''} placeholder="Titel of pad" className="mt-1 block w-full rounded-md border border-gray-300 px-2 py-1.5 text-sm text-gray-900" />
        </label>
        {sel('onderdeel', 'Onderdeel', onderdelen.map((o) => [o, o]))}
        {sel('soort', 'Soort', soorten.map((s) => [s, s]))}
        {sel('status', 'Status', REVIEW_STATUSSEN.map((s) => [s, STATUS_NAAM[s]]))}
        {sel('verwijderd', 'Op de site', [['ja', 'Niet meer op de site']])}
        <div className="flex items-end gap-2">
          <button className="bg-jr-btn hover:bg-jr-btnhover rounded-full px-4 py-1.5 text-sm text-white">Filteren</button>
          <Link href="/beheer/marketing/website/nalezen" className="text-sm text-gray-600">Wissen</Link>
        </div>
      </form>

      {verwijderd ? (
        <p className="mb-4 rounded-xl bg-[#FFF6E5] p-4 text-sm text-[#7A4A00]">
          Dit zijn pagina’s die de website niet meer meldt. Ze tellen niet mee en gaan niet als akkoord naar de site. Hun status en notities blijven bewaard voor als ze terugkomen.
        </p>
      ) : aantalWeg > 0 ? (
        <p className="mb-4 text-xs text-gray-500">
          {aantalWeg} pagina(’s) staan niet meer op de site en zijn verborgen. <Link href="?verwijderd=ja" className="text-jr-link">Bekijken</Link>
        </p>
      ) : null}

      <section className="mb-4 rounded-xl bg-white p-4 shadow-sm">
        <ActionForm id={SELECTIE} action={selectieStatusActie} submitLabel="Status geven" meldGelukt={false} resetOnSuccess={false} bevestig={false} className="flex flex-wrap items-end gap-3" knopInRij>
          <label className="text-xs text-gray-600">
            Aangevinkte pagina’s
            <select name="status" defaultValue="" className="mt-1 block rounded-md border border-gray-300 px-2 py-1.5 text-sm text-gray-900">
              <option value="" disabled>Kies een status</option>
              {statusOpties.map((o) => (<option key={o.value} value={o.value} disabled={o.disabled}>{o.label}</option>))}
            </select>
          </label>
        </ActionForm>
        {!magAkkoord && <p className="mt-2 text-xs text-gray-500">Akkoord geven of intrekken doet een beheerder.</p>}
      </section>

      <section className="mb-6 overflow-x-auto rounded-xl bg-white p-4 shadow-sm">
        <p className="mb-2 text-xs text-gray-500">{lijst.length} pagina(’s){lijst.length > PER_PAGINA ? `, pagina ${pagina}` : ''}</p>
        {zichtbaar.length === 0 ? <p className="text-sm text-gray-600">Niets gevonden.</p> : (
          <table className="w-full min-w-[960px] text-sm">
            <thead>
              <tr className="text-left text-xs text-gray-500">
                <th className="pb-2 pr-3 font-normal"><SelecteerAlles formulier={SELECTIE} naam="ids" /></th>
                <th className="pb-2 pr-3 font-normal">Pagina</th>
                <th className="pb-2 pr-3 font-normal">Onderdeel · soort</th>
                <th className="pb-2 pr-3 font-normal">Status</th>
                <th className="pb-2 pr-3 font-normal">Akkoord</th>
                <th className="pb-2 font-normal">Status en notities</th>
              </tr>
            </thead>
            <tbody>
              {zichtbaar.map((r) => {
                const url = siteLink(basis, r.path)
                const hist = regels.filter((e) => e.pageId === r.id)
                // Verandert de regel op de server (ook via de selectie), dan opnieuw
                // opbouwen: anders blijft een oude status in de keuzelijst staan en
                // zet de volgende klik op Opslaan hem terug.
                const versie = `${r.id}-${r.updatedAt.getTime()}`
                return (
                  <tr key={r.id} className="border-t border-gray-100 align-top">
                    <td className="py-2 pr-3">
                      <input key={versie} type="checkbox" name="ids" value={r.id} form={SELECTIE} aria-label={`Selecteer ${r.title}`} className="accent-jr-blue h-4 w-4" />
                    </td>
                    <td className="py-2 pr-3">
                      <div className="font-medium">{r.title}</div>
                      {url ? (
                        <a href={url} target="_blank" rel="noopener noreferrer" className="text-jr-link text-xs">{r.path} ↗<span className="sr-only"> (opent in een nieuw tabblad)</span></a>
                      ) : (
                        <span className="text-xs text-gray-500">{r.path}</span>
                      )}
                      {r.removedAt && <div className="text-xs text-[#94590A]">Niet meer op de site sinds {formatDate(r.removedAt)}</div>}
                      {chatOpPad.has(r.path) && (
                        <div><Link href={`/beheer/marketing/website/content/${chatOpPad.get(r.path)!.id}`} aria-label={`${r.title}: uit de chat, wacht op akkoord in Content`}><ChatMarkering sinds={chatOpPad.get(r.path)!.sinds} /></Link></div>
                      )}
                      {hist.length > 0 && (
                        <details className="mt-1 text-xs">
                          <summary className="cursor-pointer text-gray-500">Geschiedenis ({hist.length})</summary>
                          <ol className="mt-1 space-y-1 border-l border-gray-200 pl-3">
                            {hist.map((e) => (
                              <li key={e.id}>
                                <span className="text-gray-500">{e.createdAt.toLocaleString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Amsterdam' })}</span>
                                {' · '}{e.door ?? 'Onbekend'}{' · '}
                                {e.practiceText !== null ? (
                                  <>
                                    <span className="text-gray-700">{e.practiceText ? 'Uit de praktijk gewijzigd' : 'Uit de praktijk weggehaald'}</span>
                                    {e.practiceText && <p className="whitespace-pre-line text-gray-600">{e.practiceText}</p>}
                                  </>
                                ) : (
                                  <>
                                    <Status status={e.status} />
                                    {e.notes && <p className="whitespace-pre-line text-gray-600">{e.notes}</p>}
                                  </>
                                )}
                              </li>
                            ))}
                          </ol>
                        </details>
                      )}
                    </td>
                    <td className="py-2 pr-3 text-gray-600">{r.section ?? '–'}{r.kind ? ` · ${r.kind}` : ''}</td>
                    <td className="py-2 pr-3"><Status status={r.status} /></td>
                    <td className="py-2 pr-3 text-xs text-gray-600">
                      {r.status === 'akkoord' && r.approvedAt ? <>{r.door ?? 'Onbekend'}<br />{formatDate(r.approvedAt)}</> : viaContent.has(r.path) ? null : '–'}
                      {viaContent.has(r.path) && (() => {
                        const c = viaContent.get(r.path)!
                        return (
                          <p className={r.status === 'akkoord' ? 'mt-1' : ''}>
                            <Link href={`/beheer/marketing/website/content/${c.id}`} className="text-jr-link">Goedgekeurd in Content</Link>
                            <br />{c.door ?? 'Onbekend'} · {formatDate(new Date(c.op))}
                            {r.status !== 'akkoord' && <><br /><span className="text-[#1D7D3F]">telt op de site als akkoord</span></>}
                          </p>
                        )
                      })()}
                    </td>
                    <td className="py-2">
                      <ActionForm key={versie} action={paginaBijwerkenActie} submitLabel="Opslaan" meldGelukt={false} resetOnSuccess={false} bevestig={false} className="grid gap-2" submitClassName="bg-white text-jr-text border border-gray-300 hover:bg-gray-50">
                        <input type="hidden" name="id" value={r.id} />
                        <select name="status" defaultValue={r.status} aria-label={`Status van ${r.title}`} className="rounded-md border border-gray-300 px-2 py-1.5 text-sm text-gray-900">
                          {statusOpties.map((o) => (<option key={o.value} value={o.value} disabled={o.disabled && r.status !== 'akkoord'}>{o.label}</option>))}
                        </select>
                        <textarea name="notes" defaultValue={r.notes ?? ''} rows={2} aria-label={`Notities bij ${r.title}`} placeholder="Wat moet er anders?" className="min-w-[240px] rounded-md border border-gray-300 px-2 py-1.5 text-sm text-gray-900" />
                      </ActionForm>
                      <ActionForm key={`praktijk-${versie}`} action={praktijkActie} submitLabel="Voorbeeld opslaan" meldGelukt={false} resetOnSuccess={false} bevestig={false} className="mt-3 grid gap-1 border-t border-gray-100 pt-3" submitClassName="bg-white text-jr-text border border-gray-300 hover:bg-gray-50">
                        <input type="hidden" name="id" value={r.id} />
                        <label htmlFor={`praktijk-${r.id}`} className="text-xs font-medium text-gray-700">Uit de praktijk</label>
                        <p id={`praktijk-uitleg-${r.id}`} className="text-xs text-gray-500">Je eigen voorbeeld of metafoor. Verschijnt op de pagina zodra je het opslaat. Leeg = geen blok.</p>
                        <textarea id={`praktijk-${r.id}`} name="praktijk" defaultValue={r.practiceText ?? ''} rows={3} maxLength={MAX_PRAKTIJK} aria-describedby={`praktijk-uitleg-${r.id}`} className="min-w-[240px] rounded-md border border-gray-300 px-2 py-1.5 text-sm text-gray-900" />
                        {r.practiceUpdatedAt && <p className="text-xs text-gray-500">Laatst gewijzigd {formatDate(r.practiceUpdatedAt)}</p>}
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
