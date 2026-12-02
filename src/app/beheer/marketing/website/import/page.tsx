import { redirect } from 'next/navigation'
import { AppShell } from '@/components/AppShell'
import { PaginaKop } from '@/components/PaginaKop'
import { WebsiteTabs } from '@/components/marketing/WebsiteKop'
import { ImportFormulier } from '@/components/marketing/ImportFormulier'
import { marketingGebruiker } from '@/lib/marketing/toegang'
import { magMarketing } from '@/lib/marketing/registers'
import { importActie } from '../../../marketing-actions'

/**
 * De eenmalige import van de inhoud die nu nog in de code van de website
 * staat. Alleen een beheerder. Eerst bekijken, dan inlezen; nooit
 * overschrijven.
 */
export default async function ContentImport() {
  const user = await marketingGebruiker()
  if (!magMarketing(user.role, 'beheren')) redirect('/beheer/marketing/website/content')
  return (
    <AppShell user={user} actief="mkt-website">
      <PaginaKop
        titel="Import van de website"
        uitleg="Leest de inhoud van jamesrobinson.nl in als Nederlandse versie, in concept of in review. Een item dat al bestaat (zelfde soort en slug) wordt overgeslagen: er wordt nooit iets overschreven, ook niet bij een tweede keer inlezen. Akkoord geeft daarna de eigenaar of een beheerder."
      />
      <WebsiteTabs actief="import" />
      <section className="max-w-3xl rounded-xl bg-white p-6 shadow-sm">
        <ImportFormulier actie={importActie} />
      </section>
    </AppShell>
  )
}
