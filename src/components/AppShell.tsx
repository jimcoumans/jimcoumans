'use client'

import { stopMeekijken } from '@/app/beheer/meekijken-actions'
import { useState } from 'react'
import type { SessionUser } from '@/lib/auth'
import { programmaGestart } from '@/lib/klantniveau'

/* -------------------------------------------------------------------------
   De omlijsting van het portaal: een vaste navigatiekolom links.

   Op een breed scherm staat de kolom altijd open; op een telefoon schuift
   hij over de inhoud heen en gaat hij dicht zodra je iets kiest. Zo is er
   één navigatie in plaats van twee varianten die uit elkaar lopen.
   ------------------------------------------------------------------------- */

type NavItem = { href: string; label: string; key: string; icon: React.ReactNode }

const icons = {
  performance: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 17l5-5 4 3 7-8" />
      <path d="M15 7h4v4" />
    </svg>
  ),
  dashboard: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
      <rect x="3" y="3" width="7.5" height="8" rx="2" />
      <rect x="13.5" y="3" width="7.5" height="5" rx="2" />
      <rect x="3" y="14" width="7.5" height="7" rx="2" />
      <rect x="13.5" y="11" width="7.5" height="10" rx="2" />
    </svg>
  ),
  clients: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
      <path d="M4 20V7l8-3v16M12 20h8V11l-8-3" />
      <path d="M7 11h2M7 15h2M15 13h2M15 17h2" />
    </svg>
  ),
  quotes: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
      <path d="M6 3h9l4 4v14H6z" />
      <path d="M9 11h7M9 15h5" />
    </svg>
  ),
  subs: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
      <path d="M3 12a9 9 0 1 0 3-6.7M3 4v5h5" />
      <path d="M12 8v4l3 2" />
    </svg>
  ),
  services: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
      <path d="M4 6h16M4 12h16M4 18h16" />
      <circle cx="8" cy="6" r="1.5" fill="currentColor" stroke="none" />
      <circle cx="14" cy="12" r="1.5" fill="currentColor" stroke="none" />
      <circle cx="10" cy="18" r="1.5" fill="currentColor" stroke="none" />
    </svg>
  ),
  partners: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
      <circle cx="9" cy="8" r="3.2" />
      <path d="M3.5 19c0-3 2.5-5 5.5-5s5.5 2 5.5 5M16 11.5a3 3 0 1 0 0-6M17 19c0-2.5-.8-4-2-5" />
    </svg>
  ),
  finance: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
      <path d="M4 19V6M4 19h16" />
      <path d="M8 15l3.5-4L15 13l4-5" />
    </svg>
  ),
  team: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
      <circle cx="12" cy="8" r="3.4" />
      <path d="M5 19c0-3.3 3-6 7-6s7 2.7 7 6" />
    </svg>
  ),
  /* Een adreskaartje: één persoon met regels ernaast. Anders dan het
     team-icoon, want dat is een persoon zonder kaart. */
  contacts: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
      <rect x="3" y="4.5" width="18" height="15" rx="3" />
      <circle cx="9" cy="10.5" r="2.2" />
      <path d="M5.8 16.2c.5-1.7 1.8-2.6 3.2-2.6s2.7.9 3.2 2.6M14.8 9.8h4M14.8 13.4h4" />
    </svg>
  ),
  wallet: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
      <rect x="3" y="6" width="18" height="13" rx="3" />
      <path d="M3 10h18M16 14.5h2" />
    </svg>
  ),
  /* Een ster: het klantniveau, zoals een spaarprogramma. */
  niveau: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
      <path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z" strokeLinejoin="round" />
    </svg>
  ),
  activity: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
      <path d="M4 18V9M10 18V5M16 18v-6M22 18h-2" />
    </svg>
  ),
  portfolio: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
      <rect x="3" y="4" width="5" height="16" rx="1.5" />
      <rect x="9.5" y="4" width="5" height="11" rx="1.5" />
      <rect x="16" y="4" width="5" height="7" rx="1.5" />
    </svg>
  ),
  /* Een trechter: breed erin, smal eruit. Precies wat een pijplijn doet. */
  pijplijn: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
      <path d="M3 5h18l-7 8v6l-4 2v-8z" />
    </svg>
  ),
  werving: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
      <circle cx="9" cy="8" r="3.2" />
      <path d="M3.5 20c0-3 2.5-5 5.5-5s5.5 2 5.5 5" strokeLinecap="round" />
      <path d="M18 8v6M15 11h6" strokeLinecap="round" />
    </svg>
  ),
  contracten: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
      <path d="M6 3h8l4 4v14H6z" strokeLinejoin="round" />
      <path d="M14 3v4h4M9 12h6M9 16h4" strokeLinecap="round" />
    </svg>
  ),
  bedrijf: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
      <path d="M4 21V5l8-2v18M12 8h8v13M2 21h20" strokeLinejoin="round" />
      <path d="M7 8h2M7 12h2M7 16h2M15 12h2M15 16h2" strokeLinecap="round" />
    </svg>
  ),
  salarishuis: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
      <path d="M3 20h4v-4H3zM10 20h4v-9h-4zM17 20h4V5h-4z" strokeLinejoin="round" />
    </svg>
  ),
  campagnes: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
      <path d="M4 10v4h3l7 4V6l-7 4H4z" strokeLinejoin="round" />
      <path d="M17.5 9.5a3.5 3.5 0 0 1 0 5" strokeLinecap="round" />
    </svg>
  ),
  assets: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
      <rect x="3" y="4" width="18" height="16" rx="2.5" />
      <circle cx="9" cy="10" r="1.8" />
      <path d="m21 16-5-5-8 8" strokeLinejoin="round" />
    </svg>
  ),
  checks: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
      <path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.2 7.5 9.5 4.3-1.3 7.5-4.9 7.5-9.5V6z" strokeLinejoin="round" />
      <path d="m8.8 12.2 2.3 2.3 4.3-4.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ),
  chevron: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="m9 6 6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ),
  sync: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
      <path d="M3 12a9 9 0 1 0 3-6.7M3 4v5h5" />
    </svg>
  ),
}

