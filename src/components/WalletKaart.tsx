'use client'

import { useEffect, useRef } from 'react'

/* De wallet als pas (december 2026): het principe van een bewegende kaart,
   in de stijl van het James Robinson-doek: zilverblauw met donkere vormen en
   korrel, linksboven James Robinson Wallet, rechtsboven het beeldmerk, groot
   het budget voor ons werk (niet het advertentiebudget) en rechts verticaal in lime de klant. De kaart kantelt mee
   met de muis (of de telefoon) en een glans volgt de wijzer. Bij "minder beweging" staat hij stil. Alleen de vorm is
   nieuw; alle cijfers komen uit de wallet. */

/** De kleur van de pas: per klantniveau, en wit voor partners (White). */
export type PasKleur = 'blue' | 'wit' | 'zwart' | 'brons' | 'zilver' | 'goud'

/** Lichte passen krijgen donkere letters, anders is het niet te lezen. */
const LICHT: ReadonlySet<PasKleur> = new Set(['wit'])
/** Metaal heeft lichte vlakken waar de letters staan: een zachte donkere rand boven en onder houdt ze leesbaar. */
const METAAL: ReadonlySet<PasKleur> = new Set(['brons', 'zilver', 'goud'])

export function WalletKaart({
  organisatie,
  walletNaam,
  saldo,
  ondertitel,
  status,
  negatief = false,
  label = 'Resterend budget',
  kleur = 'blue',
  niveau,
  compact = false,
  klein = false,
}: {
  organisatie: string
  /** Voor schermlezers; niet op de pas zelf. */
  walletNaam: string
  saldo: string
  ondertitel?: string
  status?: string
  negatief?: boolean
  /** De regel klein boven het bedrag. */
  label?: string
  /** De kleur van de pas, naar het klantniveau. */
  kleur?: PasKleur
  /** De naam van het niveau, klein naast "Wallet". */
  niveau?: string
  /** Klein, voor een overzicht: alleen beeldmerk en het grote woord. */
  compact?: boolean
  /** Klein, voor rechtsboven op een pagina: naam, beeldmerk, label en bedrag. */
  klein?: boolean
}) {
  const licht = LICHT.has(kleur)
  const kaart = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = kaart.current
    if (!el) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    let raf = 0
    const zet = (x: number, y: number) => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => {
        el.style.setProperty('--rx', `${(0.5 - y) * 14}deg`)
        el.style.setProperty('--ry', `${(x - 0.5) * 18}deg`)
        el.style.setProperty('--gx', `${x * 100}%`)
        el.style.setProperty('--gy', `${y * 100}%`)
      })
    }
    const muis = (e: PointerEvent) => {
      const r = el.getBoundingClientRect()
      zet((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height)
    }
    const weg = () => zet(0.5, 0.5)
    const kantel = (e: DeviceOrientationEvent) => {
      if (e.gamma == null || e.beta == null) return
      zet(Math.min(1, Math.max(0, 0.5 + e.gamma / 60)), Math.min(1, Math.max(0, 0.5 + (e.beta - 45) / 60)))
    }
    el.addEventListener('pointermove', muis)
    el.addEventListener('pointerleave', weg)
    window.addEventListener('deviceorientation', kantel)
    return () => {
      cancelAnimationFrame(raf)
      el.removeEventListener('pointermove', muis)
      el.removeEventListener('pointerleave', weg)
      window.removeEventListener('deviceorientation', kantel)
    }
  }, [])

  return (
    <div className="[perspective:1200px]">
      <div
        ref={kaart}
        role="img"
        aria-label={`${walletNaam}: ${saldo}${ondertitel ? `, ${ondertitel}` : ''}. ${organisatie}`}
        data-kleur={kleur}
        className={`jr-pas relative aspect-[1.586/1] w-full ${klein ? 'max-w-[280px] rounded-[14px]' : 'max-w-[420px]'} select-none overflow-hidden ${klein ? '' : 'rounded-[18px]'} ${licht ? 'text-[#1C1C1E]' : 'text-white'} shadow-[0_24px_60px_-18px_rgba(0,0,0,0.45)] transition-transform duration-300 ease-out [transform:rotateX(var(--rx,0deg))_rotateY(var(--ry,0deg))] [transform-style:preserve-3d]`}
      >
        {/* De stijl van het James Robinson-doek: zilverblauw, donkere vormen en korrel. */}
        <div aria-hidden className="jr-pas-verloop absolute inset-0" />
        <div aria-hidden className="jr-pas-korrel absolute inset-0" />
        {METAAL.has(kleur) && (
          <div aria-hidden className="absolute inset-0 bg-[linear-gradient(to_bottom,rgba(0,0,0,0.30),transparent_32%,transparent_52%,rgba(0,0,0,0.42))]" />
        )}
        {/* De glans die de wijzer volgt. */}
        <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_var(--gx,50%)_var(--gy,30%),rgba(255,255,255,0.28),transparent_45%)] mix-blend-soft-light" />
        {/* Glazen rand. */}
        <div aria-hidden className={`pointer-events-none absolute inset-0 ${klein ? 'rounded-[14px]' : 'rounded-[18px]'} ring-1 ring-inset ${licht ? 'ring-black/10' : 'ring-white/25'}`} />

        {klein ? (
          <div className="relative h-full p-4 text-left">
            <div className="flex items-start justify-between gap-2">
              <span className="text-[12px] leading-none tracking-tight">
                James Robinson
                <span className={`ml-1.5 text-[11px] ${licht ? 'text-black/60' : 'text-white/70'}`}>{niveau || 'Wallet'}</span>
              </span>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={licht ? '/wallet/beeldmerk-donker.png' : '/wallet/beeldmerk-wit.png'} alt="" className="h-6 w-auto" />
            </div>
            <div className="absolute bottom-4 left-4 right-4">
              <p className={`text-[11px] ${licht ? 'text-black/65' : 'text-white/75'}`}>{label}</p>
              <p className={`tabular mt-1 text-[28px] font-normal leading-none tracking-[-0.02em] ${negatief ? (licht ? 'text-[#B3261E]' : 'text-[#FFD0CC]') : ''}`}>{saldo}</p>
            </div>
          </div>
        ) : compact ? (
          <div className="relative h-full p-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={licht ? '/wallet/beeldmerk-donker.png' : '/wallet/beeldmerk-wit.png'} alt="" className="absolute right-3 top-3 h-5 w-auto" />
            <p className="absolute bottom-3 left-3 text-[20px] font-normal leading-none tracking-[-0.02em]">{saldo}</p>
          </div>
        ) : (
        <div className="relative h-full p-5 sm:p-6">
          {/* Linksboven de naam, rechtsboven het beeldmerk. */}
          <div className="flex items-start justify-between gap-3">
            <span className="inline-flex items-baseline gap-2 leading-none">
              <span className="text-[14px] font-normal tracking-tight">James Robinson</span>
              <span className={`text-xs ${licht ? 'text-black/60' : 'text-white/70'}`}>Wallet{niveau ? ` · ${niveau}` : ''}</span>
            </span>
            {/* eslint-disable-next-line @next/next/no-img-element */}
             <img src={licht ? '/wallet/beeldmerk-donker.png' : '/wallet/beeldmerk-wit.png'} alt="" className="h-8 w-auto sm:h-9" />
          </div>

          {/* Alleen het budget, groot, waar op het doek de slogan staat. */}
          <div className="absolute bottom-5 left-5 right-14 sm:bottom-6 sm:left-6">
            <p className={`text-xs ${licht ? 'text-black/65' : 'text-white/75'}`}>{label}</p>
            <p className={`tabular mt-1.5 text-[34px] font-normal leading-none tracking-[-0.02em] sm:text-[44px] ${negatief ? (licht ? 'text-[#B3261E]' : 'text-[#FFD0CC]') : ''}`}>{saldo}</p>
            {status && <span className={`mt-2 inline-block rounded-full ${licht ? 'bg-black/10' : 'bg-white/20'} px-2.5 py-0.5 text-xs backdrop-blur`}>{status}</span>}
          </div>

          {/* Rechts, verticaal in lime: de klant. */}
          <span className={`absolute bottom-5 right-4 whitespace-nowrap text-[13px] tracking-[0.02em] ${licht ? 'text-black/70' : 'text-[#DDE180]'} [writing-mode:vertical-rl] rotate-180 sm:bottom-6 sm:right-5 sm:text-[15px]`}>
            {organisatie}
          </span>
        </div>
        )}
      </div>
    </div>
  )
}
