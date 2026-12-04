import { redirect } from 'next/navigation'
import { getPortaal } from '@/lib/meekijken'
import { getOrganizationWallets, getWalletEntries, getReversedEntryIds } from '@/lib/ledger'
import { AppShell } from '@/components/AppShell'
import { RetainerWalletOverzicht } from '@/components/RetainerWalletOverzicht'
import { leesPortaalRetainerWallet } from '@/lib/retainer-wallet/laden'
import { BalanceCard } from '@/components/BalanceCard'
import { TransactionList } from '@/components/TransactionList'
import { formatCents } from '@/lib/money'
import { leesIntelligence } from '@/lib/marketing/intelligence'
import { IntelligenceStart } from '@/components/IntelligenceStart'
import { klantPrijzen } from '@/lib/klantniveau-db'
import { niveauInfo, pasKleur, programmaGestart } from '@/lib/klantniveau'

/**
 * Netlify kapt een functie standaard na tien seconden af. Deze pagina haalt
 * meerdere overzichten tegelijk op, en vanaf een serverless functie kost elke
 * query een netwerkronde naar de database. Zit je daarboven, dan krijgt de
 * bezoeker een 502 zonder dat er ergens staat waarom. Zesentwintig seconden
 * is het maximum voor een gewone functie; het is een vangnet, geen streven.
 */
export const maxDuration = 26

/** Het klantportaal: saldo en de laatste mutaties. */
export default async function HomePage() {
  const portaal = await getPortaal()
  if (portaal.status === 'geen_sessie') redirect('/login')
  // Het JR-team komt in het beheer terecht, behalve als het meekijkt bij een klant.
  if (portaal.status === 'team') redirect('/beheer')
  const { user, organizationId, organisatieNaam, meekijken } = portaal

  const [retainerWallet, prijzen] = await Promise.all([
    leesPortaalRetainerWallet(organizationId),
    // De pas krijgt de kleur van het klantniveau, vanaf 1 januari 2027. Lukt dat niet, dan gewoon blauw.
    programmaGestart() ? klantPrijzen(organizationId).catch(() => null) : Promise.resolve(null),
  ])
  const pas = {
    organisatie: organisatieNaam,
    kleur: prijzen ? pasKleur(prijzen.niveau) : ('blue' as const),
    niveau: prijzen ? niveauInfo(prijzen.niveau, prijzen.niveaus).naam : '',
  }
  if (retainerWallet) {
    return (
      <AppShell user={user} actief="wallet" meekijken={meekijken}>
        <RetainerWalletOverzicht wallet={retainerWallet} pas={pas} />
      </AppShell>
    )
  }

  const [wallets, intelligence] = await Promise.all([getOrganizationWallets(organizationId), leesIntelligence(organizationId)])

  // Intelligence zonder wallet: de startpagina van Intelligence in plaats van "Nog geen wallet".
  if (wallets.length === 0 && intelligence) {
    return (
      <AppShell user={user} actief="wallet" startLabel="Intelligence" meekijken={meekijken}>
        <IntelligenceStart organisatieNaam={organisatieNaam} data={intelligence} />
      </AppShell>
    )
  }

  return (
    <AppShell user={user} actief="wallet" meekijken={meekijken}>
        {wallets.length === 0 ? (
          <div className="rounded-xl bg-white p-8 shadow-sm">
            <h1 className="mb-2 text-[28px] sm:text-[32px]">Nog geen wallet</h1>
            <p className="text-sm text-gray-600">
              Er is nog geen wallet ingericht voor {organisatieNaam}. Je vaste
              contactpersoon zet dit voor je klaar.
            </p>
          </div>
        ) : (
          <div className="space-y-10">
            {wallets.length > 1 && <Totaal wallets={wallets} />}

            {wallets.map(({ wallet, balance }) => (
              <WalletBlok
                key={wallet.id}
                wallet={wallet}
                balance={balance}
                toonWalletNaam={wallets.length > 1}
                pas={pas}
              />
            ))}
          </div>
        )}
    </AppShell>
  )
}

/** Bij meerdere wallets wil een klant eerst het totaal zien. */
function Totaal({
  wallets,
}: {
  wallets: Awaited<ReturnType<typeof getOrganizationWallets>>
}) {
  const totaal = wallets.reduce((acc, w) => acc + w.balance.balanceCents, 0)

  return (
    <section className="bg-jr-black rounded-xl p-6 text-white sm:p-8">
      <h1 className="text-sm text-gray-400">Totaal beschikbaar</h1>
      <p className="tabular mt-1 text-4xl font-bold sm:text-5xl">{formatCents(totaal)}</p>
      <p className="mt-1.5 text-sm text-gray-400">
        Verdeeld over {wallets.length} wallets
      </p>
    </section>
  )
}

async function WalletBlok({
  wallet,
  balance,
  toonWalletNaam,
  pas,
}: {
  wallet: Awaited<ReturnType<typeof getOrganizationWallets>>[number]['wallet']
  balance: Awaited<ReturnType<typeof getOrganizationWallets>>[number]['balance']
  toonWalletNaam: boolean
  pas: { organisatie: string; kleur: ReturnType<typeof pasKleur>; niveau: string }
}) {
  const [entries, reversedIds] = await Promise.all([
    getWalletEntries(wallet.id, { limit: 15 }),
    getReversedEntryIds(wallet.id),
  ])

  return (
    <div className="space-y-4">
      <BalanceCard wallet={wallet} balance={balance} organisatie={pas.organisatie} kleur={pas.kleur} niveau={pas.niveau} />

      <div className="flex flex-wrap items-baseline justify-between gap-2 px-1">
        {/* Bij meerdere wallets moet meteen duidelijk zijn welke mutaties
            bij welke wallet horen. */}
        <h2 className="text-lg">
          Laatste mutaties
          {toonWalletNaam && (
            <span className="text-gray-600"> &middot; {wallet.name}</span>
          )}
        </h2>
        {balance.entryCount > entries.length && (
          <a
            href={`/activiteit?wallet=${wallet.id}`}
            className="text-jr-blue text-sm hover:underline"
          >
            Alles bekijken ({balance.entryCount})
          </a>
        )}
      </div>

      <TransactionList entries={entries} reversedIds={reversedIds} />
    </div>
  )
}
