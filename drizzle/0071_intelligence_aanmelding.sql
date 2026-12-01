CREATE TYPE "public"."intelligence_status" AS ENUM('aangevraagd', 'actief', 'gestopt');--> statement-breakpoint
CREATE TABLE "portaal_uitnodigingen" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"organization_id" uuid NOT NULL,
	"aanvraag_id" uuid,
	"door_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "intelligence_status" "intelligence_status";--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "intelligence_sinds" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "website_aanvragen" ADD COLUMN "organization_id" uuid;--> statement-breakpoint
ALTER TABLE "portaal_uitnodigingen" ADD CONSTRAINT "portaal_uitnodigingen_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "portaal_uitnodigingen" ADD CONSTRAINT "portaal_uitnodigingen_aanvraag_id_website_aanvragen_id_fk" FOREIGN KEY ("aanvraag_id") REFERENCES "public"."website_aanvragen"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "portaal_uitnodigingen" ADD CONSTRAINT "portaal_uitnodigingen_door_user_id_users_id_fk" FOREIGN KEY ("door_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "portaal_uitnodigingen_email_idx" ON "portaal_uitnodigingen" USING btree ("email","created_at");--> statement-breakpoint
CREATE INDEX "portaal_uitnodigingen_org_idx" ON "portaal_uitnodigingen" USING btree ("organization_id");--> statement-breakpoint
ALTER TABLE "website_aanvragen" ADD CONSTRAINT "website_aanvragen_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "website_aanvragen_org_idx" ON "website_aanvragen" USING btree ("organization_id");--> statement-breakpoint
ALTER TABLE "organizations" ADD CONSTRAINT "organization_intelligence_compleet" CHECK (("organizations"."intelligence_status" IS NULL) = ("organizations"."intelligence_sinds" IS NULL));--> statement-breakpoint
ALTER TABLE "portaal_uitnodigingen" ENABLE ROW LEVEL SECURITY;
