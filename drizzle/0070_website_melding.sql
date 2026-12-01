CREATE TYPE "public"."website_melding_kleur" AS ENUM('blauw', 'rood', 'oranje', 'paars', 'groen', 'zwart');--> statement-breakpoint
CREATE TABLE "website_melding_soorten" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sleutel" text NOT NULL,
	"naam" text NOT NULL,
	"label" text,
	"kleur" "website_melding_kleur" NOT NULL,
	"max_tekens" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "website_melding_soort_sleutel_format" CHECK ("website_melding_soorten"."sleutel" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length("website_melding_soorten"."sleutel") <= 40),
	CONSTRAINT "website_melding_soort_naam_not_empty" CHECK (length(trim("website_melding_soorten"."naam")) > 0),
	CONSTRAINT "website_melding_soort_label_geldig" CHECK ("website_melding_soorten"."label" IS NULL OR (length(trim("website_melding_soorten"."label")) > 0 AND length("website_melding_soorten"."label") <= 20)),
	CONSTRAINT "website_melding_soort_max_tekens" CHECK ("website_melding_soorten"."max_tekens" >= 1 AND "website_melding_soorten"."max_tekens" <= 120 AND ("website_melding_soorten"."label" IS NULL OR "website_melding_soorten"."max_tekens" <= 45))
);
--> statement-breakpoint
CREATE TABLE "website_meldingen" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"soort_id" uuid NOT NULL,
	"label" text,
	"tekst" text NOT NULL,
	"href" text,
	"aan" boolean DEFAULT false NOT NULL,
	"tonen_vanaf" timestamp with time zone,
	"tonen_tot" timestamp with time zone,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "website_melding_tekst_geldig" CHECK (length(trim("website_meldingen"."tekst")) > 0 AND length("website_meldingen"."tekst") <= 120),
	CONSTRAINT "website_melding_label_geldig" CHECK ("website_meldingen"."label" IS NULL OR (length(trim("website_meldingen"."label")) > 0 AND length("website_meldingen"."label") <= 20)),
	CONSTRAINT "website_melding_href_geldig" CHECK ("website_meldingen"."href" IS NULL OR (length("website_meldingen"."href") <= 500 AND "website_meldingen"."href" ~ '^(/([^/[:space:]][^[:space:]]*)?|https?://[^[:space:]]+)$')),
	CONSTRAINT "website_melding_tonen_volgorde" CHECK ("website_meldingen"."tonen_vanaf" IS NULL OR "website_meldingen"."tonen_tot" IS NULL OR "website_meldingen"."tonen_tot" > "website_meldingen"."tonen_vanaf")
);
--> statement-breakpoint
ALTER TABLE "website_meldingen" ADD CONSTRAINT "website_meldingen_soort_id_website_melding_soorten_id_fk" FOREIGN KEY ("soort_id") REFERENCES "public"."website_melding_soorten"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "website_meldingen" ADD CONSTRAINT "website_meldingen_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "website_meldingen" ADD CONSTRAINT "website_meldingen_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "website_melding_soorten_sleutel_idx" ON "website_melding_soorten" USING btree ("sleutel");--> statement-breakpoint
CREATE UNIQUE INDEX "website_meldingen_een_aan_idx" ON "website_meldingen" USING btree ("aan") WHERE "website_meldingen"."aan";--> statement-breakpoint
CREATE INDEX "website_meldingen_soort_idx" ON "website_meldingen" USING btree ("soort_id");--> statement-breakpoint
ALTER TABLE "website_melding_soorten" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "website_meldingen" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
INSERT INTO "website_melding_soorten" ("sleutel", "naam", "label", "kleur", "max_tekens") VALUES
	('commercieel', 'Commercieel', 'Nieuw', 'blauw', 45),
	('alert', 'Alert', 'Let op', 'rood', 45),
	('melding', 'Melding', NULL, 'zwart', 120)
ON CONFLICT ("sleutel") DO NOTHING;
