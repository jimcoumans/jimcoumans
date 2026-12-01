import Link from 'next/link'
import { AppShell } from '@/components/AppShell'
import { PaginaKop, type Cijfer } from '@/components/PaginaKop'
import { ActionForm } from '@/components/ActionForm'
import { WebsiteTabs } from '@/components/marketing/WebsiteKop'
import { MeldingBalk, MeldingLabel } from '@/components/marketing/MeldingBalk'
import { MeldingVelden } from '@/components/marketing/MeldingVelden'
import { marketingGebruiker } from '@/lib/marketing/toegang'
import { lijstMeldingen, lijstSoorten, meldingVoorSite } from '@/lib/marketing/melding'
import { KLEUREN, KLEUR_NAAM, MAX_LABEL, MAX_MET_LABEL, MAX_ZONDER_LABEL, isZichtbaar, naarAmsterdamseTijd, type MeldingSoort } from '@/lib/marketing/melding-regels'
import { meldingAanUitActie, meldingBewarenActie, meldingVerwijderenActie, soortBewarenActie } from '../../../melding-actions'

/**
 * De melding onder het hoofdmenu van jamesrobinson.nl. Hier schrijf je de
 * meldingen en zet je er hooguit één aan; de site haalt hem op via
 * GET /api/publiek/website-melding. Daaronder de soorten: label, kleur en
 * hoeveel tekens een melding mag hebben.
 */
const PAD = '/beheer/marketing/website/melding'
const veld = 'mt-1 block w-full rounded-md border border-gray-300 px-2 py-1.5 text-sm text-gray-900'
const tijd = (d: Date) => d.toLocaleString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Amsterdam' })
const knopLicht = 'bg-white text-jr-text border border-gray-300 hover:bg-gray-50'

function SoortVelden({ soort }: { soort?: MeldingSoort }) {
  return (
    <>
      {soort && <input type="hidden" name="id" value={soort.id} />}
      <label className="text-xs text-gray-600">
        Naam
        <input name="naam" defaultValue={soort?.naam ?? ''} required maxLength={40} className={veld} />
      </label>
      <label className="text-xs text-gray-600">
        Label (optioneel)
        <input name="label" defaultValue={soort?.label ?? ''} maxLength={MAX_LABEL} placeholder="Bijvoorbeeld Nieuw" className={veld} />
      </label>
      <label className="text-xs text-gray-600">
        Kleur van het label
        <select name="kleur" defaultValue={soort?.kleur ?? 'blauw'} className={veld}>
          {KLEUREN.map((k) => (<option key={k} value={k}>{KLEUR_NAAM[k]}</option>))}
        </select>
      </label>
      <label className="text-xs text-gray-600">
        Max. tekens
        <input name="maxTekens" type="number" min={1} max={MAX_ZONDER_LABEL} defaultValue={soort?.maxTekens ?? ''} placeholder={`${MAX_MET_LABEL} met label, ${MAX_ZONDER_LABEL} zonder`} className={veld} />
      </label>
    </>
  )
}

