import { redirect } from 'next/navigation'
import { asc, isNull } from 'drizzle-orm'
import { db } from '@/db'
import { organizations } from '@/db/schema'
import { getSessionUser } from '@/lib/auth'
import { AppShell } from '@/components/AppShell'
import { PaginaKop } from '@/components/PaginaKop'
import { ActionForm } from '@/components/ActionForm'
import { klantnummerVerschillen, koppelOverzicht, type KoppelRij } from '@/lib/moneybird/koppelen-db'
import { onzeWebhook, zonderSleutel } from '@/lib/moneybird/automatisch'
import type { MoneybirdWebhook } from '@/lib/moneybird/client'
import { datumInNederland } from '@/lib/moneybird/planning'
import { formatEuro } from '@/lib/money'
import { formatDate } from '@/lib/dates'
import {
  haalKoppelingenOpActie,
  koppelAanActie,
  maakBedrijfActie,
  neemKlantnummerOverActie,
  negeerActie,
  nietMeerNegerenActie,
  ontkoppelActie,
  telOmzetActie,
  wijsVoorstelAfActie,
  zetWebhookAanActie,
} from '../moneybird-koppel-actions'

/** Moneybird ophalen duurt een paar seconden: een jaar facturen en alle contacten. */
export const maxDuration = 26

const knopKlein = 'bg-jr-btn hover:bg-jr-btnhover text-white !min-h-0 !px-3.5 !py-1.5 !text-[13px]'
const knopLink = '!min-h-0 !bg-transparent !px-0 !py-0 !font-normal !text-[13px] text-jr-blue underline'
const veld = 'min-h-9 w-full rounded-full border border-gray-300 bg-white px-3.5 py-1.5 text-[14px] outline-none hover:border-gray-400 focus:border-jr-blue'

/**
 * Elk bedrijf dat een factuur van ons kreeg, hoort in het CRM. Dit scherm
 * zet de Moneybird-contacten naast de bedrijven: wat zeker is, koppelt het
 * portaal zelf; de rest kiest het team.
 */
