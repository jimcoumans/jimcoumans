import { formatCents } from '@/lib/money'
import { formatRelative } from '@/lib/dates'
import type { WalletBalance } from '@/lib/ledger'
import type { Wallet } from '@/db/schema'
import { WalletKaart, type PasKleur } from './WalletKaart'

/**
 * Het saldo, zoals bovenaan een bankapp. Het bedrag is bewust het grootste
 * element op de pagina: dat is waar de klant voor komt.
 */
export function BalanceCard({
  wallet,
  balance,
  organisatie,
  kleur,
  niveau,
}: {
  wallet: Wallet
  balance: WalletBalance
  /** De naam van de klant, op de pas. */
  organisatie?: string
  /** De kleur van de pas, naar het klantniveau. */
  kleur?: PasKleur
  /** De naam van het klantniveau, klein op de pas. */
  niveau?: string
}) {
  const negatief = balance.balanceCents < 0
  const drempel = wallet.lowBalanceThresholdCents
  const bijnaOp =
    !negatief && drempel !== null && drempel > 0 && balance.balanceCents <= drempel

  // Aandeel van het bijgeschreven budget dat al is besteed.
  const verbruikt =
    balance.toppedUpCents > 0
      ? Math.min(100, Math.round((balance.spentCents / balance.toppedUpCents) * 100))
      : 0

  const balkKleur = negatief ? 'bg-jr-red' : bijnaOp ? 'bg-jr-orange' : 'bg-jr-blue'

  return (
    <section className="rounded-xl bg-white p-6 shadow-sm sm:p-8">
      {/* Het saldo als pas, met de klantnaam erop. */}
      <WalletKaart
        organisatie={organisatie ?? ''}
        walletNaam={wallet.name}
        saldo={formatCents(balance.balanceCents)}
        ondertitel={`${negatief ? 'Openstaand bedrag' : 'Beschikbaar budget'}${balance.lastEntryOn ? ` · laatste mutatie ${formatRelative(balance.lastEntryOn)}` : ''}`}
        status={wallet.status !== 'active' ? (wallet.status === 'paused' ? 'Gepauzeerd' : 'Afgesloten') : undefined}
        negatief={negatief}
        label={negatief ? 'Openstaand bedrag' : 'Resterend budget'}
        kleur={kleur}
        niveau={niveau}
      />

      {balance.toppedUpCents > 0 && (
        <div className="mt-6">
          <div
            className="h-2 w-full overflow-hidden rounded-full bg-gray-200"
            role="img"
            aria-label={`${verbruikt} procent van het budget besteed`}
          >
            <div
              className={`h-full rounded-full transition-all ${balkKleur}`}
              style={{ width: `${verbruikt}%` }}
            />
          </div>

          <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3">
            <div>
              <dt className="text-xs text-gray-600">Bijgeschreven</dt>
              <dd className="tabular mt-0.5 text-base">
                {formatCents(balance.toppedUpCents)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-gray-600">Besteed</dt>
              <dd className="tabular mt-0.5 text-base">
                {formatCents(balance.spentCents)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-gray-600">Mutaties</dt>
              <dd className="tabular mt-0.5 text-base">{balance.entryCount}</dd>
            </div>
          </dl>
        </div>
      )}

      {negatief && (
        <p className="border-jr-red bg-jr-red/5 mt-6 rounded border-l-4 p-3 text-sm">
          Er is meer besteed dan er in je wallet zat. Dit bedrag verrekenen we op je
          eerstvolgende factuur. Vragen? Bel je vaste contactpersoon.
        </p>
      )}

      {bijnaOp && (
        <p className="border-jr-orange bg-jr-orange/5 mt-6 rounded border-l-4 p-3 text-sm">
          Je budget raakt op. We nemen contact met je op over de volgende periode.
        </p>
      )}
    </section>
  )
}
