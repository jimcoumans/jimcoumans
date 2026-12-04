ALTER TABLE "services" ADD COLUMN "counts_toward_status" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "status_discount" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "from_price_cents" integer;--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "moneybird_ledger_id" text;--> statement-breakpoint
ALTER TABLE "services" ADD CONSTRAINT "service_from_price_positive" CHECK ("services"."from_price_cents" IS NULL OR "services"."from_price_cents" > 0);--> statement-breakpoint
-- De producten van de voorstelgenerator in de catalogus, met de prijs die in de generator stond.
-- Bestaat een code al, dan blijft wat er staat: die prijs is dan bewust gekozen.
INSERT INTO "services" ("code", "name", "category", "department", "unit", "unit_price_cents") VALUES
  ('SU-BASIS', 'Basis set-up', 'Set-up', 'Marketing', 'project', 150000),
  ('SU-COOKIE', 'Cookietoestemming', 'Set-up', 'Marketing', 'project', 10000),
  ('SU-LP', 'Landingspagina bouwen', 'Set-up', 'Marketing', 'project', 50000),
  ('SU-SPEED', 'Snelheid herstellen', 'Set-up', 'Marketing', 'project', 75000),
  ('SU-REDIR', 'Redirects rechtzetten', 'Set-up', 'Marketing', 'project', 50000),
  ('SU-MAILAUTH', 'E-mailauthenticatie', 'Set-up', 'Marketing', 'project', 25000),
  ('SU-META', 'Set-up Meta Ads', 'Set-up', 'Marketing', 'project', 60000),
  ('SU-TIKTOK', 'Set-up TikTok Ads', 'Set-up', 'Marketing', 'project', 50000),
  ('SU-LINKEDIN', 'Set-up LinkedIn Ads', 'Set-up', 'Marketing', 'project', 50000),
  ('SU-GOOGLE', 'Set-up Google Ads', 'Set-up', 'Marketing', 'project', 100000),
  ('SU-EMAIL', 'Set-up e-mailmarketing', 'Set-up', 'Marketing', 'project', 50000),
  ('SU-CONT-PARTNER', 'Contentplan en briefing voor een contentpartner', 'Set-up', 'Marketing', 'project', 30000),
  ('SU-CALENDLY', 'Calendly koppelen', 'Set-up', 'Marketing', 'project', 25000),
  ('MP-BASIS', 'Marketing Fundamentals', 'Maandpakket', 'Marketing', 'month', 25000),
  ('MP-KANAAL', 'Kanaalbeheer', 'Maandpakket', 'Marketing', 'month', 50000),
  ('MP-CAMPAGNE', 'Extra campagne', 'Maandpakket', 'Marketing', 'month', 25000),
  ('MP-MAILING', 'Mailing per maand', 'Maandpakket', 'Marketing', 'month', 25000),
  ('MP-STAFFEL', 'Staffel advertentiebudget', 'Maandpakket', 'Marketing', 'month', 25000),
  ('LOS-MAILING', 'Campagnemailing', 'Losse opdrachten', 'Marketing', 'piece', 25000),
  ('LOS-CONTENTRONDE', 'Extra contentronde', 'Losse opdrachten', 'Marketing', 'piece', 50000),
  ('LOS-DRAAIDAG', 'Extra contentshoot', 'Losse opdrachten', 'Marketing', 'piece', 150000),
  ('LOS-LP', 'Landingspagina', 'Losse opdrachten', 'Marketing', 'piece', 50000),
  ('LOS-CAMPAGNE', 'Nieuwe campagne opzetten', 'Losse opdrachten', 'Marketing', 'piece', 25000)
ON CONFLICT ("code") DO NOTHING;