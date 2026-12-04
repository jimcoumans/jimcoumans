import { datumInNederland } from '@/lib/moneybird/planning'

/**
 * Een overzicht van werkzaamheden downloaden, als pdf of csv. Een gewoon
 * formulier, zonder JavaScript: de browser downloadt het bestand.
 */
export function WerkzaamhedenDownload({ organizationId }: { organizationId?: string }) {
  const vandaag = datumInNederland(new Date())
  const veld = 'min-h-11 rounded-lg border border-gray-300 px-3 py-2 text-[15px] outline-none hover:border-gray-400'
  return (
    <form action="/api/werkzaamheden" method="get" className="rounded-xl bg-white p-5 shadow-sm">
      <h2 className="text-[17px]">Overzicht werkzaamheden</h2>
      <p className="mt-0.5 mb-4 text-[13px] text-gray-600">
        Per opdracht: de prijs, het voordeel en wat er van het budget af ging. Als pdf, of als csv voor de administratie.
      </p>
      {organizationId && <input type="hidden" name="organizationId" value={organizationId} />}
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-[13px] font-medium">
          <span className="mb-1.5 block">Van</span>
          <input type="month" name="van" required defaultValue={`${vandaag.slice(0, 4)}-01`} className={veld} />
        </label>
        <label className="text-[13px] font-medium">
          <span className="mb-1.5 block">Tot en met</span>
          <input type="month" name="tot" required defaultValue={vandaag.slice(0, 7)} className={veld} />
        </label>
        <button type="submit" name="formaat" value="pdf" className="min-h-11 rounded-lg bg-jr-btn px-4 text-[15px] font-medium text-white hover:bg-jr-btnhover">
          Download pdf
        </button>
        <button type="submit" name="formaat" value="csv" className="min-h-11 rounded-lg border border-gray-300 px-4 text-[15px] hover:border-gray-400">
          Download csv
        </button>
      </div>
    </form>
  )
}
