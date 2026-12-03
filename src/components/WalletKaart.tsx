'use client'

import { useEffect, useRef } from 'react'

/* De wallet als pas (december 2026): het principe van een bewegende kaart,
   helemaal in de huisstijl. De kaart kantelt mee met de muis (of met de
   telefoon), een lichtglans volgt de wijzer, en het verloop in de blauwtrap
   beweegt langzaam. Bij "minder beweging" staat hij stil. Alleen de vorm is
   nieuw; alle cijfers komen uit de wallet. */

export function WalletKaart({
  organisatie,
  walletNaam,
  saldo,
  ondertitel,
  status,
  negatief = false,
}: {
  organisatie: string
  walletNaam: string
  saldo: string
  ondertitel: string
  status?: string
  negatief?: boolean
}) {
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
        className="jr-pas relative aspect-[1.586/1] w-full max-w-[420px] select-none overflow-hidden rounded-[18px] text-white shadow-[0_24px_60px_-18px_rgba(0,57,103,0.55)] transition-transform duration-300 ease-out [transform:rotateX(var(--rx,0deg))_rotateY(var(--ry,0deg))] [transform-style:preserve-3d]"
      >
        {/* Het verloop in de blauwtrap, dat langzaam beweegt. */}
        <div aria-hidden className="jr-pas-verloop absolute inset-0" />
        {/* Een plooi van licht, zoals zijde. */}
        <div aria-hidden className="absolute -inset-1/4 bg-[linear-gradient(115deg,transparent_38%,rgba(255,255,255,0.22)_48%,transparent_58%)] mix-blend-soft-light" />
        {/* De glans die de wijzer volgt. */}
        <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_var(--gx,50%)_var(--gy,30%),rgba(255,255,255,0.35),transparent_45%)] mix-blend-overlay" />
        {/* Glazen rand. */}
        <div aria-hidden className="pointer-events-none absolute inset-0 rounded-[18px] ring-1 ring-inset ring-white/30" />

        <div className="relative flex h-full flex-col justify-between p-5 sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <span className="inline-flex items-baseline gap-2 leading-none">
              <span className="text-[15px] font-bold tracking-tight">James Robinson</span>
              <span className="text-xs text-white/75">Wallet</span>
            </span>
            {/* Geen chip: een stip die zachtjes ademt, als teken dat de wallet leeft. */}
            <span aria-hidden className="relative mt-1 flex h-2.5 w-2.5">
              <span className="absolute inset-0 animate-ping rounded-full bg-white/60 motion-reduce:animate-none" />
              <span className="relative h-2.5 w-2.5 rounded-full bg-white" />
            </span>
          </div>

          <div>
            <p className="text-xs text-white/75">{walletNaam}</p>
            <p className={`tabular mt-1 text-3xl font-bold tracking-tight sm:text-4xl ${negatief ? 'text-[#FFD0CC]' : ''}`}>{saldo}</p>
            <p className="mt-1 text-xs text-white/75">{ondertitel}</p>
          </div>

          <div className="flex items-end justify-between gap-3 text-[13px]">
            <span className="truncate text-white/90">{organisatie}</span>
            {status && <span className="shrink-0 rounded-full bg-white/20 px-2.5 py-0.5 text-xs backdrop-blur">{status}</span>}
          </div>
        </div>
      </div>
    </div>
  )
}
