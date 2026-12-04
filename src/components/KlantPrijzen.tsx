import { ActionForm, Field, Select } from '@/components/ActionForm'
import { Paneel } from '@/components/Paneel'
import { NiveauBalk } from '@/components/NiveauBalk'
import { Schakelaar } from '@/components/Schakelaar'
import { klantPrijzen } from '@/lib/klantniveau-db'
import { niveauInfo, opVolgorde } from '@/lib/klantniveau'
import { formatEuro } from '@/lib/money'
import { formatDate } from '@/lib/dates'
import {
  bewaarAfspraakActie,
  verwijderAfspraakActie,
  zetIncassoActie,
  zetNiveauActie,
} from '@/app/beheer/klantniveau-actions'

const procent = (h: number) => `${(h / 100).toLocaleString('nl-NL', { maximumFractionDigits: 2 })}%`

/**
 * Klantniveau, voortgang, incasso en prijsafspraak van één klant, op de
 * budgettab. Laat zien welke korting er nu geldt en waarom.
 */
export async function KlantPrijzen({
  organizationId,
  slug,
  beheerder,
}: {
  organizationId: string
  slug: string
  beheerder: boolean
}) {
  const p = await klantPrijzen(organizationId)
  const info = niveauInfo(p.niveau, p.niveaus)
  const ids = { organizationId, slug }
  const vanVorigJaar = p.berekening && p.berekening.jaar < p.jaar

  return (
    <section>
      <h2 className="mb-3 text-[17px]">Klantniveau en prijzen</h2>
      <div className="divide-y divide-gray-150 rounded-xl bg-white shadow-sm">
        <div className="px-6 py-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-[15px]">
                {p.jaar}: <strong className="font-medium">{info.naam}</strong>
                {p.berekening?.handmatig && <span className="text-gray-500"> · met de hand gezet</span>}
              </p>
              <p className="mt-0.5 text-[13px] text-gray-600">
                {!p.berekening
                  ? `Nog niet berekend voor ${p.jaar}. Tot dan geldt Black Label.`
                  : p.berekening.handmatig
                    ? p.berekening.reden
                    : vanVorigJaar
                      ? `Het niveau van ${p.berekening.jaar}; dat van ${p.jaar} wordt vannacht berekend.`
                      : `Op ${formatEuro(p.berekening.basisOmzetCents)} omzet in ${p.berekening.jaar - 1}, zonder advertentiebudget.`}
              </p>
            </div>
            <div className="flex items-start gap-4">
              <div className="text-right">
                <p className={`tabular text-[15px] ${p.korting.bron === 'afspraak' ? 'text-gray-400 line-through' : ''}`}>
                  {procent(info.kortingHonderdsten + (p.incasso ? 100 : 0))}
                </p>
                <p className="text-xs text-gray-500">op eigen werk</p>
              </div>
              {beheerder && (
                <Paneel
                  knop="Aanpassen"
                  stijl="link"
                  titel={`Niveau ${p.jaar}`}
                  uitleg="Met de hand gezet blijft staan, ook als de niveaus opnieuw worden berekend. Kies 'Zoals berekend' om terug te gaan."
                >
                  <ActionForm action={zetNiveauActie} submitLabel="Opslaan" resetOnSuccess={false} className="grid gap-4">
                    <input type="hidden" name="organizationId" value={ids.organizationId} />
                    <input type="hidden" name="slug" value={ids.slug} />
                    <input type="hidden" name="jaar" value={p.jaar} />
                    <Select
                      label="Niveau"
                      name="niveau"
                      defaultValue={p.berekening?.handmatig ? p.niveau : 'berekend'}
                      options={[
                        { value: 'berekend', label: 'Zoals berekend' },
                        ...opVolgorde(p.niveaus).map((n) => ({ value: n.niveau, label: n.naam })),
                      ]}
                    />
                    <Field label="Waarom" name="reden" defaultValue={p.berekening?.reden ?? ''} placeholder="Nieuw raamcontract voor 2027" hint="Verplicht als je een niveau kiest." />
                  </ActionForm>
                </Paneel>
              )}
            </div>
          </div>
          {p.omzetDitJaar && (
            <div className="mt-4">
              <NiveauBalk omzetCents={p.omzetDitJaar.omzetCents} niveaus={p.niveaus} jaar={p.jaar} huidig={p.niveau} klein />
              <p className="mt-1 text-xs text-gray-500">Bijgewerkt {formatDate(p.omzetDitJaar.bijgewerktOp)}, uit Moneybird.</p>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 px-6 py-4">
          <div>
            <p className="text-[15px]">Automatische incasso</p>
            <p className="mt-0.5 text-[13px] text-gray-600">1% extra korting. Zet uit na een storno.</p>
          </div>
          <Schakelaar aan={p.incasso} label="Automatische incasso" action={zetIncassoActie} velden={ids} />
        </div>

        <div className="flex flex-wrap items-start justify-between gap-3 px-6 py-4">
          <div className="min-w-0 flex-1">
            <p className="text-[15px]">
              {p.afspraak ? 'Prijsafspraak' : 'Geen prijsafspraak'}
              {p.afspraak && p.korting.bron === 'niveau' && (
                <span className="text-gray-500"> · verlopen, het klantniveau geldt weer</span>
              )}
            </p>
            {p.afspraak ? (
              <p className="mt-0.5 text-[13px] text-gray-600">
                {p.afspraak.soort === 'vaste_korting'
                  ? `${procent(p.afspraak.kortingHonderdsten)} op eigen werk`
                  : `Vast uurtarief ${formatEuro(p.afspraak.uurtariefCents)}; ander werk tegen lijstprijs`}
                {p.afspraak.geldigTot ? `, tot en met ${p.afspraak.geldigTot}` : ''}. {p.afspraak.reden}
              </p>
            ) : (
              <p className="mt-0.5 text-[13px] text-gray-600">
                Een vaste korting of een vast uurtarief gaat boven het klantniveau en de incassokorting.
              </p>
            )}
          </div>
          {beheerder && (
            <div className="flex shrink-0 gap-3">
              <Paneel
                knop={p.afspraak ? 'Aanpassen' : '+ Prijsafspraak'}
                stijl="link"
                titel="Prijsafspraak"
                uitleg="Gaat boven het klantniveau en de incassokorting. De korting geldt alleen op eigen werk; een vast uurtarief alleen op werk per uur."
              >
                <ActionForm action={bewaarAfspraakActie} submitLabel="Opslaan" resetOnSuccess={false} className="grid gap-4 sm:grid-cols-2">
                  <input type="hidden" name="organizationId" value={ids.organizationId} />
                  <input type="hidden" name="slug" value={ids.slug} />
                  <Select
                    label="Soort"
                    name="soort"
                    defaultValue={p.afspraak?.soort ?? 'vaste_korting'}
                    options={[
                      { value: 'vaste_korting', label: 'Vaste korting (%)' },
                      { value: 'vast_uurtarief', label: 'Vast uurtarief (€)' },
                    ]}
                  />
                  <Field
                    label="Korting of uurtarief"
                    name="waarde"
                    required
                    placeholder="7,5 of 85,00"
                    defaultValue={
                      !p.afspraak
                        ? ''
                        : p.afspraak.soort === 'vaste_korting'
                          ? (p.afspraak.kortingHonderdsten / 100).toString().replace('.', ',')
                          : (p.afspraak.uurtariefCents / 100).toFixed(2).replace('.', ',')
                    }
                  />
                  <div className="sm:col-span-2">
                    <Field label="Waarom" name="reden" required defaultValue={p.afspraak?.reden ?? ''} placeholder="Raamcontract 2027, afgesproken met …" />
                  </div>
                  <Field
                    label="Geldig tot en met"
                    name="geldigTot"
                    type="date"
                    defaultValue={p.afspraak?.geldigTot ?? ''}
                    hint="Leeg: tot we hem intrekken."
                  />
                </ActionForm>
              </Paneel>
              {p.afspraak && (
                <ActionForm
                  action={verwijderAfspraakActie}
                  submitLabel="Intrekken"
                  resetOnSuccess={false}
                  submitClassName="!min-h-0 !bg-transparent !px-0 !py-0 !font-normal text-jr-text underline"
                  className=""
                >
                  <input type="hidden" name="organizationId" value={ids.organizationId} />
                  <input type="hidden" name="slug" value={ids.slug} />
                </ActionForm>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  )
}
