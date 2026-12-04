CREATE TABLE "incasso_wijzigingen" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"aan" boolean NOT NULL,
	"op" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "taak_kortingen" (
	"clickup_taak_id" text PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"titel" text NOT NULL,
	"aangemaakt_op" timestamp with time zone NOT NULL,
	"afgerond_op" date,
	"niveau" "klant_niveau",
	"niveau_naam" text,
	"partner_honderdsten" integer DEFAULT 0 NOT NULL,
	"incasso_honderdsten" integer DEFAULT 0 NOT NULL,
	"uurtarief_cents" integer,
	"minuten" integer,
	"bruto_cents" bigint NOT NULL,
	"partner_cents" bigint DEFAULT 0 NOT NULL,
	"incasso_cents" bigint DEFAULT 0 NOT NULL,
	"netto_cents" bigint NOT NULL,
	"vastgelegd_op" timestamp with time zone DEFAULT now() NOT NULL,
	"bijgewerkt_op" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "taak_korting_percentages" CHECK ("taak_kortingen"."partner_honderdsten" BETWEEN 0 AND 10000 AND "taak_kortingen"."incasso_honderdsten" BETWEEN 0 AND 10000),
	CONSTRAINT "taak_korting_som" CHECK ("taak_kortingen"."netto_cents" = "taak_kortingen"."bruto_cents" - "taak_kortingen"."partner_cents" - "taak_kortingen"."incasso_cents")
);
--> statement-breakpoint
ALTER TABLE "incasso_wijzigingen" ADD CONSTRAINT "incasso_wijzigingen_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "taak_kortingen" ADD CONSTRAINT "taak_kortingen_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "incasso_wijzigingen_organization_idx" ON "incasso_wijzigingen" USING btree ("organization_id","op");--> statement-breakpoint
CREATE INDEX "taak_kortingen_organization_idx" ON "taak_kortingen" USING btree ("organization_id","afgerond_op");--> statement-breakpoint
CREATE INDEX "taak_kortingen_afgerond_idx" ON "taak_kortingen" USING btree ("afgerond_op");--> statement-breakpoint
ALTER TABLE "taak_kortingen" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "incasso_wijzigingen" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
-- Wie nu al automatische incasso heeft, heeft dat vanaf nu: van eerder weten we niets.
INSERT INTO "incasso_wijzigingen" ("organization_id", "aan") SELECT "id", true FROM "organizations" WHERE "automatische_incasso";
