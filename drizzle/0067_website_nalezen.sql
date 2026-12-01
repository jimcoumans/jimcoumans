CREATE TYPE "public"."website_review_status" AS ENUM('te_lezen', 'gelezen', 'aanpassen', 'akkoord');--> statement-breakpoint
CREATE TABLE "website_page_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"page_id" uuid NOT NULL,
	"status" "website_review_status" NOT NULL,
	"notes" text,
	"user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "website_pages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"path" text NOT NULL,
	"title" text NOT NULL,
	"kind" text,
	"section" text,
	"status" "website_review_status" DEFAULT 'te_lezen' NOT NULL,
	"notes" text,
	"approved_by" uuid,
	"approved_at" timestamp with time zone,
	"last_seen_at" timestamp with time zone,
	"removed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "website_page_path_format" CHECK ("website_pages"."path" ~ '^/([^/[:space:]?#]+(/[^/[:space:]?#]+)*)?$'),
	CONSTRAINT "website_page_title_not_empty" CHECK (length(trim("website_pages"."title")) > 0),
	CONSTRAINT "website_page_akkoord_wie_wanneer" CHECK (("website_pages"."status" = 'akkoord' AND "website_pages"."approved_at" IS NOT NULL) OR ("website_pages"."status" <> 'akkoord' AND "website_pages"."approved_by" IS NULL AND "website_pages"."approved_at" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "website_page_events" ADD CONSTRAINT "website_page_events_page_id_website_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."website_pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "website_page_events" ADD CONSTRAINT "website_page_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "website_pages" ADD CONSTRAINT "website_pages_approved_by_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "website_page_events_page_idx" ON "website_page_events" USING btree ("page_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "website_pages_path_idx" ON "website_pages" USING btree ("path");--> statement-breakpoint
ALTER TABLE "website_pages" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "website_page_events" ENABLE ROW LEVEL SECURITY;