-- Sync van de site naar het portaal (3 december 2026). Alleen toevoegen:
-- - per item de laatst gesynchroniseerde hash en wanneer;
-- - per item de oranje markering "uit de chat, wacht op akkoord": de
--   chatrevisie en sinds wanneer (leeg = geen markering);
-- - per revisie de herkomst: mens, chat of import;
-- - website_sync_runs: elke run met zijn aantallen.
-- Eén gerichte UPDATE: de revisies van de handmatige import (fase 0) krijgen
-- herkomst 'import'. Verder verandert er niets aan wat er staat.
CREATE TABLE "website_sync_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"trigger" text NOT NULL,
	"version" text,
	"ok" boolean DEFAULT true NOT NULL,
	"created" integer DEFAULT 0 NOT NULL,
	"changed" integer DEFAULT 0 NOT NULL,
	"alongside" integer DEFAULT 0 NOT NULL,
	"unchanged" integer DEFAULT 0 NOT NULL,
	"first_hash" integer DEFAULT 0 NOT NULL,
	"skipped" integer DEFAULT 0 NOT NULL,
	"errors" integer DEFAULT 0 NOT NULL,
	"messages" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "website_sync_runs_trigger" CHECK ("website_sync_runs"."trigger" IN ('deploy', 'cron', 'knop', 'handmatig'))
);
--> statement-breakpoint
ALTER TABLE "marketing_content_items" ADD COLUMN "chat_revision_id" uuid;--> statement-breakpoint
ALTER TABLE "marketing_content_items" ADD COLUMN "chat_pending_since" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "marketing_content_items" ADD COLUMN "sync_hash" text;--> statement-breakpoint
ALTER TABLE "marketing_content_items" ADD COLUMN "synced_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "marketing_content_revisions" ADD COLUMN "origin" text DEFAULT 'mens' NOT NULL;--> statement-breakpoint
CREATE INDEX "website_sync_runs_started_idx" ON "website_sync_runs" USING btree ("started_at");--> statement-breakpoint
ALTER TABLE "marketing_content_revisions" ADD CONSTRAINT "marketing_content_revision_origin" CHECK ("marketing_content_revisions"."origin" IN ('mens', 'chat', 'import'));--> statement-breakpoint
UPDATE "marketing_content_revisions" SET "origin" = 'import' WHERE "origin" = 'mens' AND "author_id" IS NOT NULL AND "change_note" = 'Ingelezen uit de bestanden van de website.';--> statement-breakpoint
ALTER TABLE "website_sync_runs" ENABLE ROW LEVEL SECURITY;