/**
 * Het teammenu in groepen. Achttien losse items scan je niet meer; een
 * handvol kopjes wel. De groep waar je zit staat open, de rest dicht.
 */
type NavGroep = { label: string; key: string; icon: React.ReactNode; items: NavItem[]; alleenAdmin?: boolean }

const DASHBOARD: NavItem = { href: '/beheer', label: 'Dashboard', key: 'dashboard', icon: icons.dashboard }
const PERFORMANCE: NavItem = { href: '/beheer/performance', label: 'Performance', key: 'performance', icon: icons.performance }

const TEAM_GROEPEN: NavGroep[] = [
  /* Wie we kennen: bedrijven en de mensen daar, plus ons netwerk zonder
     bedrijf, op één plek. Contacten is het adresboek voor het hele team. */
  {
    label: 'Relaties',
    key: 'g-relaties',
    icon: icons.clients,
    items: [
      { href: '/beheer/klanten', label: 'Bedrijven', key: 'klanten', icon: icons.clients },
      { href: '/beheer/crm', label: 'Contacten', key: 'crm', icon: icons.contacts },
      { href: '/beheer/partners', label: 'Partners', key: 'partners', icon: icons.partners },
    ],
  },
  {
    label: 'Verkoop',
    key: 'g-verkoop',
    icon: icons.pijplijn,
    items: [
      { href: '/beheer/pijplijn', label: 'Pijplijn', key: 'pijplijn', icon: icons.pijplijn },
      { href: '/beheer/offertes', label: 'Offertes', key: 'offertes', icon: icons.quotes },
      { href: '/beheer/voorstellen', label: 'Voorstellen', key: 'voorstellen', icon: icons.quotes },
      { href: '/beheer/partners/aanvragen', label: 'Partneraanvragen', key: 'partneraanvragen', icon: icons.partners },
      { href: '/beheer/abonnementen', label: 'Abonnementen', key: 'abonnementen', icon: icons.subs },
    ],
  },
  /* Het werk voor klanten: campagnes, de check op elke uiting, en hun merk. */
  {
    label: 'Uitvoering',
    key: 'g-uitvoering',
    icon: icons.campagnes,
    items: [
      { href: '/beheer/campagnes', label: 'Campagnes', key: 'campagnes', icon: icons.campagnes },
      { href: '/beheer/checks', label: 'Uitingen-check', key: 'checks', icon: icons.checks },
      { href: '/beheer/assets', label: 'Merkkluizen', key: 'assets', icon: icons.assets },
      { href: '/beheer/assets/beeldbank', label: 'Beeldbank', key: 'beeldbank', icon: icons.assets },
      { href: '/beheer/ai-vindbaarheid', label: 'AI-vindbaarheid', key: 'ai', icon: icons.performance },
    ],
  },
  /* Onze eigen marketing, niet die van klanten. Nu de website; campagnes,
     distributie en reporting komen hier later bij. */
  {
    label: 'Marketing',
    key: 'g-marketing',
    icon: icons.campagnes,
    items: [{ href: '/beheer/marketing/website', label: 'Website', key: 'mkt-website', icon: icons.campagnes }],
  },
  /* HR gaat over mensen: wie er werkt en wie er komt. Contracten horen bij
     een medewerker of kandidaat en staan daar; het overzicht van alle
     contracten zit onder Medewerkers. */
  {
    label: 'HR',
    key: 'g-hr',
    icon: icons.team,
    items: [
      { href: '/beheer/medewerkers', label: 'Medewerkers', key: 'medewerkers', icon: icons.team },
      { href: '/beheer/werving', label: 'Vacatures', key: 'werving', icon: icons.werving },
      { href: '/beheer/werving/kandidaten', label: 'Kandidaten', key: 'kandidaten', icon: icons.werving },
    ],
  },
  /* Wat voor het hele bedrijf geldt: gegevens en logo, wat we aanbieden,
     geld, het salarishuis en de standaardteksten (contracten, mails). */
  {
    label: 'Bedrijf',
    key: 'g-bedrijf',
    icon: icons.bedrijf,
    items: [
      { href: '/beheer/bedrijf', label: 'Bedrijfsgegevens', key: 'bedrijf', icon: icons.bedrijf },
      { href: '/beheer/diensten', label: 'Diensten', key: 'diensten', icon: icons.services },
      { href: '/beheer/klantniveaus', label: 'Klantniveaus', key: 'klantniveaus', icon: icons.niveau },
      { href: '/beheer/portfolio', label: 'Portfolio', key: 'portfolio', icon: icons.portfolio },
      { href: '/beheer/financieel', label: 'Financieel', key: 'financieel', icon: icons.finance },
      /* Salarishuis alleen voor beheerders: daar staan salarissen. De pagina's
         controleren dat zelf ook nog; een link weglaten is geen beveiliging. */
      { href: '/beheer/salarishuis', label: 'Salarishuis', key: 'salarishuis', icon: icons.salarishuis },
      { href: '/beheer/sjablonen', label: 'Standaardteksten', key: 'sjablonen', icon: icons.contracten },
    ],
  },
]

