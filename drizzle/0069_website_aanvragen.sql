CREATE TYPE "public"."website_aanvraag_soort" AS ENUM('past_het', 'intelligence');--> statement-breakpoint
CREATE TYPE "public"."website_aanvraag_status" AS ENUM('nieuw', 'in_behandeling', 'afgehandeld', 'geen_match');--> statement-breakpoint
CREATE TABLE "website_aanvragen" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"soort" "website_aanvraag_soort" NOT NULL,
	"email" text NOT NULL,
	"sleutel_hash" text NOT NULL,
	"antwoorden" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"stap" integer DEFAULT 0 NOT NULL,
	"afgerond" boolean DEFAULT false NOT NULL,
	"afgerond_at" timestamp with time zone,
	"bron" text,
	"utm" jsonb,
	"deal_id" uuid,
	"status" "website_aanvraag_status" DEFAULT 'nieuw' NOT NULL,
	"notitie" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "website_aanvraag_email_format" CHECK ("website_aanvragen"."email" ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]{2,}$' AND length("website_aanvragen"."email") <= 254),
	CONSTRAINT "website_aanvraag_stap_valid" CHECK ("website_aanvragen"."stap" >= 0 AND "website_aanvragen"."stap" <= 1000),
	CONSTRAINT "website_aanvraag_afgerond_moment" CHECK ("website_aanvragen"."afgerond" = ("website_aanvragen"."afgerond_at" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "website_page_events" ADD COLUMN "practice_text" text;--> statement-breakpoint
ALTER TABLE "website_pages" ADD COLUMN "practice_text" text;--> statement-breakpoint
ALTER TABLE "website_pages" ADD COLUMN "practice_by" uuid;--> statement-breakpoint
ALTER TABLE "website_pages" ADD COLUMN "practice_updated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "website_aanvragen" ADD CONSTRAINT "website_aanvragen_deal_id_deals_id_fk" FOREIGN KEY ("deal_id") REFERENCES "public"."deals"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "website_aanvragen_created_idx" ON "website_aanvragen" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "website_aanvragen_email_idx" ON "website_aanvragen" USING btree ("email","soort","created_at");--> statement-breakpoint
ALTER TABLE "website_pages" ADD CONSTRAINT "website_pages_practice_by_users_id_fk" FOREIGN KEY ("practice_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "website_aanvragen" ENABLE ROW LEVEL SECURITY;