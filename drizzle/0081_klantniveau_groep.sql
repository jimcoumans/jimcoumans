ALTER TABLE "organizations" ADD COLUMN "niveau_groep" uuid;--> statement-breakpoint
ALTER TABLE "organizations" ADD CONSTRAINT "organizations_niveau_groep_organizations_id_fk" FOREIGN KEY ("niveau_groep") REFERENCES "public"."organizations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "organizations_niveau_groep_idx" ON "organizations" USING btree ("niveau_groep");--> statement-breakpoint
ALTER TABLE "organizations" ADD CONSTRAINT "organization_groep_niet_zichzelf" CHECK ("organizations"."niveau_groep" IS NULL OR "organizations"."niveau_groep" <> "organizations"."id");--> statement-breakpoint
-- Voorstel voor de voordelen per niveau (december 2026). Alleen waar nog niets staat; aan te passen in Beheer → Klantniveaus.
UPDATE "klant_niveau_instellingen" SET "voordelen" = v.voordelen
FROM (VALUES
  ('black_label'::klant_niveau, ARRAY[
    'Je eigen portaal: budget, planning en resultaten altijd inzichtelijk',
    'Een vaste contactpersoon die je bedrijf kent',
    'Een eigen WhatsApp-groep met het team'
  ]),
  ('brons'::klant_niveau, ARRAY[
    'Alles van Black Label',
    'Elk jaar een evaluatie: wat werkte, wat niet, wat nu',
    'Een tegoed voor drukwerk, hosting of tools, geldig tot 31 december'
  ]),
  ('zilver'::klant_niveau, ARRAY[
    'Alles van Bronze',
    'Twee keer per jaar een strategiesessie',
    'Voorrang in de planning bij spoedwerk',
    'Een groter tegoed voor drukwerk, hosting of tools'
  ]),
  ('goud'::klant_niveau, ARRAY[
    'Alles van Silver',
    'Elk kwartaal een strategiesessie met de eigenaren',
    'Eén workshop per jaar voor je team, op een onderwerp naar keuze',
    'Als eerste nieuwe diensten en tools proberen'
  ]),
  ('blue'::klant_niveau, ARRAY[
    'Alles van Gold',
    'Blue blijf je, ook als je een jaar minder besteedt',
    'Een directe lijn met de eigenaren',
    'Elk jaar een strategiedag, bij jullie of bij ons'
  ])
) AS v(niveau, voordelen)
WHERE "klant_niveau_instellingen"."niveau" = v.niveau
  AND cardinality(coalesce("klant_niveau_instellingen"."voordelen", '{}')) = 0;
--> statement-breakpoint
-- De namen in het Engels (besluit december 2026), zoals op de factuur: Gold-Partner. Alleen waar de oude standaardnaam nog staat.
UPDATE "klant_niveau_instellingen" SET "naam" = CASE "naam" WHEN 'Brons' THEN 'Bronze' WHEN 'Zilver' THEN 'Silver' WHEN 'Goud' THEN 'Gold' END
WHERE "naam" IN ('Brons', 'Zilver', 'Goud');
