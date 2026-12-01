'use client'

/* Vinkt in één keer alle regels aan of uit die bij een formulier horen
   (via form="…"), bijvoorbeeld alle pagina's in de lijst bij Nalezen. */
export function SelecteerAlles({ formulier, naam }: { formulier: string; naam: string }) {
  return (
    <input
      type="checkbox"
      aria-label="Alles op deze pagina selecteren"
      className="accent-jr-blue h-4 w-4"
      onChange={(e) => {
        const aan = e.currentTarget.checked
        document.querySelectorAll<HTMLInputElement>(`input[type="checkbox"][form="${formulier}"][name="${naam}"]`).forEach((c) => {
          c.checked = aan
        })
      }}
    />
  )
}
