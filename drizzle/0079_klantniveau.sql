CREATE TYPE "public"."klant_niveau" AS ENUM('black_label', 'brons', 'zilver', 'goud', 'blue');--> statement-breakpoint
CREATE TYPE "public"."prijsafspraak_soort" AS ENUM('vaste_korting', 'vast_uurtarief');--> statement-breakpoint
CREATE TABLE "klant_niveaus" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"jaar" integer NOT NULL,
	"niveau" "klant_niveau" NOT NULL,
	"basis_omzet_cents" bigint NOT NULL,
	"totaal_omzet_cents" bigint NOT NULL,
	"berekend_op" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "klant_niveau_jaar_geldig" CHECK ("klant_niveaus"."jaar" BETWEEN 2018 AND 2100),
	CONSTRAINT "klant_niveau_omzet_geldig" CHECK ("klant_niveaus"."basis_omzet_cents" >= 0 AND "klant_niveaus"."totaal_omzet_cents" >= "klant_niveaus"."basis_omzet_cents")
);
--> statement-breakpoint
CREATE TABLE "prijsafspraken" (
	"organization_id" uuid PRIMARY KEY NOT NULL,
	"soort" "prijsafspraak_soort" NOT NULL,
	"korting_honderdsten" integer,
	"uurtarief_cents" integer,
	"reden" text NOT NULL,
	"geldig_tot" date,
	"updated_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prijsafspraak_reden_niet_leeg" CHECK (length(trim("prijsafspraken"."reden")) > 0),
	CONSTRAINT "prijsafspraak_compleet" CHECK (("prijsafspraken"."soort" = 'vaste_korting' AND "prijsafspraken"."korting_honderdsten" BETWEEN 1 AND 10000 AND "prijsafspraken"."uurtarief_cents" IS NULL)
        OR ("prijsafspraken"."soort" = 'vast_uurtarief' AND "prijsafspraken"."uurtarief_cents" > 0 AND "prijsafspraken"."korting_honderdsten" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "automatische_incasso" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "klant_niveaus" ADD CONSTRAINT "klant_niveaus_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prijsafspraken" ADD CONSTRAINT "prijsafspraken_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prijsafspraken" ADD CONSTRAINT "prijsafspraken_updated_by_user_id_users_id_fk" FOREIGN KEY ("updated_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "klant_niveaus_org_jaar_idx" ON "klant_niveaus" USING btree ("organization_id","jaar");--> statement-breakpoint
-- Net als elke tabel: dicht voor de Supabase-API, alleen de server leest hier.
ALTER TABLE "klant_niveaus" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "prijsafspraken" ENABLE ROW LEVEL SECURITY;
