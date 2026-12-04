ALTER TABLE "contacts" ADD COLUMN "is_eigenaar" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- Wie nu al "eigenaar", "owner" of "DGA" in zijn functie heeft staan, krijgt het vinkje meteen.
UPDATE "contacts" SET "is_eigenaar" = true WHERE "job_title" ~* '(eigena|owner|\mdga\M|grootaandeelhouder)';
