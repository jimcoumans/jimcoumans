import { ActionForm, Field, Select } from '@/components/ActionForm'
import { Paneel } from '@/components/Paneel'
import { NiveauBalk } from '@/components/NiveauBalk'
import { Schakelaar } from '@/components/Schakelaar'
import { klantPrijzen } from '@/lib/klantniveau-db'
import { listBedrijfsnamen } from '@/lib/pijplijn'
import { niveauInfo, opVolgorde } from '@/lib/klantniveau'
import { formatEuro } from '@/lib/money'
import { formatDate } from '@/lib/dates'
import {
  bewaarAfspraakActie,
  verwijderAfspraakActie,
  zetGroepActie,
  zetIncassoActie,
  zetNiveauActie,
  zetOmzetCorrectieActie,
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
  const [p, bedrijven] = await Promise.all([klantPrijzen(organizationId), beheerder ? listBedrijfsnamen() : Promise.resolve([])])
  const anderen = p.groep?.leden.filter((l) => l.id !== organizationId) ?? []
  const isHoofd = p.groep?.hoofdId === organizationId
  // Voor 1 januari 2027 tonen we de voorlopige indeling voor 2027: daar gaat het om.
  const toon = p.gestart
    ? { jaar: p.jaar, niveau: p.niveau, handmatig: !!p.berekening?.handmatig, reden: p.berekening?.reden ?? null }
    : p.verwacht
  const info = niveauInfo(toon.niveau, p.niveaus)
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
                {toon.jaar}: <strong className="font-medium">{info.naam}</strong>
                {!p.gestart && !toon.handmatig && <span className="text-gray-500"> · voorlopig</span>}
                {toon.handmatig && <span className="text-gray-500"> · met de hand gezet</span>}
              </p>
              <p className="mt-0.5 text-[13px] text-gray-600">
                {!p.gestart
                  ? toon.handmatig
                    ? toon.reden
                    : `Op de omzet van ${p.jaar} tot nu${p.groep ? ', samen met de groep' : ''}. Gaat in op 1 januari ${toon.jaar}; klanten zien het vanaf dan.`
                  : !p.berekening
                  ? `Nog niet berekend voor ${p.jaar}. Tot dan geldt Black Label.`
                  : p.berekening.handmatig
                    ? p.berekening.reden
                    : vanVorigJaar
                      ? `Het niveau van ${p.berekening.jaar}; dat van ${p.jaar} wordt vannacht berekend.`
                      : `Op ${formatEuro(p.berekening.basisOmzetCents)} omzet in ${p.berekening.jaar - 1}${p.groep ? ', samen met de groep' : ''}, zonder advertentiebudget.`}
              </p>
            </div>
            <div className="flex items-start gap-4">
              <div className="text-right">
                <p className={`tabular text-[15px] ${p.afspraak && (p.korting.bron === 'afspraak' || !p.gestart) ? 'text-gray-400 line-through' : ''}`}>
                  {procent(info.kortingHonderdsten)}
                </p>
                <p className="text-xs text-gray-500">{p.incasso ? 'plus 1% incasso' : 'op eigen werk'}</p>
              </div>
              {beheerder && (
                <Paneel
                  knop="Aanpassen"
                  stijl="link"
                  titel={`Niveau ${toon.jaar}`}
                  uitleg="Met de hand gezet blijft staan, ook als de niveaus opnieuw worden berekend. Kies 'Zoals berekend' om terug te gaan."
                >
                  <ActionForm action={zetNiveauActie} submitLabel="Opslaan" resetOnSuccess={false} className="grid gap-4">
                    <input type="hidden" name="organizationId" value={ids.organizationId} />
                    <input type="hidden" name="slug" value={ids.slug} />
                    <input type="hidden" name="jaar" value={toon.jaar} />
                    <Select
                      label="Niveau"
                      name="niveau"
                      defaultValue={toon.handmatig ? toon.niveau : 'berekend'}
                      options={[
                        { value: 'berekend', label: 'Zoals berekend' },
                        ...opVolgorde(p.niveaus).map((n) => ({ value: n.niveau, label: n.naam })),
                      ]}
                    />
                    <Field label="Waarom" name="reden" defaultValue={toon.reden ?? ''} placeholder="Nieuw raamcontract voor 2027" hint="Verplicht als je een niveau kiest." />
                  </ActionForm>
                </Paneel>
              )}
            </div>
          </div>
          {p.omzetDitJaar && (
            <div className="mt-4">
              <NiveauBalk omzetCents={p.omzetDitJaar.omzetCents} niveaus={p.niveaus} jaar={p.jaar} huidig={p.niveau} klein />
              <p className="mt-1 text-xs text-gray-500">
                Bijgewerkt {formatDate(p.omzetDitJaar.bijgewerktOp)}, uit Moneybird
                {p.correcties.some((c) => c.jaar === p.jaar) ? ', min de correctie hieronder' : ''}.
              </p>
            </div>
          )}
          {(p.correcties.length > 0 || beheerder) && (
            <div className="mt-4 rounded-lg bg-gray-50 px-4 py-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-medium">Correctie voor advertentiebudget</p>
                  {p.correcties.length === 0 ? (
                    <p className="mt-0.5 text-[13px] text-gray-600">
                      Geen. Advertentiebudget op het grootboek Adspend telt al niet mee. Staat voorgefinancierde adspend op een ander grootboek, trek die hier af.
                    </p>
                  ) : (
                    <ul className="mt-1 space-y-1 text-[13px]">
                      {p.correcties.map((c) => (
                        <li key={c.jaar}>
                          <span className="tabular">{c.jaar}: −{formatEuro(c.bedragCents)}</span>
                          <span className="text-gray-600"> · {c.reden} · {c.door ? `${c.door}, ` : ''}{formatDate(c.bijgewerktOp)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                {beheerder && (
                  <Paneel
                    knop={p.correcties.length ? 'Wijzigen' : 'Correctie toevoegen'}
                    stijl="link"
                    titel="Omzet corrigeren"
                    uitleg="Het bedrag aan voorgefinancierd advertentiebudget dat in Moneybird als omzet staat. Het gaat van de omzet voor het klantniveau af; de facturen in Moneybird blijven zoals ze zijn. Vul 0 in om een correctie weg te halen."
                  >
                    <ActionForm action={zetOmzetCorrectieActie} submitLabel="Opslaan" resetOnSuccess={false} className="grid gap-4">
                      <input type="hidden" name="organizationId" value={ids.organizationId} />
                      <input type="hidden" name="slug" value={ids.slug} />
                      <Select
                        label="Jaar"
                        name="jaar"
                        defaultValue={String(p.jaar)}
                        options={[p.jaar, p.jaar - 1].map((j) => ({ value: String(j), label: String(j) }))}
                      />
                      <Field label="Adspend in de omzet (excl. btw)" name="bedrag" required placeholder="4.250,00" defaultValue={(() => { const c = p.correcties.find((x) => x.jaar === p.jaar); return c ? (c.bedragCents / 100).toLocaleString('nl-NL', { minimumFractionDigits: 2 }) : '' })()} />
                      <Field label="Waarom" name="reden" required placeholder="Adspend Meta voorgefinancierd, geboekt op Marketing" defaultValue={p.correcties.find((x) => x.jaar === p.jaar)?.reden ?? ''} />
                    </ActionForm>
                  </Paneel>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-start justify-between gap-3 px-6 py-4">
          <div className="min-w-0 flex-1">
            <p className="text-[15px]">{p.groep ? 'Telt samen met' : 'Geen groep'}</p>
            <p className="mt-0.5 text-[13px] text-gray-600">
              {p.groep ? (
                <>
                  {anderen.map((l, i) => (
                    <span key={l.id}>
                      {i > 0 && ', '}
                      <a href={`/beheer/klanten/${l.slug}`} className="text-jr-link hover:underline">{l.naam}</a>
                    </span>
                  ))}
                  . De omzet telt op; alle bedrijven in de groep krijgen hetzelfde niveau.
                </>
              ) : (
                'Bedrijven van dezelfde eigenaar kunnen samen tellen voor het klantniveau.'
              )}
            </p>
          </div>
          {beheerder && !isHoofd && (
            <Paneel
              knop={p.groep ? 'Aanpassen' : '+ Groep'}
              stijl="link"
              titel="Groep voor het klantniveau"
              uitleg="Kies het hoofdbedrijf. De omzet van alle bedrijven in de groep telt samen, vanaf de volgende berekening."
            >
              <ActionForm action={zetGroepActie} submitLabel="Opslaan" resetOnSuccess={false} className="grid gap-4">
                <input type="hidden" name="organizationId" value={ids.organizationId} />
                <input type="hidden" name="slug" value={ids.slug} />
                <Select
                  label="Telt samen met"
                  name="hoofd"
                  defaultValue={p.groep?.hoofdId ?? ''}
                  options={[
                    { value: '', label: 'Geen groep' },
                    ...bedrijven
                      .filter((b) => b.id !== organizationId && (b.status === 'client' || b.id === p.groep?.hoofdId))
                      .map((b) => ({ value: b.id, label: b.naam })),
                  ]}
                />
              </ActionForm>
            </Paneel>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 px-6 py-4">
          <div>
            <p className="text-[15px]">Automatische incasso</p>
            <p className="mt-0.5 text-[13px] text-gray-600">1% extra korting op alles, ook op een prijsafspraak. Zet uit na een storno.</p>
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
                  : `Vast uurtarief ${formatEuro(p.afspraak.uurtariefCents)} voor losse opdrachten op uren; abonnementen en pakketten tegen lijstprijs`}
                {p.afspraak.geldigTot ? `, tot en met ${p.afspraak.geldigTot}` : ''}. {p.afspraak.reden}
              </p>
            ) : (
              <p className="mt-0.5 text-[13px] text-gray-600">
                Een vaste korting of een vast uurtarief gaat boven het klantniveau. De incassokorting komt er altijd bij.
              </p>
            )}
          </div>
          {beheerder && (
            <div className="flex shrink-0 gap-3">
              <Paneel
                knop={p.afspraak ? 'Aanpassen' : '+ Prijsafspraak'}
                stijl="link"
                titel="Prijsafspraak"
                uitleg="Gaat boven het klantniveau; de incassokorting komt er altijd bij. Een vaste korting geldt op eigen werk; een vast uurtarief alleen op losse opdrachten waar we uren voor bijhouden."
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
