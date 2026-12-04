import { redirect } from 'next/navigation'
import { getSessionUser } from '@/lib/auth'
import { AppShell } from '@/components/AppShell'
import { Paneel } from '@/components/Paneel'
import { ActionForm, Field } from '@/components/ActionForm'
import { WalletKaart } from '@/components/WalletKaart'
import { leesNiveaus, niveauTelling, opgehaaldeJaren, voorlopigeIndeling } from '@/lib/klantniveau-db'
import { niveauInfo, pasKleur, programmaGestart, STARTJAAR, volgendNiveau, VOLGORDE } from '@/lib/klantniveau'
import { datumInNederland } from '@/lib/moneybird/planning'
import { formatCents, formatEuro } from '@/lib/money'
import { voordeelInJaar } from '@/lib/partnervoordeel-db'
import { formatDate } from '@/lib/dates'
import { berekenNiveausActie, bewaarNiveauActie, haalOmzetOpActie } from '../klantniveau-actions'

/** Het eerste jaar met facturen in Moneybird. */
const EERSTE_JAAR = 2018

const procent = (h: number) => `${(h / 100).toLocaleString('nl-NL', { maximumFractionDigits: 2 })}%`

/**
 * De klantniveaus: wat elk niveau kost en oplevert, hoe de pas eruitziet,
 * en de stand van de berekening. Klanten zien dit op hun pagina Mijn niveau.
 */