const ALLEEN_ADMIN = new Set(['salarishuis', 'bedrijf', 'sjablonen'])

/*
 * De balk onderin op een telefoon: de vijf plekken waar je onderweg het vaakst
 * heen wilt, met één tik. Al het andere zit achter het menu linksboven.
 * Bewust niet meer dan vijf: anders worden de knoppen te klein om te raken.
 */
const TEAM_TABS: NavItem[] = [
  { href: '/beheer', label: 'Dashboard', key: 'dashboard', icon: icons.dashboard },
  { href: '/beheer/klanten', label: 'Bedrijven', key: 'klanten', icon: icons.clients },
  { href: '/beheer/crm', label: 'Contacten', key: 'crm', icon: icons.contacts },
  { href: '/beheer/pijplijn', label: 'Pijplijn', key: 'pijplijn', icon: icons.pijplijn },
  { href: '/beheer/performance', label: 'Performance', key: 'performance', icon: icons.performance },
]

const CLIENT_NAV: NavItem[] = [
  { href: '/', label: 'Mijn wallet', key: 'wallet', icon: icons.wallet },
  { href: '/resultaten', label: 'Resultaten', key: 'resultaten', icon: icons.performance },
  { href: '/niveau', label: 'Mijn niveau', key: 'niveau', icon: icons.niveau },
  { href: '/activiteit', label: 'Activiteit', key: 'activiteit', icon: icons.activity },
  { href: '/facturen', label: 'Facturen', key: 'facturen', icon: icons.quotes },
]

