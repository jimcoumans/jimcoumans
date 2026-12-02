-- Contentmodel, fase 0 (2 december 2026). Alleen toevoegen:
-- - nieuwe soorten in mkt_content_kind, met dezelfde sleutels als de site;
-- - een taal per item en per revisie (nl, li, de, en). Bestaande content en
--   revisies krijgen nl. Een vertaling is een eigen item dat naar zijn nl-bron
--   wijst en onthoudt op welke nl-revisie hij gebaseerd is;
-- - het pad op de site per item;
-- - relaties tussen content (tool bij dienst, case bij branche, ...).
-- Geen UPDATE, geen DELETE: niets wat er staat verandert.
CREATE TYPE "public"."mkt_language" AS ENUM('nl', 'li', 'de', 'en');--> statement-breakpoint
ALTER TYPE "public"."mkt_content_kind" ADD VALUE IF NOT EXISTS 'pagina';--> statement-breakpoint
ALTER TYPE "public"."mkt_content_kind" ADD VALUE IF NOT EXISTS 'dienst';--> statement-breakpoint
ALTER TYPE "public"."mkt_content_kind" ADD VALUE IF NOT EXISTS 'microdienst';--> statement-breakpoint
ALTER TYPE "public"."mkt_content_kind" ADD VALUE IF NOT EXISTS 'kennisbank';--> statement-breakpoint
ALTER TYPE "public"."mkt_content_kind" ADD VALUE IF NOT EXISTS 'branche';--> statement-breakpoint
ALTER TYPE "public"."mkt_content_kind" ADD VALUE IF NOT EXISTS 'tool';--> statement-breakpoint
ALTER TYPE "public"."mkt_content_kind" ADD VALUE IF NOT EXISTS 'klant';--> statement-breakpoint
ALTER TYPE "public"."mkt_content_kind" ADD VALUE IF NOT EXISTS 'teamlid';--> statement-breakpoint
ALTER TYPE "public"."mkt_content_kind" ADD VALUE IF NOT EXISTS 'event';--> statement-breakpoint
ALTER TYPE "public"."mkt_content_kind" ADD VALUE IF NOT EXISTS 'accreditatie';--> statement-breakpoint
ALTER TYPE "public"."mkt_content_kind" ADD VALUE IF NOT EXISTS 'partner';--> statement-breakpoint
ALTER TYPE "public"."mkt_content_kind" ADD VALUE IF NOT EXISTS 'nieuws';--> statement-breakpoint
CREATE TABLE "marketing_content_relations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"content_item_id" uuid NOT NULL,
	"relation" text NOT NULL,
	"target_ref" text NOT NULL,
	"target_item_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "marketing_content_relation_kind" CHECK ("marketing_content_relations"."relation" IN ('diensten', 'branches', 'tools', 'teamleden', 'cases')),
	CONSTRAINT "marketing_content_relation_ref_not_empty" CHECK (length(trim("marketing_content_relations"."target_ref")) > 0)
);
--> statement-breakpoint
ALTER TABLE "marketing_content_items" ADD COLUMN "language" "mkt_language" DEFAULT 'nl' NOT NULL;--> statement-breakpoint
ALTER TABLE "marketing_content_items" ADD COLUMN "translation_of_id" uuid;--> statement-breakpoint
ALTER TABLE "marketing_content_items" ADD COLUMN "source_revision_id" uuid;--> statement-breakpoint
ALTER TABLE "marketing_content_items" ADD COLUMN "path" text;--> statement-breakpoint
ALTER TABLE "marketing_content_revisions" ADD COLUMN "language" "mkt_language" DEFAULT 'nl' NOT NULL;--> statement-breakpoint
ALTER TABLE "marketing_content_revisions" ADD COLUMN "source_revision_id" uuid;--> statement-breakpoint
ALTER TABLE "marketing_content_relations" ADD CONSTRAINT "marketing_content_relations_content_item_id_marketing_content_items_id_fk" FOREIGN KEY ("content_item_id") REFERENCES "public"."marketing_content_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketing_content_relations" ADD CONSTRAINT "marketing_content_relations_target_item_id_marketing_content_items_id_fk" FOREIGN KEY ("target_item_id") REFERENCES "public"."marketing_content_items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "marketing_content_relations_idx" ON "marketing_content_relations" USING btree ("content_item_id","relation","target_ref");--> statement-breakpoint
CREATE INDEX "marketing_content_relations_target_idx" ON "marketing_content_relations" USING btree ("target_item_id");--> statement-breakpoint
ALTER TABLE "marketing_content_items" ADD CONSTRAINT "marketing_content_items_translation_of_id_marketing_content_items_id_fk" FOREIGN KEY ("translation_of_id") REFERENCES "public"."marketing_content_items"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "marketing_content_items_path_idx" ON "marketing_content_items" USING btree ("path");--> statement-breakpoint
CREATE UNIQUE INDEX "marketing_content_translation_idx" ON "marketing_content_items" USING btree ("translation_of_id","language") WHERE "marketing_content_items"."translation_of_id" IS NOT NULL AND "marketing_content_items"."workflow_status" <> 'archived';--> statement-breakpoint
CREATE UNIQUE INDEX "marketing_content_kind_slug_idx" ON "marketing_content_items" USING btree ("content_kind","slug") WHERE "marketing_content_items"."language" = 'nl' AND "marketing_content_items"."path" IS NOT NULL AND "marketing_content_items"."workflow_status" <> 'archived';--> statement-breakpoint
ALTER TABLE "marketing_content_items" ADD CONSTRAINT "marketing_content_language_source" CHECK (("marketing_content_items"."language" = 'nl') = ("marketing_content_items"."translation_of_id" IS NULL));--> statement-breakpoint
ALTER TABLE "marketing_content_items" ADD CONSTRAINT "marketing_content_path_format" CHECK ("marketing_content_items"."path" IS NULL OR "marketing_content_items"."path" ~ '^/[^[:space:]]*$');--> statement-breakpoint
ALTER TABLE "marketing_content_items" ADD CONSTRAINT "marketing_content_path_slug" CHECK ("marketing_content_items"."path" IS NULL OR "marketing_content_items"."slug" IS NOT NULL);--> statement-breakpoint
ALTER TABLE "marketing_content_relations" ENABLE ROW LEVEL SECURITY;