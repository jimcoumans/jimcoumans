import { redirect } from 'next/navigation'
import type { Metadata } from 'next'
import { getSessionUser } from '@/lib/auth'
import { AppShell } from '@/components/AppShell'
import { PaginaKop } from '@/components/PaginaKop'
import { ActionForm } from '@/components/ActionForm'
import { SOORTEN, SamenvoegFout, keuzes, voorvertoning, type Keuze, type Soort, type Verslag } from '@/lib/samenvoegen'
import { voegSamenActie } from '../samenvoeg-actions'

export const metadata: Metadata = { title: 'Samenvoegen' }
export const maxDuration = 26

const SOORT_NAAM: Record<Soort, { titel: string; enkel: string }> = {
  bedrijf: { titel: 'Bedrijven', enkel: 'bedrijf' },
  contact: { titel: 'Contactpersonen', enkel: 'contactpersoon' },
  account: { titel: 'Klantaccounts', enkel: 'account' },
}

/**
 * Dubbele bedrijven, contactpersonen of klantaccounts samenvoegen.
 *
 * Eerst kies je wat blijft en wat erin opgaat; dan zie je precies wat er
 * verhuist, wat wordt aangevuld en wat botst. Pas daarna voeg je samen. Er
 * raakt niets kwijt: het opgaande record blijft bewaard, gearchiveerd.
 */
export default async function SamenvoegenPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await getSessionUser()
  if (!user) redirect('/login')
  if (user.role !== 'staff' && user.role !== 'admin') redirect('/')

  const q = await searchParams
  const soort: Soort = SOORTEN.includes(q.soort as Soort) ? (q.soort as Soort) : 'bedrijf'
  const bedrijf = q.bedrijf ?? ''
  const blijft = q.blijft ?? ''
  const gaatOp = q.gaatOp ?? ''

  const bedrijven = await keuzes('bedrijf', null)
  const lijst = soort === 'bedrijf' ? bedrijven : bedrijf ? await keuzes(soort, bedrijf) : []

  let verslag: Verslag | null = null
  let fout: string | null = null
  if (blijft && gaatOp) {
    try {
      verslag = await voorvertoning(soort, blijft, gaatOp, user)
    } catch (e) {
      if (!(e instanceof SamenvoegFout)) throw e
      fout = e.message
    }
  }

  const naam = SOORT_NAAM[soort]

  return (
    <AppShell user={user} actief="klanten">
      <PaginaKop
        titel="Dubbelen samenvoegen"
        uitleg="Kies wat blijft en wat erin opgaat. Je ziet eerst wat er gebeurt; pas na bevestigen wordt er iets veranderd. Er raakt niets kwijt: wat opgaat, blijft bewaard."
      />

      <nav aria-label="Wat samenvoegen" className="mb-6 inline-flex gap-1 rounded-full bg-gray-150 p-1">
        {SOORTEN.map((s) => (
          <a
            key={s}
            href={`/beheer/samenvoegen?soort=${s}${s !== 'bedrijf' && bedrijf ? `&bedrijf=${bedrijf}` : ''}`}
            aria-current={s === soort ? 'page' : undefined}
            className={`rounded-full px-4 py-2 text-sm font-medium whitespace-nowrap ${s === soort ? 'bg-white text-jr-text shadow-sm' : 'text-gray-600 hover:text-jr-text'}`}
          >
            {SOORT_NAAM[s].titel}
          </a>
        ))}
      </nav>

      <form method="get" className="mb-8 grid max-w-3xl gap-4 rounded-xl bg-white p-6 shadow-sm sm:grid-cols-2">
        <input type="hidden" name="soort" value={soort} />
        {soort !== 'bedrijf' && (
          <div className="sm:col-span-2">
            <Kies label="Bij welk bedrijf" name="bedrijf" waarde={bedrijf} lijst={bedrijven} leeg="Kies een bedrijf" />
            <p className="mt-1 text-xs text-gray-600">
              {soort === 'contact' ? 'Contactpersonen' : 'Klantaccounts'} voeg je alleen samen binnen hetzelfde bedrijf.
              {soort === 'account' && ' Accounts van collega’s nooit.'}
            </p>
          </div>
        )}
        {(soort === 'bedrijf' || bedrijf) && (
          <>
            <Kies label={`Dit ${naam.enkel} blijft`} name="blijft" waarde={blijft} lijst={lijst} leeg="Kies" />
            <Kies label="En dit gaat erin op" name="gaatOp" waarde={gaatOp} lijst={lijst} leeg="Kies" />
          </>
        )}
        <button type="submit" className="justify-self-start rounded-lg bg-jr-btn px-5 py-2 text-sm font-medium text-white hover:bg-jr-btnhover sm:col-span-2">
          {soort !== 'bedrijf' && !bedrijf ? 'Verder' : 'Bekijk wat er gebeurt'}
        </button>
      </form>

      {fout && (
        <p role="alert" className="mb-6 max-w-3xl rounded-lg bg-[#FDECEA] px-4 py-3 text-sm text-[#C02A22]">
          {fout}
        </p>
      )}

      {verslag && <Voorvertoning v={verslag} />}
    </AppShell>
  )
}

