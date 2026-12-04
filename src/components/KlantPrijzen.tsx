import { ActionForm, Field, Select } from '@/components/ActionForm'
import { Paneel } from '@/components/Paneel'
import { klantPrijzen } from '@/lib/klantniveau-db'
import { niveauInfo, volgendNiveau } from '@/lib/klantniveau'
import { formatEuro } from '@/lib/money'
import {
  bewaarAfspraakActie,
  verwijderAfspraakActie,
  zetIncassoActie,
} from '@/app/beheer/klantniveau-actions'

const procent = (h: number) => `${(h / 100).toLocaleString('nl-NL', { maximumFractionDigits: 2 })}%`

/**
 * Klantniveau, incasso en prijsafspraak van één klant, op de budgettab.
 * Laat zien welke korting er nu geldt en waarom.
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
  const info = niveauInfo(p.niveau)
  const volgend = p.berekening ? volgendNiveau(p.berekening.basisOmzetCents, p.berekening.totaalOmzetCents) : null
  const ids = { organizationId, slug }

  return (
    <section>
      <h2 className="mb-3 text-[17px]">Prijzen en korting</h2>
      <div className="divide-y divide-gray-150 rounded-xl bg-white shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3 px-6 py-4">
          <div>
            <p className="text-[15px]">
              Klantniveau {p.jaar}: <strong className="font-medium">{info.naam}</strong>
            </p>
            <p className="mt-0.5 text-[13px] text-gray-600">
              {p.berekening
                ? `Op ${formatEuro(p.berekening.basisOmzetCents)} omzet in ${p.jaar - 1}, zonder advertentiebudget.`
                : `Nog niet berekend voor ${p.jaar}. Tot dan geldt Black Label.`}
              {volgend && ` Nog ${formatEuro(volgend.nogCents)} tot ${niveauInfo(volgend.niveau).naam}.`}
            </p>
          </div>
          <div className="text-right">
            <p className={`tabular text-[15px] ${p.korting.bron === 'afspraak' ? 'line-through text-gray-400' : ''}`}>
              {procent(info.kortingHonderdsten + (p.incasso ? 100 : 0))}
            </p>
            <p className="text-xs text-gray-500">op eigen werk</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4">
          <div>
            <p className="text-[15px]">Automatische incasso {p.incasso ? 'aan' : 'uit'}</p>
            <p className="mt-0.5 text-[13px] text-gray-600">
              Levert 1% extra korting op. Zet uit na een storno.
            </p>
          </div>
          <ActionForm
            action={zetIncassoActie}
            submitLabel={p.incasso ? 'Zet uit' : 'Zet aan'}
            resetOnSuccess={false}
            className=""
          >
            <input type="hidden" name="organizationId" value={ids.organizationId} />
            <input type="hidden" name="slug" value={ids.slug} />
            <input type="hidden" name="aan" value={p.incasso ? '0' : '1'} />
          </ActionForm>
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
            <div className="flex shrink-0 gap-2">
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
