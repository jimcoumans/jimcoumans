CREATE TYPE "public"."moneybird_koppeling_wijze" AS ENUM('automatisch', 'handmatig');--> statement-breakpoint
CREATE TABLE "moneybird_koppelingen" (
	"moneybird_contact_id" text PRIMARY KEY NOT NULL,
	"organization_id" uuid,
	"wijze" "moneybird_koppeling_wijze",
	"gekoppeld_op" timestamp with time zone,
	"genegeerd_reden" text,
	"voorstel_organization_id" uuid,
	"voorstel_reden" text,
	"afgewezen" uuid[] DEFAULT ARRAY[]::uuid[] NOT NULL,
	"factuurnaam" text NOT NULL,
	"klantnummer" text,
	"kvk" text,
	"email" text,
	"adres" text,
	"postcode" text,
	"plaats" text,
	"omzet_jaar" integer,
	"omzet_cents" bigint DEFAULT 0 NOT NULL,
	"laatste_factuur_op" date,
	"eerste_factuur_op" date,
	"bijgewerkt_op" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "moneybird_koppeling_gekoppeld_of_genegeerd" CHECK ("moneybird_koppelingen"."organization_id" IS NULL OR "moneybird_koppelingen"."genegeerd_reden" IS NULL)
);
--> statement-breakpoint
ALTER TABLE "moneybird_koppelingen" ADD CONSTRAINT "moneybird_koppelingen_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "moneybird_koppelingen" ADD CONSTRAINT "moneybird_koppelingen_voorstel_organization_id_organizations_id_fk" FOREIGN KEY ("voorstel_organization_id") REFERENCES "public"."organizations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "moneybird_koppelingen_organization_idx" ON "moneybird_koppelingen" USING btree ("organization_id");--> statement-breakpoint
ALTER TABLE "moneybird_koppelingen" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
-- De koppelingen die er al waren, met de hand gelegd. De factuurnaam komt bij de eerste sync uit Moneybird.
INSERT INTO "moneybird_koppelingen" ("moneybird_contact_id", "organization_id", "wijze", "gekoppeld_op", "factuurnaam", "klantnummer")
SELECT "moneybird_contact_id", "id", 'handmatig', now(), "name", "customer_number"
FROM "organizations"
WHERE "moneybird_contact_id" IS NOT NULL
ON CONFLICT DO NOTHING;
