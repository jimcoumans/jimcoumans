import { redirect } from 'next/navigation'
import type { Metadata } from 'next'
import { getPortaal } from '@/lib/meekijken'
import { AppShell } from '@/components/AppShell'
import { WalletKaart } from '@/components/WalletKaart'
import { NiveauBalk } from '@/components/NiveauBalk'
import { klantPrijzen } from '@/lib/klantniveau-db'
import { voordeelVanKlant } from '@/lib/partnervoordeel-db'
import { niveauInfo, pasKleur, programmaGestart, VOLGORDE } from '@/lib/klantniveau'
import { formatCents, formatEuro } from '@/lib/money'
import { datumInNederland } from '@/lib/moneybird/planning'

export const metadata: Metadata = { title: 'Mijn niveau' }

const procent = (h: number) => `${(h / 100).toLocaleString('nl-NL', { maximumFractionDigits: 2 })}%`

/**
 * Het klantniveau van de klant, naar het voorbeeld van print.com: de pas in
 * de kleur van het niveau, hoe het er dit jaar voor staat, en alle niveaus
 * op een rij met wat ze opleveren.
 */
export default async function NiveauPage() {
  const portaal = await getPortaal()
  if (portaal.status === 'geen_sessie') redirect('/login')
  if (portaal.status === 'team') redirect('/beheer/klantniveaus')
  const { user, organizationId, organisatieNaam, meekijken } = portaal
  // Voor 1 januari 2027 bestaat de pagina voor klanten nog niet.
  if (!programmaGestart()) redirect('/')

  const [p, voordeel] = await Promise.all([klantPrijzen(organizationId), voordeelVanKlant(organizationId, Number(datumInNederland(new Date()).slice(0, 4)))])
  const voordeelCents = voordeel.partnerCents + voordeel.incassoCents
  const info = niveauInfo(p.niveau, p.niveaus)
  const huidigIndex = VOLGORDE.indexOf(p.niveau)

  return (
    <AppShell user={user} actief="niveau" meekijken={meekijken}>
      <h1 className="mb-6 text-[28px] sm:text-[32px]">Mijn niveau</h1>

      <section className="grid items-center gap-8 rounded-xl bg-white p-6 shadow-sm sm:p-8 lg:grid-cols-[minmax(0,420px)_1fr]">
        <WalletKaart
          organisatie={organisatieNaam}
          walletNaam={`Klantniveau ${p.jaar}`}
          saldo={info.naam}
          label={`Klantniveau ${p.jaar}`}
          kleur={pasKleur(p.niveau)}
        />
        <div>
          <p className="text-sm text-gray-600">Jullie korting op ons werk</p>
          {p.korting.bron === 'afspraak' ? (
            <>
              <p className="tabular mt-1 text-4xl font-bold">
                {p.korting.uurtariefCents !== null ? formatEuro(p.korting.uurtariefCents) : procent(p.korting.kortingHonderdsten)}
              </p>
              <p className="mt-2 text-sm text-gray-600">
                {p.korting.uurtariefCents !== null
                  ? 'Een vast uurtarief voor losse opdrachten op uren, zoals met jullie afgesproken.'
                  : 'Een vaste korting, zoals met jullie afgesproken.'}{' '}
                Die geldt in plaats van de korting van jullie niveau.
                {p.incasso ? ' Omdat jullie via automatische incasso betalen, gaat er nog 1% af.' : ' Met automatische incasso gaat er nog 1% af.'}
              </p>
            </>
          ) : (
            <>
              <p className="tabular mt-1 text-4xl font-bold">{procent(p.korting.kortingHonderdsten)}</p>
              <p className="mt-2 text-sm text-gray-600">
                {info.naam}: {procent(info.kortingHonderdsten)}
                {p.incasso ? ', plus 1% omdat jullie via automatische incasso betalen.' : '. Met automatische incasso komt er 1% bij.'}
              </p>
            </>
          )}
          {voordeelCents > 0 && (
            <p className="mt-4 rounded-lg bg-jr-lightblue px-4 py-3 text-sm">
              Jullie voordeel in {p.jaar} tot nu: <strong className="tabular font-semibold">{formatCents(voordeelCents)}</strong>,
              over {voordeel.taken} {voordeel.taken === 1 ? 'opdracht' : 'opdrachten'}.{' '}
              <a href="/activiteit" className="text-jr-link hover:underline">Overzicht downloaden</a>
            </p>
          )}
          <p className="mt-4 text-sm text-gray-600">
            Op alles wat wij zelf maken en doen. Niet op advertentiebudget, licenties, drukwerk en hosting.
          </p>
          {p.groep && (
            <p className="mt-2 text-sm text-gray-600">
              Jullie tellen samen met {p.groep.leden.filter((l) => l.id !== organizationId).map((l) => l.naam).join(', ')}: de
              besteding telt op en jullie hebben hetzelfde niveau.
            </p>
          )}
        </div>
      </section>

      {p.omzetDitJaar && p.niveau !== 'blue' && (
        <section className="mt-6 rounded-xl bg-white p-6 shadow-sm sm:p-8">
          <h2 className="mb-4 text-[17px]">Zo staan jullie ervoor in {p.jaar}</h2>
          <NiveauBalk omzetCents={p.omzetDitJaar.omzetCents} niveaus={p.niveaus} jaar={p.jaar} huidig={p.niveau} />
        </section>
      )}

      <section className="mt-10">
        <h2 className="mb-1 text-[17px]">Alle niveaus</h2>
        <p className="mb-4 text-sm text-gray-600">
          Wat jullie in een jaar bij ons besteden, bepaalt jullie niveau in het jaar erna. Op 1 januari staat het nieuwe
          niveau klaar.
        </p>
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
          {p.niveaus.map((n, i) => {
            const nu = n.niveau === p.niveau
            return (
              <li
                key={n.niveau}
                aria-current={nu ? 'true' : undefined}
                className={`flex flex-col rounded-xl bg-white p-5 shadow-sm ${nu ? 'ring-2 ring-jr-blue' : ''}`}
              >
                <WalletKaart
                  organisatie={organisatieNaam}
                  walletNaam={`Pas ${n.naam}`}
                  saldo={n.naam}
                  label="Klantniveau"
                  kleur={pasKleur(n.niveau)}
                  compact
                />
                <p className="mt-4 text-[15px]">
                  {n.naam}
                  {nu && <span className="ml-2 rounded-full bg-jr-blue px-2 py-0.5 text-xs text-white">Jullie niveau</span>}
                  {!nu && i < huidigIndex && <span className="ml-2 text-xs text-gray-500">gehaald</span>}
                </p>
                <p className="mt-0.5 text-[13px] text-gray-600">
                  {n.niveau === 'black_label'
                    ? 'Vanaf de eerste opdracht'
                    : n.niveau === 'blue'
                      ? `Vanaf ${formatEuro(n.vanafCents)} in totaal, en dan voor altijd`
                      : `Vanaf ${formatEuro(n.vanafCents)} per jaar`}
                </p>
                <p className="tabular mt-3 text-2xl font-bold">{procent(n.kortingHonderdsten)}</p>
                <p className="text-xs text-gray-500">korting op ons werk</p>
                {(n.voordelen ?? []).length > 0 && (
                  <ul className="mt-3 space-y-1.5 text-[13px] text-jr-text">
                    {n.voordelen!.map((v) => (
                      <li key={v} className="flex gap-2">
                        <span aria-hidden className="text-jr-blue">✓</span>
                        <span>{v}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            )
          })}
        </ul>
      </section>

      <section className="mt-10 max-w-2xl space-y-4 text-sm text-gray-600">
        <h2 className="text-[17px] text-jr-text">Hoe het werkt</h2>
        <p>
          <strong className="font-medium text-jr-text">Wat telt mee.</strong> Alles wat jullie aan James Robinson betalen,
          zonder btw. Advertentiebudget dat we doorbelasten aan Google, Meta of een ander platform telt niet mee.
        </p>
        <p>
          <strong className="font-medium text-jr-text">Wanneer.</strong> Jullie niveau geldt een heel kalenderjaar. In de
          nacht naar 1 januari kijken we naar het jaar ervoor en zetten we het nieuwe niveau klaar.
        </p>
        <p>
          <strong className="font-medium text-jr-text">Blue.</strong> Wie in totaal {formatEuro(niveauInfo('blue', p.niveaus).vanafCents)} bij
          ons heeft besteed, wordt Blue en blijft dat.
        </p>
      </section>
    </AppShell>
  )
}