export default async function MoneybirdKoppelenPage() {
  const user = await getSessionUser()
  if (!user) redirect('/login')
  if (user.role !== 'staff' && user.role !== 'admin') redirect('/')
  const beheerder = user.role === 'admin'

  const jaar = Number(datumInNederland(new Date()).slice(0, 4))
  const { open, gekoppeld, genegeerd } = await koppelOverzicht()
  const bedrijven = await db
    .select({ naam: organizations.name, slug: organizations.slug, nummer: organizations.customerNumber })
    .from(organizations)
    .where(isNull(organizations.samengevoegdIn))
    .orderBy(asc(organizations.name))
  const verschillen = await klantnummerVerschillen()
  // De webhook vragen kost een verzoek aan Moneybird; mislukt het, dan zeggen we dat gewoon.
  const webhook = await onzeWebhook().then((w) => ({ ok: true as const, w }), () => ({ ok: false as const }))
  const voorstellen = open.filter((r) => r.voorstel).length
  const automatisch = gekoppeld.filter((r) => r.wijze === 'automatisch').length

  return (
    <AppShell user={user} actief="klanten">
      <a href="/beheer/klanten" className="text-jr-blue text-sm hover:underline">&larr; Bedrijven</a>
      <PaginaKop
        titel="Moneybird koppelen"
        uitleg={
          <>
            Elk bedrijf dat in {jaar} een factuur van ons kreeg, hoort in het CRM. In Moneybird staat de naam op de
            factuur, in het CRM de naam waaronder we het bedrijf kennen. Op klantnummer of KvK-nummer koppelt het portaal
            zelf; de rest kies je hier.
          </>
        }
        acties={
          beheerder && (
            <>
              <ActionForm action={haalKoppelingenOpActie} submitLabel="Ophalen uit Moneybird" resetOnSuccess={false} geluktTekst="Opgehaald." className="">
                <span />
              </ActionForm>
              <ActionForm action={telOmzetActie} submitLabel={`Omzet ${jaar} opnieuw tellen`} resetOnSuccess={false} geluktTekst="Geteld." submitClassName="border border-gray-300 bg-white hover:border-gray-400" className="">
                <span />
              </ActionForm>
            </>
          )
        }
      />

      <dl className="mb-8 grid gap-3 sm:grid-cols-3">
        <Tegel label="Te koppelen" waarde={open.length} sub={voorstellen > 0 ? `waarvan ${voorstellen} met een voorstel` : undefined} nadruk={open.length > 0} />
        <Tegel label="Gekoppeld" waarde={gekoppeld.length} sub={automatisch > 0 ? `waarvan ${automatisch} automatisch` : undefined} />
        <Tegel label="Genegeerd" waarde={genegeerd.length} />
      </dl>

      <Webhook webhook={webhook} beheerder={beheerder} />

      {!beheerder && (
        <p className="mb-6 rounded bg-white p-3 text-sm text-gray-600 shadow-sm">Alleen een beheerder kan koppelen. Je ziet hier wel hoe het ervoor staat.</p>
      )}

      {/* Gedeeld door alle zoekvelden: één lijst, niet één per rij. */}
      <datalist id="crm-bedrijven">
        {bedrijven.map((b) => (
          <option key={b.slug} value={`${b.naam} (${b.slug})`}>{b.nummer ? `klant ${b.nummer}` : ''}</option>
        ))}
      </datalist>

      <section aria-labelledby="open-kop">
        <h2 id="open-kop" className="mb-3 text-lg">Te koppelen</h2>
        {open.length === 0 ? (
          <p className="rounded-xl bg-white p-6 text-center text-sm text-gray-600 shadow-sm">
            {gekoppeld.length + genegeerd.length === 0
              ? 'Nog niets opgehaald. Klik op Ophalen uit Moneybird.'
              : 'Alles is gekoppeld of genegeerd. Een nieuw contact in Moneybird komt hier vanzelf bij, als het portaal het niet zeker aan een bedrijf kan koppelen.'}
          </p>
        ) : (
          <ul className="space-y-3">
            {open.map((r) => <OpenRij key={r.moneybirdContactId} r={r} beheerder={beheerder} />)}
          </ul>
        )}
      </section>

      {verschillen.length > 0 && (
        <section aria-labelledby="nummers-kop" className="mt-10">
          <h2 id="nummers-kop" className="text-lg">Klantnummer wijkt af van Moneybird ({verschillen.length})</h2>
          <p className="mb-3 mt-1 max-w-3xl text-sm text-gray-600">
            Moneybird is de bron van het klantnummer. Het klantnummer stuurt ook ClickUp aan: neem het pas over als de
            ClickUp-automatisering is nagekeken.
          </p>
          <div className="overflow-x-auto rounded-xl bg-white shadow-sm">
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-gray-600">
                <tr className="border-b border-gray-200">
                  <th className="px-4 py-2 font-normal">Bedrijf</th>
                  <th className="px-4 py-2 font-normal">In het portaal</th>
                  <th className="px-4 py-2 font-normal">In Moneybird</th>
                  <th className="px-4 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {verschillen.map((v) => (
                  <tr key={v.id}>
                    <td className="px-4 py-2.5"><a href={`/beheer/klanten/${v.slug}`} className="text-jr-blue hover:underline">{v.naam}</a></td>
                    <td className="tabular px-4 py-2.5">{v.portaal ?? <span className="text-gray-600">leeg</span>}</td>
                    <td className="tabular px-4 py-2.5">{v.moneybird}</td>
                    <td className="px-4 py-2.5 text-right">
                      {beheerder && (
                        <ActionForm action={neemKlantnummerOverActie} submitLabel="Overnemen uit Moneybird" submitClassName={knopLink} meldGelukt={false} className="">
                          <input type="hidden" name="organizationId" value={v.id} />
                        </ActionForm>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {gekoppeld.length > 0 && (
        <details className="mt-10">
          <summary className="cursor-pointer text-lg">Gekoppeld ({gekoppeld.length})</summary>
          <div className="mt-3 overflow-x-auto rounded-xl bg-white shadow-sm">
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-gray-600">
                <tr className="border-b border-gray-200">
                  <th className="px-4 py-2 font-normal">In Moneybird</th>
                  <th className="px-4 py-2 font-normal">In het CRM</th>
                  <th className="px-4 py-2 font-normal">Hoe</th>
                  <th className="px-4 py-2 text-right font-normal">Omzet</th>
                  <th className="px-4 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {gekoppeld.map((r) => (
                  <tr key={r.moneybirdContactId}>
                    <td className="px-4 py-2.5">
                      {r.factuurnaam}
                      {r.klantnummer && <span className="text-gray-600"> · klant {r.klantnummer}</span>}
                    </td>
                    <td className="px-4 py-2.5">
                      {r.bedrijf ? <a href={`/beheer/klanten/${r.bedrijf.slug}`} className="text-jr-blue hover:underline">{r.bedrijf.naam}</a> : '—'}
                    </td>
                    <td className="px-4 py-2.5 text-gray-600">
                      {r.wijze === 'automatisch' ? `Automatisch${r.voorstelReden ? `: ${r.voorstelReden.toLowerCase()}` : ''}` : 'Met de hand'}
                    </td>
                    <td className="tabular px-4 py-2.5 text-right">{r.omzetJaar ? `${formatEuro(r.omzetCents)} in ${r.omzetJaar}` : '—'}</td>
                    <td className="px-4 py-2.5 text-right">
                      {beheerder && (
                        <ActionForm action={ontkoppelActie} submitLabel="Ontkoppelen" submitClassName={knopLink} meldGelukt={false} className="">
                          <input type="hidden" name="contactId" value={r.moneybirdContactId} />
                        </ActionForm>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}

      {genegeerd.length > 0 && (
        <details className="mt-6">
          <summary className="cursor-pointer text-lg">Genegeerd ({genegeerd.length})</summary>
          <ul className="mt-3 divide-y divide-gray-100 rounded-xl bg-white shadow-sm">
            {genegeerd.map((r) => (
              <li key={r.moneybirdContactId} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-sm">
                <span>
                  {r.factuurnaam}
                  <span className="text-gray-600"> · {r.genegeerdReden}</span>
                </span>
                {beheerder && (
                  <ActionForm action={nietMeerNegerenActie} submitLabel="Toch koppelen" submitClassName={knopLink} meldGelukt={false} bevestig={false} className="">
                    <input type="hidden" name="contactId" value={r.moneybirdContactId} />
                  </ActionForm>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
    </AppShell>
  )
}

function Webhook({ webhook, beheerder }: { webhook: { ok: true; w: MoneybirdWebhook | null } | { ok: false }; beheerder: boolean }) {
  if (!webhook.ok) {
    return <p className="mb-6 rounded-xl bg-white p-4 text-sm text-gray-600 shadow-sm">Kon bij Moneybird niet nagaan of nieuwe contacten vanzelf binnenkomen.</p>
  }
  const w = webhook.w
  if (w) {
    const fout = w.last_http_status && w.last_http_status >= 300
    return (
      <p className="mb-6 rounded-xl bg-white p-4 text-sm shadow-sm">
        <span className={fout ? 'text-[#C02A22]' : 'text-[#1D7D3F]'}>●</span>{' '}
        {fout
          ? `Moneybird meldt nieuwe contacten aan ${zonderSleutel(w.url)}, maar kreeg de laatste keer status ${w.last_http_status}.`
          : 'Nieuwe en gewijzigde contacten in Moneybird komen vanzelf binnen. Zeker herkend: gekoppeld en bijgewerkt. Anders: hieronder.'}
      </p>
    )
  }
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border-l-4 border-jr-orange bg-white p-4 text-sm shadow-sm">
      <p>Nieuwe contacten in Moneybird komen nu alleen 's nachts binnen. Zet de koppeling aan, dan meldt Moneybird ze meteen.</p>
      {beheerder && (
        <ActionForm action={zetWebhookAanActie} submitLabel="Meteen laten melden" submitClassName={knopKlein} resetOnSuccess={false} geluktTekst="Aangezet." className="">
          <span />
        </ActionForm>
      )}
    </div>
  )
}

function Tegel({ label, waarde, sub, nadruk = false }: { label: string; waarde: number; sub?: string; nadruk?: boolean }) {
  return (
    <div className={`rounded-xl bg-white p-4 shadow-sm ${nadruk ? 'border-jr-orange border-l-4' : ''}`}>
      <dt className="text-xs text-gray-600">{label}</dt>
      <dd className="tabular mt-1 text-2xl">{waarde}</dd>
      {sub && <dd className="mt-0.5 text-xs text-gray-600">{sub}</dd>}
    </div>
  )
}

function OpenRij({ r, beheerder }: { r: KoppelRij; beheerder: boolean }) {
  const gegevens = [
    r.klantnummer && `klant ${r.klantnummer}`,
    r.kvk && `KvK ${r.kvk}`,
    r.plaats,
    r.email,
  ].filter(Boolean)
  const id = <input type="hidden" name="contactId" value={r.moneybirdContactId} />

  const keuzes = beheerder && (
    <div className="grid gap-3 lg:grid-cols-3">
      <ActionForm action={koppelAanActie} submitLabel="Koppelen" submitClassName={knopKlein} meldGelukt={false} bevestig={false} className="flex items-end gap-2">
        {id}
        <label className="min-w-0 flex-1 text-xs text-gray-600">
          Koppel aan een bedrijf
          <input name="bedrijf" list="crm-bedrijven" placeholder="Typ de naam" className={`${veld} mt-1`} autoComplete="off" required />
        </label>
      </ActionForm>
      <ActionForm action={maakBedrijfActie} submitLabel="Aanmaken" submitClassName={knopKlein} meldGelukt={false} bevestig={false} className="flex items-end gap-2">
        {id}
        <label className="min-w-0 flex-1 text-xs text-gray-600">
          Nieuw bedrijf, met de naam die we gebruiken
          <input name="naam" defaultValue={r.factuurnaam} className={`${veld} mt-1`} required minLength={2} />
        </label>
      </ActionForm>
      <ActionForm action={negeerActie} submitLabel="Negeren" submitClassName="border border-gray-300 bg-white text-jr-text hover:border-gray-400 !min-h-0 !px-3.5 !py-1.5 !text-[13px]" meldGelukt={false} bevestig={false} className="flex items-end gap-2">
        {id}
        <label className="min-w-0 flex-1 text-xs text-gray-600">
          Hoort niet in het CRM, omdat
          <input name="reden" placeholder="particulier, eenmalige klus" className={`${veld} mt-1`} required minLength={2} />
        </label>
      </ActionForm>
    </div>
  )

  return (
    <li className="rounded-xl bg-white p-4 shadow-sm sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-1">
        <div className="min-w-0">
          <p className="text-[15px]">{r.factuurnaam}</p>
          {gegevens.length > 0 && <p className="mt-0.5 break-words text-[13px] text-gray-600">{gegevens.join(' · ')}</p>}
        </div>
        <div className="tabular shrink-0 text-right">
          <p className="text-[15px] font-semibold">{formatEuro(r.omzetCents)}</p>
          <p className="text-xs text-gray-600">
            {r.omzetJaar ? `eigen werk ${r.omzetJaar}` : 'nieuw in Moneybird, nog geen factuur'}
            {r.laatsteFactuurOp ? ` · laatste factuur ${formatDate(new Date(r.laatsteFactuurOp))}` : ''}
          </p>
        </div>
      </div>

      {r.voorstel ? (
        <div className="mt-3 rounded-lg bg-jr-lightblue/50 p-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm">
              Voorstel:{' '}
              <a href={`/beheer/klanten/${r.voorstel.slug}`} className="text-jr-blue hover:underline">{r.voorstel.naam}</a>
              <span className="text-gray-600"> · {r.voorstelReden}</span>
            </p>
            {beheerder && (
              <div className="flex items-center gap-3">
                <ActionForm action={koppelAanActie} submitLabel="Klopt, koppelen" submitClassName={knopKlein} meldGelukt={false} bevestig={false} className="">
                  {id}
                  <input type="hidden" name="organizationId" value={r.voorstel.id} />
                </ActionForm>
                <ActionForm action={wijsVoorstelAfActie} submitLabel="Klopt niet" submitClassName={knopLink} meldGelukt={false} bevestig={false} className="">
                  {id}
                </ActionForm>
              </div>
            )}
          </div>
          {keuzes && (
            <details className="mt-2">
              <summary className="cursor-pointer text-[13px] text-gray-600">Iets anders kiezen</summary>
              <div className="mt-3">{keuzes}</div>
            </details>
          )}
        </div>
      ) : (
        keuzes && <div className="mt-4">{keuzes}</div>
      )}
    </li>
  )
}