export default async function KlantniveausPage() {
  const user = await getSessionUser()
  if (!user) redirect('/login')
  if (user.role !== 'staff' && user.role !== 'admin') redirect('/')
  const beheerder = user.role === 'admin'

  const jaar = Number(datumInNederland(new Date()).slice(0, 4))
  const [niveaus, jaren, ditJaar, volgendJaar, voorlopig] = await Promise.all([
    leesNiveaus(),
    opgehaaldeJaren(),
    niveauTelling(jaar),
    niveauTelling(jaar + 1),
    voorlopigeIndeling(jaar + 1),
  ])
  // Het gegeven voordeel: vanaf het startjaar, en daarvoor alvast het jaar waarin het begint.
  const voordeelJaar = Math.max(jaar, STARTJAAR)
  const voordeel = await voordeelInJaar(voordeelJaar)
  const gestart = programmaGestart()
  // Alleen klanten met omzet, of een niveau dat niet vanzelf Black Label is.
  const ingedeeld = (voorlopig ?? []).filter((r) => r.basisOmzetCents > 0 || r.niveau !== 'black_label')
  const ontbrekend = Array.from({ length: jaar - EERSTE_JAAR }, (_, i) => EERSTE_JAAR + i).filter((j) => !jaren.has(j))

  return (
    <AppShell user={user} actief="klantniveaus">
      <h1 className="mb-1 text-[28px] sm:text-[32px]">Klantniveaus</h1>
      <p className="mb-8 max-w-2xl text-sm text-gray-600">
        Hoe meer een klant in een jaar bij ons besteedt, hoe hoger het niveau in het jaar erna. Klanten zien
        hun niveau, hun pas en de voortgang op hun pagina Mijn niveau. Advertentiebudget telt niet mee. De korting geldt
        alleen op eigen werk; met automatische incasso komt er 1% bij.
      </p>

      <section className="mb-10">
        <h2 className="mb-1 px-1 text-[17px]">Indeling {jaar + 1}, voorlopig</h2>
        <p className="mb-3 px-1 text-[13px] text-gray-600">
          Op de omzet van {jaar} tot nu, zonder advertentiebudget, per groep opgeteld. Wordt elke nacht bijgewerkt; in de nacht
          van 31 december op 1 januari wordt het definitief.
          {!gestart && ` Klanten zien hun niveau vanaf 1 januari ${STARTJAAR}.`}
        </p>
        {voorlopig === null ? (
          <p className="rounded-xl bg-white px-6 py-4 text-sm text-gray-600 shadow-sm">
            De omzet van {jaar} is nog niet opgehaald. Dat gebeurt vannacht vanzelf, of haal hem hieronder op bij Berekening.
          </p>
        ) : (
          <div className="space-y-4">
            <ul className="flex flex-wrap gap-2 px-1 text-[13px]">
              {VOLGORDE.map((n) => (
                <li key={n} className="rounded-full bg-white px-3 py-1 shadow-sm">
                  {niveauInfo(n, niveaus).naam} <span className="tabular text-gray-500">{(voorlopig ?? []).filter((r) => r.niveau === n).length}</span>
                </li>
              ))}
            </ul>
            {[...VOLGORDE].reverse().filter((n) => ingedeeld.some((r) => r.niveau === n)).map((n) => (
              <div key={n} className="overflow-hidden rounded-xl bg-white shadow-sm">
                <h3 className="border-b border-gray-150 px-6 py-3 text-[15px]">
                  {niveauInfo(n, niveaus).naam}{' '}
                  <span className="text-gray-500">
                    · {procent(niveauInfo(n, niveaus).kortingHonderdsten)} · {ingedeeld.filter((r) => r.niveau === n).length}
                  </span>
                </h3>
                <table className="w-full text-[13px]">
                  <thead className="sr-only">
                    <tr><th>Klant</th><th>Omzet {jaar}</th><th>Volgend niveau</th></tr>
                  </thead>
                  <tbody className="divide-y divide-gray-150">
                    {ingedeeld.filter((r) => r.niveau === n).map((r) => {
                      const volgend = r.handmatig || r.niveau === 'blue' ? null : volgendNiveau(r.basisOmzetCents, r.totaalOmzetCents, niveaus)
                      return (
                        <tr key={r.organizationId}>
                          <td className="px-6 py-2.5">
                            <a href={`/beheer/klanten/${r.slug}?tab=budget`} className="text-jr-link hover:underline">{r.naam}</a>
                            {r.groep && <span className="text-gray-500"> · groep {r.groep}</span>}
                            {r.handmatig && <span className="text-gray-500"> · met de hand</span>}
                          </td>
                          <td className="tabular px-3 py-2.5 text-right">{formatEuro(r.basisOmzetCents)}</td>
                          <td className="hidden px-6 py-2.5 text-right text-gray-500 sm:table-cell">
                            {volgend && volgend.niveau !== 'blue' ? `nog ${formatEuro(volgend.nogCents)} tot ${niveauInfo(volgend.niveau, niveaus).naam}` : ''}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="mb-10">
        <h2 className="mb-1 px-1 text-[17px]">Gegeven voordeel {voordeelJaar}</h2>
        <p className="mb-3 px-1 text-[13px] text-gray-600">
          Per afgeronde ClickUp-taak van retainerklanten, zoals het van hun budget afging. Bijgewerkt bij het openen van een
          klant en elke nacht. Losse facturen staan in Moneybird op de grootboekrekeningen Partnervoordeel en Incassovoordeel.
        </p>
        {voordeel.totaal.taken === 0 || voordeel.totaal.partnerCents + voordeel.totaal.incassoCents === 0 ? (
          <p className="rounded-xl bg-white px-6 py-4 text-sm text-gray-600 shadow-sm">
            Nog geen voordeel gegeven{voordeelJaar > jaar ? `: de kortingen gaan in op 1 januari ${voordeelJaar}` : ''}.
          </p>
        ) : (
          <div className="space-y-4">
            <dl className="grid gap-4 rounded-xl bg-white p-5 shadow-sm sm:grid-cols-4">
              {[
                ['Bruto', voordeel.totaal.brutoCents],
                ['Partnervoordeel', voordeel.totaal.partnerCents],
                ['Incassovoordeel', voordeel.totaal.incassoCents],
                ['Netto van budgetten af', voordeel.totaal.nettoCents],
              ].map(([label, cents]) => (
                <div key={label as string}>
                  <dt className="text-[13px] text-gray-600">{label}</dt>
                  <dd className="tabular text-lg font-semibold">{formatCents(cents as number)}</dd>
                </div>
              ))}
            </dl>
            <div className="grid gap-4 lg:grid-cols-2">
              <table className="w-full overflow-hidden rounded-xl bg-white text-[13px] shadow-sm">
                <caption className="px-6 pt-4 pb-2 text-left text-[15px]">Per maand</caption>
                <thead className="text-gray-500"><tr><th className="px-6 py-2 text-left font-normal">Maand</th><th className="px-3 py-2 text-right font-normal">Partner</th><th className="px-6 py-2 text-right font-normal">Incasso</th></tr></thead>
                <tbody className="divide-y divide-gray-150">
                  {voordeel.perMaand.map((m) => (
                    <tr key={m.maand}>
                      <td className="px-6 py-2">{new Date(`${m.maand}-15T12:00:00Z`).toLocaleDateString('nl-NL', { month: 'long' })}</td>
                      <td className="tabular px-3 py-2 text-right">{formatCents(m.partnerCents)}</td>
                      <td className="tabular px-6 py-2 text-right">{formatCents(m.incassoCents)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <table className="w-full overflow-hidden rounded-xl bg-white text-[13px] shadow-sm">
                <caption className="px-6 pt-4 pb-2 text-left text-[15px]">Per klant</caption>
                <thead className="text-gray-500"><tr><th className="px-6 py-2 text-left font-normal">Klant</th><th className="px-3 py-2 text-right font-normal">Partner</th><th className="px-6 py-2 text-right font-normal">Incasso</th></tr></thead>
                <tbody className="divide-y divide-gray-150">
                  {voordeel.perKlant.filter((k) => k.partnerCents + k.incassoCents !== 0).map((k) => (
                    <tr key={k.organizationId}>
                      <td className="px-6 py-2"><a href={`/beheer/klanten/${k.slug}?tab=budget`} className="text-jr-link hover:underline">{k.naam}</a></td>
                      <td className="tabular px-3 py-2 text-right">{formatCents(k.partnerCents)}</td>
                      <td className="tabular px-6 py-2 text-right">{formatCents(k.incassoCents)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      <section className="mb-10">
        <h2 className="mb-3 px-1 text-[17px]">De niveaus</h2>
        <ul className="grid gap-4 lg:grid-cols-2">
          {niveaus.map((n) => (
            <li key={n.niveau} className="flex flex-col gap-4 rounded-xl bg-white p-5 shadow-sm sm:flex-row">
              <div className="w-full max-w-[200px] shrink-0">
                <WalletKaart
                  organisatie="Voorbeeld"
                  walletNaam={`Pas ${n.naam}`}
                  saldo={n.naam}
                  label="Klantniveau"
                  kleur={pasKleur(n.niveau)}
                  compact
                />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-2">
                  <p className="text-[17px]">{n.naam}</p>
                  {beheerder && (
                    <Paneel knop="Aanpassen" stijl="link" titel={n.naam} uitleg="Klanten zien dit meteen op hun pagina Mijn niveau. Een andere drempel telt pas bij de volgende berekening.">
                      <ActionForm action={bewaarNiveauActie} submitLabel="Opslaan" resetOnSuccess={false} className="grid gap-4 sm:grid-cols-2">
                        <input type="hidden" name="niveau" value={n.niveau} />
                        <Field label="Naam" name="naam" required defaultValue={n.naam} />
                        <Field
                          label={n.niveau === 'blue' ? 'Vanaf, alle jaren samen' : 'Vanaf, per jaar'}
                          name="vanaf"
                          required
                          defaultValue={(n.vanafCents / 100).toLocaleString('nl-NL')}
                        />
                        <Field label="Korting op eigen werk (%)" name="korting" required defaultValue={(n.kortingHonderdsten / 100).toString().replace('.', ',')} />
                        <div className="sm:col-span-2">
                          <label htmlFor={`voordelen-${n.niveau}`} className="mb-1.5 block text-[13px] font-medium text-jr-text">
                            Voordelen <span className="text-gray-400">(één per regel)</span>
                          </label>
                          <textarea
                            id={`voordelen-${n.niveau}`}
                            name="voordelen"
                            rows={5}
                            defaultValue={(n.voordelen ?? []).join('\n')}
                            className="w-full rounded-lg border border-gray-300 px-3.5 py-2.5 text-[15px] outline-none hover:border-gray-400"
                          />
                        </div>
                      </ActionForm>
                    </Paneel>
                  )}
                </div>
                <p className="mt-0.5 text-[13px] text-gray-600">
                  {n.niveau === 'black_label'
                    ? 'Instap'
                    : n.niveau === 'blue'
                      ? `Vanaf ${formatEuro(n.vanafCents)} over alle jaren samen; blijft voor altijd`
                      : `Vanaf ${formatEuro(n.vanafCents)} per jaar`}
                  {' · '}
                  {procent(n.kortingHonderdsten)} korting
                </p>
                {(n.voordelen ?? []).length > 0 ? (
                  <ul className="mt-2 space-y-1 text-[13px] text-jr-text">
                    {n.voordelen!.map((v) => (
                      <li key={v}>· {v}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 text-[13px] text-gray-500">Nog geen voordelen ingevuld.</p>
                )}
              </div>
            </li>
          ))}
          <li className="flex flex-col gap-4 rounded-xl bg-white p-5 shadow-sm sm:flex-row">
            <div className="w-full max-w-[200px] shrink-0">
              <WalletKaart organisatie="Voorbeeld" walletNaam="Pas White" saldo="White" label="Partner" kleur="wit" compact />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[17px]">White</p>
              <p className="mt-0.5 text-[13px] text-gray-600">
                Voor partners die ons werk onder hun eigen naam verkopen. Geen klantniveau; de afspraken staan per partner.
              </p>
            </div>
          </li>
        </ul>
      </section>

      <section>
        <h2 className="mb-3 px-1 text-[17px]">Berekening</h2>
        <div className="divide-y divide-gray-150 rounded-xl bg-white shadow-sm">
          {[
            { j: jaar, t: ditJaar },
            { j: jaar + 1, t: volgendJaar },
          ].map(({ j, t }) => (
            <div key={j} className="flex flex-wrap items-center justify-between gap-3 px-6 py-4">
              <div>
                <p className="text-[15px]">Niveaus {j}, op de omzet van {j - 1}</p>
                <p className="mt-0.5 text-[13px] text-gray-600">
                  {t.berekendOp || t.handmatig
                    ? `${niveaus.map((n) => `${n.naam} ${t.perNiveau[n.niveau]}`).join(' · ')}${t.handmatig ? ` (${t.handmatig} met de hand)` : ''}`
                    : j < STARTJAAR
                      ? `Het programma begint in ${STARTJAAR}; voor ${j} is er geen niveau.`
                      : j > jaar
                        ? `Gaat automatisch in de nacht van 31 december op 1 januari.`
                        : 'Nog niet berekend.'}
                </p>
              </div>
              {beheerder && j === jaar && j >= STARTJAAR && jaren.has(j - 1) && (
                <ActionForm action={berekenNiveausActie} submitLabel={t.berekendOp ? 'Opnieuw berekenen' : `Niveaus ${j} berekenen`} resetOnSuccess={false} className="">
                  <input type="hidden" name="jaar" value={j} />
                </ActionForm>
              )}
            </div>
          ))}
          <div className="px-6 py-4">
            <p className="text-[15px]">Omzet per jaar uit Moneybird</p>
            <p className="mt-0.5 text-[13px] text-gray-600">
              Elke nacht werkt het portaal de omzet van {jaar} bij, voor de voortgangsbalk. Voor Blue tellen alle jaren
              samen; {ontbrekend.length > 0 ? 'haal de oudere jaren hieronder eenmalig op.' : 'alle jaren zijn opgehaald.'}
            </p>
            <ul className="mt-3 flex flex-wrap gap-2">
              {Array.from({ length: jaar - EERSTE_JAAR + 1 }, (_, i) => EERSTE_JAAR + i).map((j) => (
                <li key={j} className="flex items-center gap-2 rounded-lg bg-gray-100 px-3 py-1.5 text-[13px]">
                  <span>{j}</span>
                  {jaren.has(j) ? (
                    <>
                      <span className="text-gray-500">{formatDate(jaren.get(j)!)}</span>
                      {/* Na nieuwe koppelingen in Moneybird klopt een oud jaar niet meer: dan opnieuw. */}
                      {beheerder && (
                        <ActionForm
                          action={haalOmzetOpActie}
                          submitLabel="opnieuw"
                          resetOnSuccess={false}
                          meldGelukt={false}
                          bevestig={false}
                          submitClassName="!min-h-0 !bg-transparent !px-0 !py-0 !font-normal text-jr-blue underline"
                          className=""
                        >
                          <input type="hidden" name="jaar" value={j} />
                        </ActionForm>
                      )}
                    </>
                  ) : beheerder ? (
                    <ActionForm
                      action={haalOmzetOpActie}
                      submitLabel="Ophalen"
                      resetOnSuccess={false}
                      meldGelukt={false}
                      submitClassName="!min-h-0 !bg-transparent !px-0 !py-0 !font-normal text-jr-blue underline"
                      className=""
                    >
                      <input type="hidden" name="jaar" value={j} />
                    </ActionForm>
                  ) : (
                    <span className="text-gray-500">nog niet</span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>
    </AppShell>
  )
}
