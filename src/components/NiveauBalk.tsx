import { voortgang, niveauInfo, type Niveau, type NiveauInstelling } from '@/lib/klantniveau'
import { formatEuro } from '@/lib/money'

/**
 * De voortgangsbalk, zoals bij print.com: waar de klant dit jaar staat, met
 * de niveaus als stappen erop. Gelijk verdeelde stappen, zodat Bronze en
 * Silver niet op een kluitje links zitten.
 */
export function NiveauBalk({
  omzetCents,
  niveaus,
  jaar,
  huidig,
  klein = false,
}: {
  omzetCents: number
  niveaus: readonly NiveauInstelling[]
  jaar: number
  /** Het niveau dat nu geldt, om te zeggen of de klant omhoog, gelijk of omlaag gaat. */
  huidig: Niveau
  klein?: boolean
}) {
  const v = voortgang(omzetCents, niveaus)
  const volgende = v.stappen.find((s) => !s.gehaald)
  const naam = (n: Niveau) => niveauInfo(n, niveaus).naam
  const koers = naam(v.opKoersVoor)
  const zin = volgende
    ? `Nog ${formatEuro(volgende.vanafCents - omzetCents)} tot ${volgende.naam} in ${jaar + 1}.`
    : `Je haalt het hoogste jaarniveau: ${koers} in ${jaar + 1}.`

  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className={klein ? 'text-[13px] text-gray-600' : 'text-sm text-gray-600'}>
          Besteed in {jaar}: <span className="tabular text-jr-text">{formatEuro(omzetCents)}</span>
        </p>
        <p className={klein ? 'text-[13px] text-gray-600' : 'text-sm text-gray-600'}>
          {huidig === 'blue' ? 'Blue blijft je niveau.' : `Op koers voor ${koers}`}
        </p>
      </div>
      <div className="relative mt-3 pb-7">
        <div
          className="h-2.5 w-full overflow-hidden rounded-full bg-gray-200"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(v.procent)}
          aria-label={`Voortgang naar het volgende niveau. ${zin}`}
        >
          <div className="h-full rounded-full bg-jr-blue transition-all" style={{ width: `${v.procent}%` }} />
        </div>
        {v.stappen.map((s, i) => (
          <div
            key={s.niveau}
            className="absolute top-0 flex flex-col items-center"
            style={{
              left: `${s.plek}%`,
              transform: i === 0 ? 'none' : i === v.stappen.length - 1 ? 'translateX(-100%)' : 'translateX(-50%)',
              alignItems: i === 0 ? 'flex-start' : i === v.stappen.length - 1 ? 'flex-end' : 'center',
            }}
          >
            <span className={`block h-2.5 w-0.5 ${s.gehaald ? 'bg-white/70' : 'bg-gray-300'}`} aria-hidden />
            <span className={`mt-1.5 whitespace-nowrap text-xs ${s.gehaald ? 'text-jr-text' : 'text-gray-500'}`}>
              {s.naam}
              {s.vanafCents > 0 && <span className="text-gray-500"> · {formatEuro(s.vanafCents)}</span>}
            </span>
          </div>
        ))}
      </div>
      <p className={`${klein ? 'text-[13px]' : 'text-sm'} text-gray-600`}>{zin}</p>
    </div>
  )
}