export function AppShell({
  user,
  actief,
  breed = false,
  meekijken,
  startLabel,
  children,
}: {
  user: SessionUser
  actief?: string
  /** Een ander label voor de startpagina van de klant, bijvoorbeeld Intelligence in plaats van Mijn wallet. */
  startLabel?: string
  /** Een collega kijkt mee in het portaal van deze klant: klantmenu en een balk om te stoppen. */
  meekijken?: { naam: string; slug: string } | null
  /**
   * Laat de inhoud de volle breedte gebruiken.
   *
   * Leesbare tekst wil je smal houden — zestig tekens per regel leest nu
   * eenmaal prettiger dan honderdveertig. Maar een overzicht wil je in één
   * oogopslag zien, en dan is een kolom van duizend pixels op een scherm van
   * tweeduizend gewoon zonde.
   */
  breed?: boolean
  children: React.ReactNode
}) {
  const [open, setOpen] = useState(false)
  // Wie meekijkt, ziet het klantmenu: precies wat de klant ziet.
  const isTeam = (user.role === 'staff' || user.role === 'admin') && !meekijken
  // Mijn niveau verschijnt op 1 januari 2027, als het programma ingaat.
  const klantMenu = programmaGestart() ? CLIENT_NAV : CLIENT_NAV.filter((i) => i.key !== 'niveau')
  const klantNav = startLabel ? klantMenu.map((i) => (i.key === 'wallet' ? { ...i, label: startLabel } : i)) : klantMenu
  const groepen = TEAM_GROEPEN.map((g) => ({
    ...g,
    items: g.items.filter((i) => user.role === 'admin' || !ALLEEN_ADMIN.has(i.key)),
  }))
  const actieveGroep = groepen.find((g) => g.items.some((i) => i.key === actief))?.key
  const [openGroepen, setOpenGroepen] = useState<Set<string>>(() => new Set(actieveGroep ? [actieveGroep] : []))
  const wissel = (key: string) =>
    setOpenGroepen((oud) => {
      const nieuw = new Set(oud)
      if (nieuw.has(key)) nieuw.delete(key)
      else nieuw.add(key)
      return nieuw
    })
  const link = (item: NavItem, sub = false) => (
    <a
      href={item.href}
      onClick={() => setOpen(false)}
      aria-current={actief === item.key ? 'page' : undefined}
      className={`flex items-center gap-3 rounded-lg text-sm transition-colors ${sub ? 'py-2 pr-3 pl-[42px]' : 'px-3 py-2.5'} ${
        actief === item.key ? 'bg-jr-blue text-white' : 'text-gray-300 hover:bg-white/10 hover:text-white'
      }`}
    >
      {!sub && <span className="h-[18px] w-[18px] shrink-0">{item.icon}</span>}
      {item.label}
    </a>
  )

  return (
    <div className="min-h-screen lg:flex">
      {/* Balk bovenaan, alleen op smalle schermen */}
      <div className="bg-jr-black sticky top-0 z-30 flex items-center justify-between px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 lg:hidden">
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Menu openen"
          className="rounded-lg p-1.5 text-gray-300 hover:bg-white/10 hover:text-white"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-5 w-5">
            <path d="M4 7h16M4 12h16M4 17h16" />
          </svg>
        </button>
        <span className="inline-flex items-baseline gap-2">
          <span className="text-sm font-bold text-white">James Robinson</span>
          <span className="text-jr-blue text-xs">Wallet</span>
        </span>
        <form action="/api/auth/logout" method="post">
          <button
            type="submit"
            aria-label="Uitloggen"
            className="rounded-lg p-1.5 text-gray-400 hover:bg-white/10 hover:text-white"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-5 w-5">
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" />
            </svg>
          </button>
        </form>
      </div>

      {/* Donkere laag achter het uitgeschoven menu */}
      {open && (
        <button
          type="button"
          aria-label="Menu sluiten"
          onClick={() => setOpen(false)}
          className="fixed inset-0 z-40 bg-black/40 lg:hidden"
        />
      )}

      {/* De navigatiekolom */}
      <nav
        aria-label="Hoofdmenu"
        className={`bg-jr-black fixed inset-y-0 left-0 z-50 flex w-64 shrink-0 flex-col transition-transform lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${
          open ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between px-5 py-5">
          <a href={isTeam ? '/beheer' : '/'} className="inline-flex items-baseline gap-2">
            <span className="text-[15px] font-bold tracking-tight text-white">James Robinson</span>
            <span className="text-jr-blue text-xs">Wallet</span>
          </a>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Menu sluiten"
            className="rounded-lg p-1 text-gray-400 hover:bg-white/10 hover:text-white lg:hidden"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-5 w-5">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>

        <ul className="flex-1 space-y-0.5 overflow-y-auto px-3">
          {!isTeam &&
            klantNav.map((item) => <li key={item.key}>{link(item)}</li>)}
          {isTeam && <li>{link(DASHBOARD)}</li>}
          {isTeam && <li>{link(PERFORMANCE)}</li>}
          {isTeam &&
            groepen.map((g) => {
              const isOpen = openGroepen.has(g.key)
              const bevatActief = g.key === actieveGroep
              return (
                <li key={g.key}>
                  <button
                    type="button"
                    onClick={() => wissel(g.key)}
                    aria-expanded={isOpen}
                    className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-colors hover:bg-white/10 hover:text-white ${
                      bevatActief && !isOpen ? 'text-white' : 'text-gray-300'
                    }`}
                  >
                    <span className="h-[18px] w-[18px] shrink-0">{g.icon}</span>
                    <span className="flex-1 text-left">{g.label}</span>
                    <span className={`h-3.5 w-3.5 shrink-0 text-gray-500 transition-transform ${isOpen ? 'rotate-90' : ''}`}>
                      {icons.chevron}
                    </span>
                  </button>
                  {isOpen && (
                    <ul className="mt-0.5 mb-1 space-y-0.5">
                      {g.items.map((item) => (
                        <li key={item.key}>{link(item, true)}</li>
                      ))}
                    </ul>
                  )}
                </li>
              )
            })}
        </ul>

        {isTeam && (
          <div className="px-3 pb-2">
            <a
              href="/beheer/koppelingen"
              onClick={() => setOpen(false)}
              aria-current={actief === 'sync' || actief === 'koppelingen' ? 'page' : undefined}
              className={`flex items-center gap-3 rounded-lg px-3 py-2 text-xs transition-colors ${
                actief === 'sync' || actief === 'koppelingen'
                  ? 'bg-white/10 text-white'
                  : 'text-gray-500 hover:bg-white/10 hover:text-gray-300'
              }`}
            >
              <span className="h-4 w-4 shrink-0">{icons.sync}</span>
              Koppelingen
            </a>
          </div>
        )}

        <div className="border-t border-white/10 px-5 py-4">
          {(() => {
            // Zonder naam staat het e-mailadres er anders twee keer.
            const bovenste = isTeam || meekijken ? user.name : user.organization?.name
            return (
              <>
                {bovenste && <p className="truncate text-xs text-gray-300">{bovenste}</p>}
                <p
                  className={`truncate text-xs ${bovenste ? 'text-gray-500' : 'text-gray-300'}`}
                >
                  {user.email}
                </p>
              </>
            )
          })()}
          <form action="/api/auth/logout" method="post" className="mt-2">
            <button type="submit" className="text-xs text-gray-400 hover:text-white">
              Uitloggen
            </button>
          </form>
        </div>
      </nav>

      <div className="min-w-0 flex-1">
        {meekijken && (
          <div className="bg-jr-blue flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-sm text-white sm:px-8 xl:px-12">
            <span>
              Je kijkt mee in het portaal van <b>{meekijken.naam}</b>, precies zoals de klant het ziet. Alleen kijken.
            </span>
            <form action={stopMeekijken}>
              <input type="hidden" name="slug" value={meekijken.slug} />
              <button type="submit" className="rounded-full bg-white px-4 py-1.5 text-sm font-medium text-jr-blue hover:bg-white/90">
                Stoppen met meekijken
              </button>
            </form>
          </div>
        )}
        <main
          className={`mx-auto px-4 pt-5 pb-[calc(6rem+env(safe-area-inset-bottom))] sm:px-8 sm:pt-8 lg:pb-8 xl:px-12 ${breed ? 'max-w-[1800px]' : 'max-w-[1440px]'}`}
        >
          {children}
        </main>
      </div>

      {/* De balk onderin, alleen op smalle schermen. */}
      <nav
        aria-label="Snelmenu"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-gray-200 bg-white/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl lg:hidden"
      >
        <ul className={`mx-auto grid max-w-lg ${isTeam ? 'grid-cols-5' : 'grid-cols-4'}`}>
          {(isTeam ? TEAM_TABS : klantNav).map((item) => {
            const aan = actief === item.key
            return (
              <li key={item.key}>
                <a
                  href={item.href}
                  aria-current={aan ? 'page' : undefined}
                  className={`flex flex-col items-center gap-1 px-1 pt-2 pb-1.5 text-[11px] leading-none transition-colors ${
                    aan ? 'text-jr-blue font-medium' : 'text-gray-500 active:text-gray-900'
                  }`}
                >
                  <span className={`flex h-8 w-14 items-center justify-center rounded-full transition-colors ${aan ? 'bg-jr-blue/10' : ''}`}>
                    <span className="h-[22px] w-[22px]">{item.icon}</span>
                  </span>
                  <span className="max-w-full truncate">{item.label}</span>
                </a>
              </li>
            )
          })}
        </ul>
      </nav>
    </div>
  )
}