export default async function Melding({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await marketingGebruiker()
  const sp = await searchParams
  const [soorten, meldingen, opSite] = await Promise.all([lijstSoorten(), lijstMeldingen(), meldingVoorSite()])
  const nu = new Date()
  const bewerk = sp.bewerk ? meldingen.find((m) => m.id === sp.bewerk) : undefined
  const soortVan = new Map(soorten.map((s) => [s.id, s]))
  const aan = meldingen.find((m) => m.aan)

  const cijfers: Cijfer[] = [
    { label: 'Op de site', waarde: opSite ? 'Ja' : 'Niets', toon: aan && !opSite ? 'let-op' : 'normaal', hint: aan && !opSite ? 'staat aan, maar valt buiten zijn tijden' : undefined },
    { label: 'Meldingen', waarde: String(meldingen.length) },
    { label: 'Soorten', waarde: String(soorten.length) },
  ]

  return (
    <AppShell user={user} actief="mkt-website">
      <PaginaKop
        titel="Melding"
        uitleg="De melding onder het hoofdmenu van jamesrobinson.nl. Er staat hooguit één melding tegelijk aan: zet je er een aan, dan gaat de andere uit. De site toont hem zodra je opslaat."
        cijfers={cijfers}
      />
      <WebsiteTabs actief="melding" />

      <section className="mb-6 rounded-xl bg-white p-4 shadow-sm">
        <h2 className="mb-1 text-base">Nu op de site</h2>
        {opSite ? (
          <MeldingBalk label={opSite.label} kleur={opSite.kleur} tekst={opSite.tekst} href={opSite.href} />
        ) : (
          <p className="text-sm text-gray-600">Er staat nu geen melding op de site.</p>
        )}
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl bg-white p-4 shadow-sm">
          <h2 className="mb-1 text-base">{bewerk ? 'Melding wijzigen' : 'Nieuwe melding'}</h2>
          {bewerk && <p className="mb-3 text-xs text-gray-500"><Link href={PAD} className="text-jr-link">Annuleren en een nieuwe schrijven</Link></p>}
          {soorten.length === 0 ? (
            <p className="text-sm text-gray-600">Voeg eerst een soort toe.</p>
          ) : (
            <ActionForm
              key={bewerk ? `${bewerk.id}-${bewerk.updatedAt.getTime()}` : 'nieuw'}
              action={meldingBewarenActie}
              submitLabel={bewerk ? 'Wijzigingen opslaan' : 'Melding opslaan'}
              resetOnSuccess={!bewerk}
              className="space-y-3"
            >
              {bewerk && <input type="hidden" name="id" value={bewerk.id} />}
              <MeldingVelden
                soorten={soorten}
                begin={{
                  soortId: bewerk?.soortId ?? '',
                  label: bewerk?.label ?? '',
                  tekst: bewerk?.tekst ?? '',
                  href: bewerk?.href ?? '',
                  tonenVanaf: naarAmsterdamseTijd(bewerk?.tonenVanaf ?? null),
                  tonenTot: naarAmsterdamseTijd(bewerk?.tonenTot ?? null),
                  aan: bewerk?.aan ?? false,
                }}
              />
            </ActionForm>
          )}
        </section>

        <section className="overflow-x-auto rounded-xl bg-white p-4 shadow-sm">
          <h2 className="mb-3 text-base">Meldingen</h2>
          {meldingen.length === 0 ? (
            <p className="text-sm text-gray-600">Nog geen meldingen.</p>
          ) : (
            <ul className="space-y-3">
              {meldingen.map((m) => {
                const s = soortVan.get(m.soortId)
                const label = s?.label ? (m.label ?? s.label) : null
                const zichtbaar = isZichtbaar(m, nu)
                return (
                  <li key={m.id} className="border-t border-gray-100 pt-3 text-sm first:border-0 first:pt-0">
                    <div className="flex items-start gap-2">
                      {label && s && <MeldingLabel kleur={s.kleur}>{label}</MeldingLabel>}
                      <span className="flex-1">{m.tekst}</span>
                    </div>
                    <p className="mt-1 text-xs text-gray-500">
                      {s?.naam ?? 'Onbekende soort'}
                      {m.href ? ` · ${m.href}` : ''}
                      {m.tonenVanaf ? ` · vanaf ${tijd(m.tonenVanaf)}` : ''}
                      {m.tonenTot ? ` · tot ${tijd(m.tonenTot)}` : ''}
                    </p>
                    <p className={`mt-1 text-xs ${m.aan ? (zichtbaar ? 'font-medium text-[#1D7D3F]' : 'text-[#94590A]') : 'text-gray-500'}`}>
                      {m.aan ? (zichtbaar ? '● Aan, staat op de site' : '● Aan, maar nu buiten zijn tijden') : '○ Uit'}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <ActionForm action={meldingAanUitActie} submitLabel={m.aan ? 'Uitzetten' : 'Aanzetten'} meldGelukt={false} resetOnSuccess={false} bevestig={false} className="contents" submitClassName={m.aan ? knopLicht : undefined}>
                        <input type="hidden" name="id" value={m.id} />
                        <input type="hidden" name="aan" value={m.aan ? 'nee' : 'ja'} />
                      </ActionForm>
                      <Link href={`${PAD}?bewerk=${m.id}`} className="text-jr-link text-sm">Wijzigen</Link>
                      <ActionForm action={meldingVerwijderenActie} submitLabel="Verwijderen" meldGelukt={false} resetOnSuccess={false} className="contents" submitClassName={knopLicht}>
                        <input type="hidden" name="id" value={m.id} />
                      </ActionForm>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      </div>

      <section className="mt-6 overflow-x-auto rounded-xl bg-white p-4 shadow-sm">
        <h2 className="mb-1 text-base">Soorten</h2>
        <p className="mb-3 text-xs text-gray-500">
          Een soort bepaalt het label, de kleur en hoeveel tekens een melding mag hebben. Met een label moet de tekst op één regel passen: hooguit {MAX_MET_LABEL} tekens. Zonder label hooguit {MAX_ZONDER_LABEL}. Laat Max. tekens leeg voor de hoogste grens. De naam voor de website (zoals commercieel) ligt vast na het aanmaken.
        </p>
        <ul className="space-y-3">
          {soorten.map((s) => (
            <li key={`${s.id}-${s.naam}-${s.label}-${s.kleur}-${s.maxTekens}`} className="border-t border-gray-100 pt-3 first:border-0 first:pt-0">
              <p className="mb-2 flex items-center gap-2 text-sm">
                <span className="font-medium">{s.naam}</span>
                <code className="text-xs text-gray-500">{s.sleutel}</code>
                {s.label && <MeldingLabel kleur={s.kleur}>{s.label}</MeldingLabel>}
              </p>
              <ActionForm action={soortBewarenActie} submitLabel="Opslaan" meldGelukt={false} resetOnSuccess={false} bevestig={false} className="grid gap-3 sm:grid-cols-5" submitClassName={knopLicht} knopInRij>
                <SoortVelden soort={s} />
              </ActionForm>
            </li>
          ))}
        </ul>
        <h3 className="mt-6 mb-2 text-sm font-medium">Soort toevoegen</h3>
        <ActionForm action={soortBewarenActie} submitLabel="Toevoegen" meldGelukt={false} bevestig={false} className="grid gap-3 sm:grid-cols-5" knopInRij>
          <SoortVelden />
        </ActionForm>
      </section>
    </AppShell>
  )
}