function Kies({ label, name, waarde, lijst, leeg }: { label: string; name: string; waarde: string; lijst: Keuze[]; leeg: string }) {
  const id = `kies-${name}`
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-[13px] font-medium text-jr-text">
        {label}
      </label>
      <select id={id} name={name} defaultValue={waarde} className="min-h-11 w-full rounded-lg border border-gray-300 px-3.5 py-2.5 text-[15px] outline-none hover:border-gray-400">
        <option value="">{leeg}</option>
        {lijst.map((k) => (
          <option key={k.id} value={k.id}>
            {k.detail ? `${k.naam} · ${k.detail}` : k.naam}
          </option>
        ))}
      </select>
    </div>
  )
}

function Lijst({ titel, uitleg, children }: { titel: string; uitleg?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl bg-white p-6 shadow-sm">
      <h2 className="text-lg">{titel}</h2>
      {uitleg && <p className="mt-0.5 text-xs text-gray-600">{uitleg}</p>}
      <ul className="mt-3 space-y-1.5 text-sm">{children}</ul>
    </section>
  )
}

function Voorvertoning({ v }: { v: Verslag }) {
  const kan = v.geweigerd.length === 0
  return (
    <div className="max-w-3xl space-y-4">
      <p className="text-[15px]">
        <strong>{v.gaatOp.naam}</strong> gaat op in <strong>{v.blijft.naam}</strong>.
      </p>

      {!kan && (
        <div role="alert" className="rounded-lg bg-[#FDECEA] px-4 py-3 text-sm text-[#C02A22]">
          <p className="font-medium">Dit kan niet samen:</p>
          <ul className="mt-1 list-disc pl-5">
            {v.geweigerd.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </div>
      )}

      {kan && (
        <>
          <Lijst titel="Verhuist" uitleg={`Gaat naar ${v.blijft.naam}.`}>
            {v.verhuist.length === 0 ? <li className="text-gray-600">Niets: er hangt niets aan.</li> : v.verhuist.map((x) => (
              <li key={x.wat} className="flex justify-between gap-4">
                <span>{x.wat}</span>
                <span className="tabular">{x.aantal}</span>
              </li>
            ))}
          </Lijst>

          <Lijst titel="Wordt aangevuld" uitleg={`Velden die bij ${v.blijft.naam} nog leeg zijn.`}>
            {v.aangevuld.length === 0 ? <li className="text-gray-600">Niets.</li> : v.aangevuld.map((x) => (
              <li key={x.veld}>
                <span className="text-gray-600">{x.veld}:</span> {x.waarde}
              </li>
            ))}
          </Lijst>

          {(v.verschillen.length > 0 || v.achtergebleven.length > 0 || v.opmerkingen.length > 0) && (
            <Lijst titel="Botst, en blijft zoals het is" uitleg={`${v.blijft.naam} wint. Wat het andere had, blijft bewaard bij het opgegane record.`}>
              {v.verschillen.map((x) => (
                <li key={`v-${x.veld}`}>
                  <span className="text-gray-600">{x.veld}:</span> {x.blijft}{' '}
                  <span className="text-gray-600">(het andere had: {x.gaatOp})</span>
                </li>
              ))}
              {v.achtergebleven.map((x) => (
                <li key={`a-${x.wat}`}>
                  {x.wat}: {x.aantal} bleef bij het opgegane record, omdat {v.blijft.naam} er al een heeft.
                </li>
              ))}
              {v.opmerkingen.map((x) => (
                <li key={`o-${x}`}>{x}</li>
              ))}
            </Lijst>
          )}

          <ActionForm action={voegSamenActie} submitLabel="Samenvoegen" bevestig meldGelukt={false} className="space-y-3">
            <input type="hidden" name="soort" value={v.soort} />
            <input type="hidden" name="blijft" value={v.blijft.id} />
            <input type="hidden" name="gaatOp" value={v.gaatOp.id} />
            <p className="text-sm text-gray-600">
              Alles gebeurt in één keer, en komt als notitie op de tijdlijn. {v.gaatOp.naam} wordt daarna gearchiveerd, niet verwijderd.
            </p>
          </ActionForm>
        </>
      )}
    </div>
  )
}
