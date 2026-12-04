CREATE TABLE "klant_niveau_instellingen" (
	"niveau" "klant_niveau" PRIMARY KEY NOT NULL,
	"naam" text NOT NULL,
	"vanaf_cents" bigint NOT NULL,
	"korting_honderdsten" integer NOT NULL,
	"voordelen" text[] DEFAULT ARRAY[]::text[] NOT NULL,
	"updated_by_user_id" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "klant_niveau_instelling_naam" CHECK (length(trim("klant_niveau_instellingen"."naam")) > 0),
	CONSTRAINT "klant_niveau_instelling_vanaf" CHECK ("klant_niveau_instellingen"."vanaf_cents" >= 0),
	CONSTRAINT "klant_niveau_instelling_korting" CHECK ("klant_niveau_instellingen"."korting_honderdsten" BETWEEN 0 AND 10000)
);
--> statement-breakpoint
CREATE TABLE "klant_omzet" (
	"organization_id" uuid NOT NULL,
	"jaar" integer NOT NULL,
	"omzet_cents" bigint NOT NULL,
	"bijgewerkt_op" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "klant_omzet_organization_id_jaar_pk" PRIMARY KEY("organization_id","jaar")
);
--> statement-breakpoint
ALTER TABLE "klant_niveaus" ADD COLUMN "handmatig" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "klant_niveaus" ADD COLUMN "reden" text;--> statement-breakpoint
ALTER TABLE "klant_niveau_instellingen" ADD CONSTRAINT "klant_niveau_instellingen_updated_by_user_id_users_id_fk" FOREIGN KEY ("updated_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "klant_omzet" ADD CONSTRAINT "klant_omzet_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "klant_niveaus" ADD CONSTRAINT "klant_niveau_handmatig_reden" CHECK (NOT "klant_niveaus"."handmatig" OR length(trim(coalesce("klant_niveaus"."reden", ''))) > 0);--> statement-breakpoint
-- De standaardniveaus (besluit december 2026). Aan te passen in Beheer → Klantniveaus.
INSERT INTO "klant_niveau_instellingen" ("niveau", "naam", "vanaf_cents", "korting_honderdsten") VALUES
  ('black_label', 'Black Label', 0, 0),
  ('brons', 'Bronze', 1000000, 200),
  ('zilver', 'Silver', 2500000, 500),
  ('goud', 'Gold', 7500000, 800),
  ('blue', 'Blue', 100000000, 1400)
ON CONFLICT ("niveau") DO NOTHING;--> statement-breakpoint
ALTER TABLE "klant_niveau_instellingen" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "klant_omzet" ENABLE ROW LEVEL SECURITY;
