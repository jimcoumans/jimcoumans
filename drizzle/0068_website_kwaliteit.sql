CREATE TABLE "website_page_quality" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"page_id" uuid NOT NULL,
	"score" integer NOT NULL,
	"data" jsonb NOT NULL,
	"measured_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "website_page_quality_score_range" CHECK ("website_page_quality"."score" BETWEEN 0 AND 100)
);
--> statement-breakpoint
CREATE TABLE "website_page_spelling" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"page_id" uuid NOT NULL,
	"matches" jsonb NOT NULL,
	"count" integer NOT NULL,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL,
	"checked_by" uuid,
	CONSTRAINT "website_page_spelling_count_not_negative" CHECK ("website_page_spelling"."count" >= 0)
);
--> statement-breakpoint
ALTER TABLE "website_page_quality" ADD CONSTRAINT "website_page_quality_page_id_website_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."website_pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "website_page_spelling" ADD CONSTRAINT "website_page_spelling_page_id_website_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."website_pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "website_page_spelling" ADD CONSTRAINT "website_page_spelling_checked_by_users_id_fk" FOREIGN KEY ("checked_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "website_page_quality_page_idx" ON "website_page_quality" USING btree ("page_id","measured_at");--> statement-breakpoint
CREATE INDEX "website_page_spelling_page_idx" ON "website_page_spelling" USING btree ("page_id","checked_at");--> statement-breakpoint
ALTER TABLE "website_page_quality" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "website_page_spelling" ENABLE ROW LEVEL SECURITY;