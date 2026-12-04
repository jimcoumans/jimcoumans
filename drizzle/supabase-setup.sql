-- ============================================================================
--  James Robinson Wallet — alle tabellen in één keer
--
--  Plak dit in de SQL-editor van Supabase en druk op Run. Daarna staan alle
--  tabellen, indexen en controleregels klaar.
--
--  Je mag dit bestand zo vaak draaien als je wilt: wat er al staat wordt
--  overgeslagen.
--
--  Dit bestand wordt gemaakt door `npm run db:bundel` uit de migraties in
--  ./drizzle. Bewerk het niet met de hand: de volgende keer wordt het
--  overschreven en is je wijziging weg terwijl de database hem nog wel heeft.
--  Een nieuwe migratie erbij? Draai het script opnieuw.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Boekhouding: welke migraties zijn er gedraaid
-- ---------------------------------------------------------------------------

CREATE SCHEMA IF NOT EXISTS "drizzle";

CREATE TABLE IF NOT EXISTS "drizzle"."__drizzle_migrations" (
  id SERIAL PRIMARY KEY,
  hash text NOT NULL,
  created_at bigint
);

-- ---------------------------------------------------------------------------
-- 0000_init
-- ---------------------------------------------------------------------------

DO $jr_0000_init$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = '738c7be8bd171dd1ee2c06df8387f94eb945b08891421400b29b127a3aa95cac') THEN
    RAISE NOTICE 'Overgeslagen: 0000_init stond er al.';
  ELSE
    CREATE TYPE "public"."entry_kind" AS ENUM('topup', 'spend', 'correction');

    CREATE TYPE "public"."entry_source" AS ENUM('clickup', 'manual', 'invoice');

    CREATE TYPE "public"."invoice_status" AS ENUM('draft', 'open', 'paid', 'overdue', 'credited');

    CREATE TYPE "public"."sync_status" AS ENUM('running', 'success', 'failed');

    CREATE TYPE "public"."user_role" AS ENUM('client', 'staff', 'admin');

    CREATE TYPE "public"."wallet_status" AS ENUM('active', 'paused', 'closed');

    CREATE TABLE "invoices" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"organization_id" uuid NOT NULL,
    	"number" text NOT NULL,
    	"description" text,
    	"amount_excl_vat_cents" integer NOT NULL,
    	"vat_cents" integer DEFAULT 0 NOT NULL,
    	"status" "invoice_status" DEFAULT 'open' NOT NULL,
    	"issued_on" timestamp with time zone NOT NULL,
    	"due_on" timestamp with time zone,
    	"paid_on" timestamp with time zone,
    	"moneybird_id" text,
    	"pdf_url" text,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL
    );


    CREATE TABLE "ledger_entries" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"wallet_id" uuid NOT NULL,
    	"kind" "entry_kind" NOT NULL,
    	"amount_cents" integer NOT NULL,
    	"description" text NOT NULL,
    	"detail" text,
    	"category" text,
    	"booked_on" timestamp with time zone NOT NULL,
    	"source" "entry_source" DEFAULT 'manual' NOT NULL,
    	"source_ref" text,
    	"invoice_id" uuid,
    	"reverses_entry_id" uuid,
    	"created_by_user_id" uuid,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	CONSTRAINT "amount_not_zero" CHECK ("ledger_entries"."amount_cents" <> 0),
    	CONSTRAINT "sign_matches_kind" CHECK (("ledger_entries"."kind" = 'topup' AND "ledger_entries"."amount_cents" > 0)
           OR ("ledger_entries"."kind" = 'spend' AND "ledger_entries"."amount_cents" < 0)
           OR ("ledger_entries"."kind" = 'correction')),
    	CONSTRAINT "only_corrections_reverse" CHECK (("ledger_entries"."reverses_entry_id" IS NULL) OR ("ledger_entries"."kind" = 'correction'))
    );


    CREATE TABLE "login_tokens" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"token_hash" text NOT NULL,
    	"email" text NOT NULL,
    	"expires_at" timestamp with time zone NOT NULL,
    	"consumed_at" timestamp with time zone,
    	"requested_ip" text,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL
    );


    CREATE TABLE "organizations" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"slug" text NOT NULL,
    	"name" text NOT NULL,
    	"clickup_company_id" text,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	"archived_at" timestamp with time zone
    );


    CREATE TABLE "sync_runs" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"source" text DEFAULT 'clickup' NOT NULL,
    	"status" "sync_status" DEFAULT 'running' NOT NULL,
    	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
    	"finished_at" timestamp with time zone,
    	"organizations_seen" integer DEFAULT 0 NOT NULL,
    	"wallets_seen" integer DEFAULT 0 NOT NULL,
    	"entries_created" integer DEFAULT 0 NOT NULL,
    	"entries_skipped" integer DEFAULT 0 NOT NULL,
    	"notes" text
    );


    CREATE TABLE "users" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"email" text NOT NULL,
    	"name" text,
    	"role" "user_role" DEFAULT 'client' NOT NULL,
    	"organization_id" uuid,
    	"last_login_at" timestamp with time zone,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	"disabled_at" timestamp with time zone,
    	CONSTRAINT "client_needs_org" CHECK (("users"."role" <> 'client') OR ("users"."organization_id" IS NOT NULL))
    );


    CREATE TABLE "wallets" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"organization_id" uuid NOT NULL,
    	"name" text NOT NULL,
    	"clickup_subscription_id" text,
    	"status" "wallet_status" DEFAULT 'active' NOT NULL,
    	"low_balance_threshold_cents" integer,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	"closed_at" timestamp with time zone
    );


    ALTER TABLE "invoices" ADD CONSTRAINT "invoices_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_wallet_id_wallets_id_fk" FOREIGN KEY ("wallet_id") REFERENCES "public"."wallets"("id") ON DELETE restrict ON UPDATE no action;

    ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "users" ADD CONSTRAINT "users_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "wallets" ADD CONSTRAINT "wallets_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;

    CREATE INDEX "invoices_org_idx" ON "invoices" USING btree ("organization_id");

    CREATE UNIQUE INDEX "invoices_org_number_idx" ON "invoices" USING btree ("organization_id","number");

    CREATE UNIQUE INDEX "invoices_moneybird_idx" ON "invoices" USING btree ("moneybird_id");

    CREATE INDEX "ledger_wallet_booked_idx" ON "ledger_entries" USING btree ("wallet_id","booked_on");

    CREATE INDEX "ledger_kind_idx" ON "ledger_entries" USING btree ("kind");

    CREATE UNIQUE INDEX "ledger_source_ref_idx" ON "ledger_entries" USING btree ("source","source_ref");

    CREATE UNIQUE INDEX "login_tokens_hash_idx" ON "login_tokens" USING btree ("token_hash");

    CREATE INDEX "login_tokens_email_idx" ON "login_tokens" USING btree ("email");

    CREATE UNIQUE INDEX "organizations_slug_idx" ON "organizations" USING btree ("slug");

    CREATE UNIQUE INDEX "organizations_clickup_idx" ON "organizations" USING btree ("clickup_company_id");

    CREATE INDEX "sync_runs_started_idx" ON "sync_runs" USING btree ("started_at");

    CREATE UNIQUE INDEX "users_email_idx" ON "users" USING btree ("email");

    CREATE INDEX "users_org_idx" ON "users" USING btree ("organization_id");

    CREATE INDEX "wallets_org_idx" ON "wallets" USING btree ("organization_id");

    CREATE UNIQUE INDEX "wallets_clickup_idx" ON "wallets" USING btree ("clickup_subscription_id");

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('738c7be8bd171dd1ee2c06df8387f94eb945b08891421400b29b127a3aa95cac', 1788622970348);
    RAISE NOTICE 'Toegepast: 0000_init.';
  END IF;
END $jr_0000_init$;

-- ---------------------------------------------------------------------------
-- 0001_diensten_en_boekingen
-- ---------------------------------------------------------------------------

DO $jr_0001_diensten_en_boekingen$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = '74272e4c1d0a4e1228a79f03cd08f178e0edc0a1afab34b7ee6bd1fa4949254c') THEN
    RAISE NOTICE 'Overgeslagen: 0001_diensten_en_boekingen stond er al.';
  ELSE
    CREATE TYPE "public"."service_unit" AS ENUM('piece', 'hour', 'month', 'project');

    CREATE TABLE "services" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"code" text,
    	"name" text NOT NULL,
    	"description" text,
    	"category" text,
    	"department" text,
    	"unit" "service_unit" DEFAULT 'piece' NOT NULL,
    	"unit_price_cents" integer NOT NULL,
    	"cost_price_cents" integer,
    	"estimated_minutes" integer,
    	"notes" text,
    	"active" boolean DEFAULT true NOT NULL,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
    	CONSTRAINT "service_price_positive" CHECK ("services"."unit_price_cents" > 0),
    	CONSTRAINT "service_cost_not_negative" CHECK ("services"."cost_price_cents" IS NULL OR "services"."cost_price_cents" >= 0)
    );


    ALTER TABLE "ledger_entries" ADD COLUMN "service_id" uuid;

    ALTER TABLE "ledger_entries" ADD COLUMN "quantity_hundredths" integer;

    ALTER TABLE "ledger_entries" ADD COLUMN "unit_price_cents" integer;

    ALTER TABLE "ledger_entries" ADD COLUMN "delivered_by_user_id" uuid;

    CREATE INDEX "services_name_idx" ON "services" USING btree ("name");

    CREATE UNIQUE INDEX "services_code_idx" ON "services" USING btree ("code");

    CREATE INDEX "services_active_idx" ON "services" USING btree ("active");

    ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_service_id_services_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."services"("id") ON DELETE restrict ON UPDATE no action;

    ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_delivered_by_user_id_users_id_fk" FOREIGN KEY ("delivered_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;

    CREATE INDEX "ledger_service_idx" ON "ledger_entries" USING btree ("service_id");

    CREATE INDEX "ledger_delivered_by_idx" ON "ledger_entries" USING btree ("delivered_by_user_id");

    CREATE INDEX "ledger_booked_on_idx" ON "ledger_entries" USING btree ("booked_on");

    ALTER TABLE "ledger_entries" ADD CONSTRAINT "quantity_positive" CHECK ("ledger_entries"."quantity_hundredths" IS NULL OR "ledger_entries"."quantity_hundredths" > 0);

    ALTER TABLE "ledger_entries" ADD CONSTRAINT "service_needs_quantity_and_price" CHECK (("ledger_entries"."service_id" IS NULL)
           OR ("ledger_entries"."quantity_hundredths" IS NOT NULL AND "ledger_entries"."unit_price_cents" IS NOT NULL));

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('74272e4c1d0a4e1228a79f03cd08f178e0edc0a1afab34b7ee6bd1fa4949254c', 1788789672491);
    RAISE NOTICE 'Toegepast: 0001_diensten_en_boekingen.';
  END IF;
END $jr_0001_diensten_en_boekingen$;

-- ---------------------------------------------------------------------------
-- 0002_kostprijs_op_boeking
-- ---------------------------------------------------------------------------

DO $jr_0002_kostprijs_op_boeking$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = 'b80a545f154e3f5eb2c93a02102d400d436a711ac764389c4f9c9fd58addb11c') THEN
    RAISE NOTICE 'Overgeslagen: 0002_kostprijs_op_boeking stond er al.';
  ELSE
    ALTER TABLE "ledger_entries" ADD COLUMN "unit_cost_cents" integer;

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('b80a545f154e3f5eb2c93a02102d400d436a711ac764389c4f9c9fd58addb11c', 1788789944844);
    RAISE NOTICE 'Toegepast: 0002_kostprijs_op_boeking.';
  END IF;
END $jr_0002_kostprijs_op_boeking$;

-- ---------------------------------------------------------------------------
-- 0003_abonnementen
-- ---------------------------------------------------------------------------

DO $jr_0003_abonnementen$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = '6167b6a9f0315965d0c5e1b1547254db9f7812ddcf31635476bcfa4b9bbf1d63') THEN
    RAISE NOTICE 'Overgeslagen: 0003_abonnementen stond er al.';
  ELSE
    CREATE TYPE "public"."subscription_status" AS ENUM('active', 'paused', 'ended');

    CREATE TABLE "subscriptions" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"organization_id" uuid NOT NULL,
    	"wallet_id" uuid NOT NULL,
    	"name" text NOT NULL,
    	"description" text,
    	"amount_excl_vat_cents" integer NOT NULL,
    	"vat_rate_percent" integer DEFAULT 21 NOT NULL,
    	"status" "subscription_status" DEFAULT 'active' NOT NULL,
    	"billing_day" integer DEFAULT 2 NOT NULL,
    	"started_on" timestamp with time zone NOT NULL,
    	"ends_on" timestamp with time zone,
    	"service_id" uuid,
    	"clickup_task_id" text,
    	"notes" text,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
    	CONSTRAINT "subscription_amount_positive" CHECK ("subscriptions"."amount_excl_vat_cents" > 0),
    	CONSTRAINT "subscription_billing_day_valid" CHECK ("subscriptions"."billing_day" >= 1 AND "subscriptions"."billing_day" <= 28),
    	CONSTRAINT "subscription_vat_valid" CHECK ("subscriptions"."vat_rate_percent" >= 0 AND "subscriptions"."vat_rate_percent" <= 100),
    	CONSTRAINT "subscription_ends_after_start" CHECK ("subscriptions"."ends_on" IS NULL OR "subscriptions"."ends_on" >= "subscriptions"."started_on")
    );


    ALTER TABLE "invoices" ADD COLUMN "subscription_id" uuid;

    ALTER TABLE "invoices" ADD COLUMN "period" text;

    ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_wallet_id_wallets_id_fk" FOREIGN KEY ("wallet_id") REFERENCES "public"."wallets"("id") ON DELETE restrict ON UPDATE no action;

    ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_service_id_services_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."services"("id") ON DELETE set null ON UPDATE no action;

    CREATE INDEX "subscriptions_org_idx" ON "subscriptions" USING btree ("organization_id");

    CREATE INDEX "subscriptions_wallet_idx" ON "subscriptions" USING btree ("wallet_id");

    CREATE INDEX "subscriptions_status_idx" ON "subscriptions" USING btree ("status");

    CREATE UNIQUE INDEX "subscriptions_clickup_idx" ON "subscriptions" USING btree ("clickup_task_id");

    ALTER TABLE "invoices" ADD CONSTRAINT "invoices_subscription_id_subscriptions_id_fk" FOREIGN KEY ("subscription_id") REFERENCES "public"."subscriptions"("id") ON DELETE set null ON UPDATE no action;

    CREATE UNIQUE INDEX "invoices_subscription_period_idx" ON "invoices" USING btree ("subscription_id","period");

    CREATE INDEX "invoices_subscription_idx" ON "invoices" USING btree ("subscription_id");

    ALTER TABLE "invoices" ADD CONSTRAINT "subscription_needs_period" CHECK (("invoices"."subscription_id" IS NULL) = ("invoices"."period" IS NULL));

    ALTER TABLE "invoices" ADD CONSTRAINT "period_format" CHECK ("invoices"."period" IS NULL OR "invoices"."period" ~ '^[0-9]{4}-[0-9]{2}$');

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('6167b6a9f0315965d0c5e1b1547254db9f7812ddcf31635476bcfa4b9bbf1d63', 1788793164674);
    RAISE NOTICE 'Toegepast: 0003_abonnementen.';
  END IF;
END $jr_0003_abonnementen$;

-- ---------------------------------------------------------------------------
-- 0004_abonnement_niet_verwijderbaar
-- ---------------------------------------------------------------------------

DO $jr_0004_abonnement_niet_verwijderbaar$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = 'd3ea417bd20032654be3f6f62a76acc4ef575fd8e4a53896194340a2d8c2402c') THEN
    RAISE NOTICE 'Overgeslagen: 0004_abonnement_niet_verwijderbaar stond er al.';
  ELSE
    ALTER TABLE "invoices" DROP CONSTRAINT "invoices_subscription_id_subscriptions_id_fk";


    ALTER TABLE "invoices" ADD CONSTRAINT "invoices_subscription_id_subscriptions_id_fk" FOREIGN KEY ("subscription_id") REFERENCES "public"."subscriptions"("id") ON DELETE restrict ON UPDATE no action;

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('d3ea417bd20032654be3f6f62a76acc4ef575fd8e4a53896194340a2d8c2402c', 1788793796466);
    RAISE NOTICE 'Toegepast: 0004_abonnement_niet_verwijderbaar.';
  END IF;
END $jr_0004_abonnement_niet_verwijderbaar$;

-- ---------------------------------------------------------------------------
-- 0005_crm
-- ---------------------------------------------------------------------------

DO $jr_0005_crm$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = 'c4170edac62b10a7df4d213096081ef62b2484277495ba230e6115be5dde678f') THEN
    RAISE NOTICE 'Overgeslagen: 0005_crm stond er al.';
  ELSE
    CREATE TYPE "public"."account_owner" AS ENUM('client', 'agency', 'shared');

    CREATE TYPE "public"."organization_status" AS ENUM('prospect', 'client', 'former');

    CREATE TYPE "public"."partner_type" AS ENUM('photographer', 'videographer', 'printer', 'developer', 'copywriter', 'translator', 'designer', 'other');

    CREATE TABLE "accounts" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"organization_id" uuid NOT NULL,
    	"name" text NOT NULL,
    	"system" text,
    	"url" text,
    	"login_hint" text,
    	"owner" "account_owner" DEFAULT 'client' NOT NULL,
    	"vault_reference" text,
    	"has_mfa" boolean DEFAULT false NOT NULL,
    	"mfa_notes" text,
    	"notes" text,
    	"active" boolean DEFAULT true NOT NULL,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
    );


    CREATE TABLE "contacts" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"organization_id" uuid NOT NULL,
    	"name" text NOT NULL,
    	"job_title" text,
    	"email" text,
    	"phone" text,
    	"mobile" text,
    	"linkedin_url" text,
    	"is_primary" boolean DEFAULT false NOT NULL,
    	"receives_invoices" boolean DEFAULT false NOT NULL,
    	"user_id" uuid,
    	"notes" text,
    	"active" boolean DEFAULT true NOT NULL,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
    );


    CREATE TABLE "organization_partners" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"organization_id" uuid NOT NULL,
    	"partner_id" uuid NOT NULL,
    	"role" text NOT NULL,
    	"custom_hourly_rate_cents" integer,
    	"since" timestamp with time zone,
    	"notes" text,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	CONSTRAINT "org_partner_rate_positive" CHECK ("organization_partners"."custom_hourly_rate_cents" IS NULL OR "organization_partners"."custom_hourly_rate_cents" > 0)
    );


    CREATE TABLE "partners" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"name" text NOT NULL,
    	"type" "partner_type" DEFAULT 'other' NOT NULL,
    	"contact_name" text,
    	"email" text,
    	"phone" text,
    	"website" text,
    	"kvk_number" text,
    	"vat_number" text,
    	"hourly_rate_cents" integer,
    	"day_rate_cents" integer,
    	"payment_term_days" integer,
    	"agreement_notes" text,
    	"notes" text,
    	"active" boolean DEFAULT true NOT NULL,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
    	CONSTRAINT "partner_hourly_positive" CHECK ("partners"."hourly_rate_cents" IS NULL OR "partners"."hourly_rate_cents" > 0),
    	CONSTRAINT "partner_day_positive" CHECK ("partners"."day_rate_cents" IS NULL OR "partners"."day_rate_cents" > 0),
    	CONSTRAINT "partner_term_positive" CHECK ("partners"."payment_term_days" IS NULL OR "partners"."payment_term_days" > 0)
    );


    ALTER TABLE "organizations" ADD COLUMN "status" "organization_status" DEFAULT 'client' NOT NULL;

    ALTER TABLE "organizations" ADD COLUMN "industry" text;

    ALTER TABLE "organizations" ADD COLUMN "kvk_number" text;

    ALTER TABLE "organizations" ADD COLUMN "vat_number" text;

    ALTER TABLE "organizations" ADD COLUMN "website" text;

    ALTER TABLE "organizations" ADD COLUMN "phone" text;

    ALTER TABLE "organizations" ADD COLUMN "email" text;

    ALTER TABLE "organizations" ADD COLUMN "address_line" text;

    ALTER TABLE "organizations" ADD COLUMN "postal_code" text;

    ALTER TABLE "organizations" ADD COLUMN "city" text;

    ALTER TABLE "organizations" ADD COLUMN "country" text DEFAULT 'Nederland' NOT NULL;

    ALTER TABLE "organizations" ADD COLUMN "client_since" timestamp with time zone;

    ALTER TABLE "organizations" ADD COLUMN "notes" text;

    ALTER TABLE "organizations" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;

    ALTER TABLE "accounts" ADD CONSTRAINT "accounts_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "contacts" ADD CONSTRAINT "contacts_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "contacts" ADD CONSTRAINT "contacts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "organization_partners" ADD CONSTRAINT "organization_partners_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "organization_partners" ADD CONSTRAINT "organization_partners_partner_id_partners_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id") ON DELETE cascade ON UPDATE no action;

    CREATE INDEX "accounts_org_idx" ON "accounts" USING btree ("organization_id");

    CREATE INDEX "accounts_system_idx" ON "accounts" USING btree ("system");

    CREATE INDEX "contacts_org_idx" ON "contacts" USING btree ("organization_id");

    CREATE INDEX "contacts_name_idx" ON "contacts" USING btree ("name");

    CREATE UNIQUE INDEX "contacts_user_idx" ON "contacts" USING btree ("user_id");

    CREATE UNIQUE INDEX "contacts_one_primary_idx" ON "contacts" USING btree ("organization_id") WHERE "contacts"."is_primary";

    CREATE INDEX "org_partners_org_idx" ON "organization_partners" USING btree ("organization_id");

    CREATE INDEX "org_partners_partner_idx" ON "organization_partners" USING btree ("partner_id");

    CREATE UNIQUE INDEX "org_partners_pair_idx" ON "organization_partners" USING btree ("organization_id","partner_id");

    CREATE INDEX "partners_name_idx" ON "partners" USING btree ("name");

    CREATE INDEX "partners_type_idx" ON "partners" USING btree ("type");

    CREATE INDEX "partners_active_idx" ON "partners" USING btree ("active");

    CREATE INDEX "organizations_status_idx" ON "organizations" USING btree ("status");

    CREATE INDEX "organizations_industry_idx" ON "organizations" USING btree ("industry");

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('c4170edac62b10a7df4d213096081ef62b2484277495ba230e6115be5dde678f', 1789024135051);
    RAISE NOTICE 'Toegepast: 0005_crm.';
  END IF;
END $jr_0005_crm$;

-- ---------------------------------------------------------------------------
-- 0006_offertes
-- ---------------------------------------------------------------------------

DO $jr_0006_offertes$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = '2ff75852cc2565de289f49c687a5c5e5c6169045e5fbfe1948f9c99e82216df1') THEN
    RAISE NOTICE 'Overgeslagen: 0006_offertes stond er al.';
  ELSE
    CREATE TYPE "public"."quote_line_kind" AS ENUM('service', 'partner', 'custom', 'discount');

    CREATE TYPE "public"."quote_status" AS ENUM('draft', 'awaiting_partner', 'sent', 'accepted', 'declined', 'expired');

    CREATE TABLE "quote_lines" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"quote_id" uuid NOT NULL,
    	"sort_order" integer DEFAULT 0 NOT NULL,
    	"kind" "quote_line_kind" DEFAULT 'custom' NOT NULL,
    	"service_id" uuid,
    	"partner_id" uuid,
    	"description" text NOT NULL,
    	"detail" text,
    	"quantity_hundredths" integer DEFAULT 100 NOT NULL,
    	"unit_price_cents" integer NOT NULL,
    	"unit_cost_cents" integer,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	CONSTRAINT "quote_line_quantity_positive" CHECK ("quote_lines"."quantity_hundredths" > 0),
    	CONSTRAINT "quote_line_price_sign" CHECK (("quote_lines"."kind" = 'discount' AND "quote_lines"."unit_price_cents" < 0)
           OR ("quote_lines"."kind" <> 'discount' AND "quote_lines"."unit_price_cents" > 0)),
    	CONSTRAINT "quote_line_cost_not_negative" CHECK ("quote_lines"."unit_cost_cents" IS NULL OR "quote_lines"."unit_cost_cents" >= 0),
    	CONSTRAINT "partner_line_needs_partner" CHECK (("quote_lines"."kind" <> 'partner') OR ("quote_lines"."partner_id" IS NOT NULL))
    );


    CREATE TABLE "quotes" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"organization_id" uuid NOT NULL,
    	"number" text NOT NULL,
    	"title" text NOT NULL,
    	"status" "quote_status" DEFAULT 'draft' NOT NULL,
    	"contact_id" uuid,
    	"intro_text" text,
    	"terms_text" text,
    	"vat_rate_percent" integer DEFAULT 21 NOT NULL,
    	"issued_on" timestamp with time zone DEFAULT now() NOT NULL,
    	"valid_until" timestamp with time zone,
    	"sent_at" timestamp with time zone,
    	"decided_at" timestamp with time zone,
    	"decline_reason" text,
    	"notes" text,
    	"created_by_user_id" uuid,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
    	CONSTRAINT "quote_vat_valid" CHECK ("quotes"."vat_rate_percent" >= 0 AND "quotes"."vat_rate_percent" <= 100)
    );


    ALTER TABLE "quote_lines" ADD CONSTRAINT "quote_lines_quote_id_quotes_id_fk" FOREIGN KEY ("quote_id") REFERENCES "public"."quotes"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "quote_lines" ADD CONSTRAINT "quote_lines_service_id_services_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."services"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "quote_lines" ADD CONSTRAINT "quote_lines_partner_id_partners_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id") ON DELETE restrict ON UPDATE no action;

    ALTER TABLE "quotes" ADD CONSTRAINT "quotes_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;

    ALTER TABLE "quotes" ADD CONSTRAINT "quotes_contact_id_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "quotes" ADD CONSTRAINT "quotes_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;

    CREATE INDEX "quote_lines_quote_idx" ON "quote_lines" USING btree ("quote_id","sort_order");

    CREATE INDEX "quote_lines_partner_idx" ON "quote_lines" USING btree ("partner_id");

    CREATE INDEX "quote_lines_service_idx" ON "quote_lines" USING btree ("service_id");

    CREATE INDEX "quotes_org_idx" ON "quotes" USING btree ("organization_id");

    CREATE INDEX "quotes_status_idx" ON "quotes" USING btree ("status");

    CREATE UNIQUE INDEX "quotes_number_idx" ON "quotes" USING btree ("number");

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('2ff75852cc2565de289f49c687a5c5e5c6169045e5fbfe1948f9c99e82216df1', 1789111263063);
    RAISE NOTICE 'Toegepast: 0006_offertes.';
  END IF;
END $jr_0006_offertes$;

-- ---------------------------------------------------------------------------
-- 0007_rls
-- ---------------------------------------------------------------------------

DO $jr_0007_rls$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = 'acc8bba55ee145b3b5ae41c3a5b074d194c9d015fab8c13c769db6faa5aae559') THEN
    RAISE NOTICE 'Overgeslagen: 0007_rls stond er al.';
  ELSE
    -- Row Level Security aanzetten op alle tabellen.
    --
    -- Waarom: Supabase zet standaard een REST-API voor je tabellen open die
    -- bereikbaar is met de `anon`-key. Die key is in hun model publiek; hij is
    -- bedoeld om in browsercode te staan. Zonder RLS kan iedereen die hem heeft
    -- het hele klantenbestand uitlezen: namen, telefoonnummers, omzetcijfers.
    --
    -- De wallet gebruikt die API niet. Hij praat rechtstreeks Postgres als de
    -- eigenaar van de tabellen, en een eigenaar gaat langs RLS heen. Deze regels
    -- veranderen dus niets aan wat de app kan, en sluiten wel een deur die
    -- anderszins openstaat.
    --
    -- Er komen met opzet GEEN policies bij. Zonder policy mag een rol die niet
    -- de eigenaar is helemaal niets, en dat is precies de bedoeling: wie via de
    -- REST-API binnenkomt hoort niets te kunnen. Zou hier later een policy bij
    -- moeten, dan is dat een bewuste keuze en geen bijvangst.
    --
    -- Op een gewone Postgres (Docker, Neon, een eigen server) is dit onschadelijk:
    -- daar is er geen anon-rol en gaat de app om dezelfde reden langs RLS heen.

    DO $$
    DECLARE
      t record;
    BEGIN
      FOR t IN
        SELECT tablename
        FROM pg_tables
        WHERE schemaname = 'public'
      LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.tablename);
      END LOOP;
    END $$;

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('acc8bba55ee145b3b5ae41c3a5b074d194c9d015fab8c13c769db6faa5aae559', 1789197663063);
    RAISE NOTICE 'Toegepast: 0007_rls.';
  END IF;
END $jr_0007_rls$;

-- ---------------------------------------------------------------------------
-- 0008_crm_uitbreiding
-- ---------------------------------------------------------------------------

DO $jr_0008_crm_uitbreiding$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = 'fed6c34eb8d597e6be313bf41fa0d0ee7a7d3280aa582ae72ed3b079fbe3905e') THEN
    RAISE NOTICE 'Overgeslagen: 0008_crm_uitbreiding stond er al.';
  ELSE
    CREATE TYPE "public"."activity_kind" AS ENUM('note', 'call', 'meeting', 'email', 'task');

    CREATE TYPE "public"."lead_source" AS ENUM('referral', 'network', 'inbound', 'outbound', 'partner', 'event', 'other');

    ALTER TYPE "public"."organization_status" ADD VALUE 'lead' BEFORE 'prospect';

    CREATE TABLE "activities" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"organization_id" uuid NOT NULL,
    	"contact_id" uuid,
    	"user_id" uuid,
    	"kind" "activity_kind" DEFAULT 'note' NOT NULL,
    	"subject" text NOT NULL,
    	"body" text,
    	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
    	CONSTRAINT "activity_subject_not_empty" CHECK (length(trim("activities"."subject")) > 0)
    );


    CREATE TABLE "organization_owners" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"organization_id" uuid NOT NULL,
    	"user_id" uuid NOT NULL,
    	"role" text,
    	"is_primary" boolean DEFAULT false NOT NULL,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL
    );


    CREATE TABLE "organization_tags" (
    	"organization_id" uuid NOT NULL,
    	"tag_id" uuid NOT NULL,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	CONSTRAINT "organization_tags_organization_id_tag_id_pk" PRIMARY KEY("organization_id","tag_id")
    );


    CREATE TABLE "tags" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"name" text NOT NULL,
    	"color" text,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL
    );


    ALTER TABLE "accounts" ADD COLUMN "vault_url" text;

    ALTER TABLE "contacts" ADD COLUMN "department" text;

    ALTER TABLE "contacts" ADD COLUMN "birth_day" integer;

    ALTER TABLE "contacts" ADD COLUMN "birth_month" integer;

    ALTER TABLE "contacts" ADD COLUMN "birth_year" integer;

    ALTER TABLE "organizations" ADD COLUMN "invoice_email" text;

    ALTER TABLE "organizations" ADD COLUMN "invoice_address_line" text;

    ALTER TABLE "organizations" ADD COLUMN "invoice_postal_code" text;

    ALTER TABLE "organizations" ADD COLUMN "invoice_city" text;

    ALTER TABLE "organizations" ADD COLUMN "invoice_reference" text;

    ALTER TABLE "organizations" ADD COLUMN "payment_term_days" integer;

    ALTER TABLE "organizations" ADD COLUMN "lead_source" "lead_source";

    ALTER TABLE "organizations" ADD COLUMN "next_action_on" timestamp with time zone;

    ALTER TABLE "organizations" ADD COLUMN "next_action_note" text;

    ALTER TABLE "activities" ADD CONSTRAINT "activities_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "activities" ADD CONSTRAINT "activities_contact_id_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "activities" ADD CONSTRAINT "activities_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "organization_owners" ADD CONSTRAINT "organization_owners_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "organization_owners" ADD CONSTRAINT "organization_owners_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "organization_tags" ADD CONSTRAINT "organization_tags_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "organization_tags" ADD CONSTRAINT "organization_tags_tag_id_tags_id_fk" FOREIGN KEY ("tag_id") REFERENCES "public"."tags"("id") ON DELETE cascade ON UPDATE no action;

    CREATE INDEX "activities_org_idx" ON "activities" USING btree ("organization_id","occurred_at");

    CREATE INDEX "activities_contact_idx" ON "activities" USING btree ("contact_id");

    CREATE UNIQUE INDEX "organization_owners_pair_idx" ON "organization_owners" USING btree ("organization_id","user_id");

    CREATE INDEX "organization_owners_user_idx" ON "organization_owners" USING btree ("user_id");

    CREATE UNIQUE INDEX "organization_owners_primary_idx" ON "organization_owners" USING btree ("organization_id") WHERE "organization_owners"."is_primary";

    CREATE INDEX "organization_tags_tag_idx" ON "organization_tags" USING btree ("tag_id");

    CREATE UNIQUE INDEX "tags_name_idx" ON "tags" USING btree (lower("name"));

    CREATE INDEX "contacts_birthday_idx" ON "contacts" USING btree ("birth_month","birth_day");

    CREATE INDEX "organizations_next_action_idx" ON "organizations" USING btree ("next_action_on");

    ALTER TABLE "contacts" ADD CONSTRAINT "contact_birthday_complete" CHECK (("contacts"."birth_day" IS NULL) = ("contacts"."birth_month" IS NULL));

    ALTER TABLE "contacts" ADD CONSTRAINT "contact_birth_day_valid" CHECK ("contacts"."birth_day" IS NULL OR ("contacts"."birth_day" >= 1 AND "contacts"."birth_day" <= 31));

    ALTER TABLE "contacts" ADD CONSTRAINT "contact_birth_month_valid" CHECK ("contacts"."birth_month" IS NULL OR ("contacts"."birth_month" >= 1 AND "contacts"."birth_month" <= 12));

    ALTER TABLE "contacts" ADD CONSTRAINT "contact_birth_year_valid" CHECK ("contacts"."birth_year" IS NULL OR ("contacts"."birth_year" >= 1900 AND "contacts"."birth_year" <= 2100));

    ALTER TABLE "organizations" ADD CONSTRAINT "organization_payment_term_positive" CHECK ("organizations"."payment_term_days" IS NULL OR "organizations"."payment_term_days" > 0);

    -- Row Level Security op de nieuwe tabellen, om dezelfde reden als in 0007:
    -- zonder dit staan ze open voor de anon-key van Supabase.
    ALTER TABLE "activities" ENABLE ROW LEVEL SECURITY;

    ALTER TABLE "organization_owners" ENABLE ROW LEVEL SECURITY;

    ALTER TABLE "organization_tags" ENABLE ROW LEVEL SECURITY;

    ALTER TABLE "tags" ENABLE ROW LEVEL SECURITY;

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('fed6c34eb8d597e6be313bf41fa0d0ee7a7d3280aa582ae72ed3b079fbe3905e', 1789461828334);
    RAISE NOTICE 'Toegepast: 0008_crm_uitbreiding.';
  END IF;
END $jr_0008_crm_uitbreiding$;

-- ---------------------------------------------------------------------------
-- 0009_portfolio
-- ---------------------------------------------------------------------------

DO $jr_0009_portfolio$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = '23a4912dd0f99e1d96c9d9b853f0d3d5cd5af53357e400405f3e729a3a101c0b') THEN
    RAISE NOTICE 'Overgeslagen: 0009_portfolio stond er al.';
  ELSE
    ALTER TABLE "users" ADD COLUMN "is_marketing_manager" boolean DEFAULT false NOT NULL;

    ALTER TABLE "users" ADD COLUMN "monthly_target_cents" integer;

    ALTER TABLE "users" ADD CONSTRAINT "user_target_positive" CHECK ("users"."monthly_target_cents" IS NULL OR "users"."monthly_target_cents" > 0);

    ALTER TABLE "users" ADD CONSTRAINT "user_target_needs_manager" CHECK ("users"."monthly_target_cents" IS NULL OR "users"."is_marketing_manager");

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('23a4912dd0f99e1d96c9d9b853f0d3d5cd5af53357e400405f3e729a3a101c0b', 1789463118797);
    RAISE NOTICE 'Toegepast: 0009_portfolio.';
  END IF;
END $jr_0009_portfolio$;

-- ---------------------------------------------------------------------------
-- 0010_medewerkerprofiel
-- ---------------------------------------------------------------------------

DO $jr_0010_medewerkerprofiel$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = 'a443c3b5cb83e718b4aa317355a6d5422e51e74effea0c1255fa8982de6251e6') THEN
    RAISE NOTICE 'Overgeslagen: 0010_medewerkerprofiel stond er al.';
  ELSE
    ALTER TABLE "users" ADD COLUMN "job_title" text;

    ALTER TABLE "users" ADD COLUMN "department" text;

    ALTER TABLE "users" ADD COLUMN "phone" text;

    ALTER TABLE "users" ADD COLUMN "mobile" text;

    ALTER TABLE "users" ADD COLUMN "linkedin_url" text;

    ALTER TABLE "users" ADD COLUMN "birth_day" integer;

    ALTER TABLE "users" ADD COLUMN "birth_month" integer;

    ALTER TABLE "users" ADD COLUMN "birth_year" integer;

    ALTER TABLE "users" ADD COLUMN "started_on" timestamp with time zone;

    ALTER TABLE "users" ADD COLUMN "ended_on" timestamp with time zone;

    ALTER TABLE "users" ADD COLUMN "contract_hours_week_quarters" integer;

    ALTER TABLE "users" ADD COLUMN "hourly_cost_cents" integer;

    ALTER TABLE "users" ADD COLUMN "notes" text;

    CREATE INDEX "users_department_idx" ON "users" USING btree ("department");

    CREATE INDEX "users_birthday_idx" ON "users" USING btree ("birth_month","birth_day");

    ALTER TABLE "users" ADD CONSTRAINT "user_birthday_complete" CHECK (("users"."birth_day" IS NULL) = ("users"."birth_month" IS NULL));

    ALTER TABLE "users" ADD CONSTRAINT "user_birth_day_valid" CHECK ("users"."birth_day" IS NULL OR ("users"."birth_day" >= 1 AND "users"."birth_day" <= 31));

    ALTER TABLE "users" ADD CONSTRAINT "user_birth_month_valid" CHECK ("users"."birth_month" IS NULL OR ("users"."birth_month" >= 1 AND "users"."birth_month" <= 12));

    ALTER TABLE "users" ADD CONSTRAINT "user_contract_hours_valid" CHECK ("users"."contract_hours_week_quarters" IS NULL OR ("users"."contract_hours_week_quarters" > 0 AND "users"."contract_hours_week_quarters" <= 8000));

    ALTER TABLE "users" ADD CONSTRAINT "user_hourly_cost_not_negative" CHECK ("users"."hourly_cost_cents" IS NULL OR "users"."hourly_cost_cents" >= 0);

    ALTER TABLE "users" ADD CONSTRAINT "user_employment_order" CHECK ("users"."ended_on" IS NULL OR "users"."started_on" IS NULL OR "users"."ended_on" >= "users"."started_on");

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('a443c3b5cb83e718b4aa317355a6d5422e51e74effea0c1255fa8982de6251e6', 1789464029976);
    RAISE NOTICE 'Toegepast: 0010_medewerkerprofiel.';
  END IF;
END $jr_0010_medewerkerprofiel$;

-- ---------------------------------------------------------------------------
-- 0011_korting
-- ---------------------------------------------------------------------------

DO $jr_0011_korting$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = 'ee90ba2ce4c1b0818257c68fa27a78f39c8bc1ede564819d307f8eb8a3fc102c') THEN
    RAISE NOTICE 'Overgeslagen: 0011_korting stond er al.';
  ELSE
    ALTER TABLE "subscriptions" ADD COLUMN "discount_cents" integer DEFAULT 0 NOT NULL;

    ALTER TABLE "subscriptions" ADD CONSTRAINT "subscription_discount_not_negative" CHECK ("subscriptions"."discount_cents" >= 0);

    ALTER TABLE "subscriptions" ADD CONSTRAINT "subscription_discount_below_amount" CHECK ("subscriptions"."discount_cents" < "subscriptions"."amount_excl_vat_cents");

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('ee90ba2ce4c1b0818257c68fa27a78f39c8bc1ede564819d307f8eb8a3fc102c', 1789466120404);
    RAISE NOTICE 'Toegepast: 0011_korting.';
  END IF;
END $jr_0011_korting$;

-- ---------------------------------------------------------------------------
-- 0012_personeelsdossier
-- ---------------------------------------------------------------------------

DO $jr_0012_personeelsdossier$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = '3ab6c23df756b9b5dc05fe46fab1386f5767c67830981f7bad58ead2e4a24025') THEN
    RAISE NOTICE 'Overgeslagen: 0012_personeelsdossier stond er al.';
  ELSE
    CREATE TYPE "public"."asset_kind" AS ENUM('laptop', 'telefoon', 'auto', 'sleutel', 'toegangspas', 'overig');

    CREATE TYPE "public"."contract_type" AS ENUM('bepaalde_tijd', 'onbepaalde_tijd', 'oproep', 'stage', 'zzp');

    CREATE TYPE "public"."dossier_kind" AS ENUM('gesprek', 'afspraak', 'opleiding', 'waarschuwing', 'mijlpaal', 'overig');

    CREATE TABLE "company_assets" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"user_id" uuid NOT NULL,
    	"kind" "asset_kind" NOT NULL,
    	"label" text NOT NULL,
    	"serial" text,
    	"handed_out_on" timestamp with time zone NOT NULL,
    	"returned_on" timestamp with time zone,
    	"notes" text,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	CONSTRAINT "asset_label_not_empty" CHECK (length(trim("company_assets"."label")) > 0),
    	CONSTRAINT "asset_returned_after_handout" CHECK ("company_assets"."returned_on" IS NULL OR "company_assets"."returned_on" >= "company_assets"."handed_out_on")
    );


    CREATE TABLE "dossier_entries" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"user_id" uuid NOT NULL,
    	"kind" "dossier_kind" NOT NULL,
    	"subject" text NOT NULL,
    	"body" text,
    	"happened_on" timestamp with time zone NOT NULL,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	"created_by_user_id" uuid,
    	CONSTRAINT "dossier_subject_not_empty" CHECK (length(trim("dossier_entries"."subject")) > 0)
    );


    CREATE TABLE "employment_contracts" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"user_id" uuid NOT NULL,
    	"type" "contract_type" NOT NULL,
    	"started_on" timestamp with time zone NOT NULL,
    	"ends_on" timestamp with time zone,
    	"hours_week_quarters" integer,
    	"job_title" text,
    	"signed_on" timestamp with time zone,
    	"notes" text,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	"created_by_user_id" uuid,
    	CONSTRAINT "contract_ends_after_start" CHECK ("employment_contracts"."ends_on" IS NULL OR "employment_contracts"."ends_on" >= "employment_contracts"."started_on"),
    	CONSTRAINT "contract_permanent_has_no_end" CHECK ("employment_contracts"."type" <> 'onbepaalde_tijd' OR "employment_contracts"."ends_on" IS NULL),
    	CONSTRAINT "contract_hours_valid" CHECK ("employment_contracts"."hours_week_quarters" IS NULL OR ("employment_contracts"."hours_week_quarters" > 0 AND "employment_contracts"."hours_week_quarters" <= 8000))
    );


    CREATE TABLE "salary_records" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"user_id" uuid NOT NULL,
    	"gross_monthly_cents" integer NOT NULL,
    	"based_on_hours_quarters" integer,
    	"holiday_allowance_percent" integer DEFAULT 8 NOT NULL,
    	"effective_from" timestamp with time zone NOT NULL,
    	"reason" text,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	"created_by_user_id" uuid,
    	CONSTRAINT "salary_positive" CHECK ("salary_records"."gross_monthly_cents" > 0),
    	CONSTRAINT "salary_holiday_allowance_valid" CHECK ("salary_records"."holiday_allowance_percent" >= 0 AND "salary_records"."holiday_allowance_percent" <= 100),
    	CONSTRAINT "salary_hours_valid" CHECK ("salary_records"."based_on_hours_quarters" IS NULL OR ("salary_records"."based_on_hours_quarters" > 0 AND "salary_records"."based_on_hours_quarters" <= 8000))
    );


    ALTER TABLE "users" ADD COLUMN "address_line" text;

    ALTER TABLE "users" ADD COLUMN "postal_code" text;

    ALTER TABLE "users" ADD COLUMN "city" text;

    ALTER TABLE "users" ADD COLUMN "emergency_contact_name" text;

    ALTER TABLE "users" ADD COLUMN "emergency_contact_phone" text;

    ALTER TABLE "users" ADD COLUMN "emergency_contact_relation" text;

    ALTER TABLE "company_assets" ADD CONSTRAINT "company_assets_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "dossier_entries" ADD CONSTRAINT "dossier_entries_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "dossier_entries" ADD CONSTRAINT "dossier_entries_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "employment_contracts" ADD CONSTRAINT "employment_contracts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "employment_contracts" ADD CONSTRAINT "employment_contracts_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "salary_records" ADD CONSTRAINT "salary_records_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "salary_records" ADD CONSTRAINT "salary_records_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;

    CREATE INDEX "company_assets_user_idx" ON "company_assets" USING btree ("user_id");

    CREATE INDEX "dossier_entries_user_idx" ON "dossier_entries" USING btree ("user_id","happened_on");

    CREATE INDEX "employment_contracts_user_idx" ON "employment_contracts" USING btree ("user_id","started_on");

    CREATE UNIQUE INDEX "salary_records_user_date_idx" ON "salary_records" USING btree ("user_id","effective_from");

    -- Row Level Security op de nieuwe tabellen.
    --
    -- Supabase zet voor elke tabel een REST-API open die bereikbaar is met de
    -- publieke anon-key. Deze vier tabellen bevatten salarissen en
    -- personeelsdossiers; die mogen daar niet doorheen te lezen zijn. De app
    -- praat als eigenaar van de tabellen en gaat er langs, dus zij merkt er niets
    -- van.
    ALTER TABLE "employment_contracts" ENABLE ROW LEVEL SECURITY;

    ALTER TABLE "salary_records" ENABLE ROW LEVEL SECURITY;

    ALTER TABLE "dossier_entries" ENABLE ROW LEVEL SECURITY;

    ALTER TABLE "company_assets" ENABLE ROW LEVEL SECURITY;

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('3ab6c23df756b9b5dc05fe46fab1386f5767c67830981f7bad58ead2e4a24025', 1789476443134);
    RAISE NOTICE 'Toegepast: 0012_personeelsdossier.';
  END IF;
END $jr_0012_personeelsdossier$;

-- ---------------------------------------------------------------------------
-- 0013_naamdelen
-- ---------------------------------------------------------------------------

DO $jr_0013_naamdelen$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = '0e58dcde23d90ad4de45ecbe5ebb4a68672a404a297f95fd21763d999970a08f') THEN
    RAISE NOTICE 'Overgeslagen: 0013_naamdelen stond er al.';
  ELSE
    CREATE TYPE "public"."aanhef" AS ENUM('heer', 'mevrouw', 'neutraal');

    ALTER TABLE "contacts" ADD COLUMN "first_name" text;

    ALTER TABLE "contacts" ADD COLUMN "infix" text;

    ALTER TABLE "contacts" ADD COLUMN "last_name" text;

    ALTER TABLE "contacts" ADD COLUMN "aanhef" "aanhef";

    ALTER TABLE "users" ADD COLUMN "first_name" text;

    ALTER TABLE "users" ADD COLUMN "infix" text;

    ALTER TABLE "users" ADD COLUMN "last_name" text;

    ALTER TABLE "users" ADD COLUMN "aanhef" "aanhef";

    -- ---------------------------------------------------------------------------
    -- Bestaande namen uit elkaar trekken.
    --
    -- Dit is een gok die één keer over de bestaande gegevens heen gaat: het
    -- eerste woord is de voornaam, een bekend tussenvoegsel gaat apart, de rest
    -- is de achternaam. Bij een dubbele voornaam ("Jan Peter de Wit") klopt dat
    -- niet, en dat corrigeer je daarna in het scherm. Daarna wordt er niet meer
    -- geraden: de velden worden los ingevuld.
    --
    -- De volgorde in de lijst is van lang naar kort, zodat "van der Berg" als
    -- "van der" wordt herkend en niet als "van".
    -- ---------------------------------------------------------------------------

    UPDATE "contacts" SET
      first_name = split_part(regexp_replace(btrim(name), '\s+', ' ', 'g'), ' ', 1),
      infix = (regexp_match(regexp_replace(btrim(name), '\s+', ' ', 'g'), '^\S+ (van der|van den|van de|van het|van ''t|in der|in den|in de|in het|in ''t|op der|op den|op de|aan der|aan den|aan de|uit de|uit den|van|de|den|der|des|het|''t|ten|ter|te|uit|op|aan|bij|onder|over|voor) (.+)$', 'i'))[1],
      last_name = COALESCE(
        (regexp_match(regexp_replace(btrim(name), '\s+', ' ', 'g'), '^\S+ (van der|van den|van de|van het|van ''t|in der|in den|in de|in het|in ''t|op der|op den|op de|aan der|aan den|aan de|uit de|uit den|van|de|den|der|des|het|''t|ten|ter|te|uit|op|aan|bij|onder|over|voor) (.+)$', 'i'))[2],
        NULLIF(substring(regexp_replace(btrim(name), '\s+', ' ', 'g') from position(' ' in regexp_replace(btrim(name), '\s+', ' ', 'g')) + 1), '')
      )
    WHERE position(' ' in regexp_replace(btrim(name), '\s+', ' ', 'g')) > 0;


    -- Eén woord is een voornaam, geen achternaam.
    UPDATE "contacts" SET first_name = btrim(name)
    WHERE position(' ' in regexp_replace(btrim(name), '\s+', ' ', 'g')) = 0 AND btrim(name) <> '';


    UPDATE "users" SET
      first_name = split_part(regexp_replace(btrim(name), '\s+', ' ', 'g'), ' ', 1),
      infix = (regexp_match(regexp_replace(btrim(name), '\s+', ' ', 'g'), '^\S+ (van der|van den|van de|van het|van ''t|in der|in den|in de|in het|in ''t|op der|op den|op de|aan der|aan den|aan de|uit de|uit den|van|de|den|der|des|het|''t|ten|ter|te|uit|op|aan|bij|onder|over|voor) (.+)$', 'i'))[1],
      last_name = COALESCE(
        (regexp_match(regexp_replace(btrim(name), '\s+', ' ', 'g'), '^\S+ (van der|van den|van de|van het|van ''t|in der|in den|in de|in het|in ''t|op der|op den|op de|aan der|aan den|aan de|uit de|uit den|van|de|den|der|des|het|''t|ten|ter|te|uit|op|aan|bij|onder|over|voor) (.+)$', 'i'))[2],
        NULLIF(substring(regexp_replace(btrim(name), '\s+', ' ', 'g') from position(' ' in regexp_replace(btrim(name), '\s+', ' ', 'g')) + 1), '')
      )
    WHERE name IS NOT NULL AND position(' ' in regexp_replace(btrim(name), '\s+', ' ', 'g')) > 0;


    UPDATE "users" SET first_name = btrim(name)
    WHERE name IS NOT NULL AND position(' ' in regexp_replace(btrim(name), '\s+', ' ', 'g')) = 0 AND btrim(name) <> '';

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('0e58dcde23d90ad4de45ecbe5ebb4a68672a404a297f95fd21763d999970a08f', 1789477355806);
    RAISE NOTICE 'Toegepast: 0013_naamdelen.';
  END IF;
END $jr_0013_naamdelen$;

-- ---------------------------------------------------------------------------
-- 0014_kosten_en_beeld
-- ---------------------------------------------------------------------------

DO $jr_0014_kosten_en_beeld$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = 'ba4e2a8305c4a2b937031a600bf3e8ad69596199cfcf0358aba586506adde976') THEN
    RAISE NOTICE 'Overgeslagen: 0014_kosten_en_beeld stond er al.';
  ELSE
    CREATE TYPE "public"."beloning_soort" AS ENUM('loondienst', 'management_fee');

    CREATE TABLE "images" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"content_type" text NOT NULL,
    	"bytes" integer NOT NULL,
    	"data" text NOT NULL,
    	"filename" text,
    	"uploaded_by_user_id" uuid,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	CONSTRAINT "image_size_reasonable" CHECK ("images"."bytes" > 0 AND "images"."bytes" <= 1048576),
    	CONSTRAINT "image_type_allowed" CHECK ("images"."content_type" IN ('image/png', 'image/jpeg', 'image/webp'))
    );


    ALTER TABLE "contacts" ADD COLUMN "avatar_image_id" uuid;

    ALTER TABLE "organizations" ADD COLUMN "logo_image_id" uuid;

    ALTER TABLE "salary_records" ADD COLUMN "soort" "beloning_soort" DEFAULT 'loondienst' NOT NULL;

    ALTER TABLE "salary_records" ADD COLUMN "employer_cost_percent" integer DEFAULT 28 NOT NULL;

    ALTER TABLE "users" ADD COLUMN "avatar_image_id" uuid;

    ALTER TABLE "images" ADD CONSTRAINT "images_uploaded_by_user_id_users_id_fk" FOREIGN KEY ("uploaded_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "salary_records" ADD CONSTRAINT "salary_employer_cost_valid" CHECK ("salary_records"."employer_cost_percent" >= 0 AND "salary_records"."employer_cost_percent" <= 200);

    ALTER TABLE "salary_records" ADD CONSTRAINT "fee_has_no_employer_cost" CHECK ("salary_records"."soort" <> 'management_fee' OR ("salary_records"."employer_cost_percent" = 0 AND "salary_records"."holiday_allowance_percent" = 0));

    -- Row Level Security op de nieuwe tabel. Logo's en pasfoto's horen niet
    -- leesbaar te zijn via de publieke anon-key van Supabase.
    ALTER TABLE "images" ENABLE ROW LEVEL SECURITY;

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('ba4e2a8305c4a2b937031a600bf3e8ad69596199cfcf0358aba586506adde976', 1789482695532);
    RAISE NOTICE 'Toegepast: 0014_kosten_en_beeld.';
  END IF;
END $jr_0014_kosten_en_beeld$;

-- ---------------------------------------------------------------------------
-- 0015_persoonsprofiel
-- ---------------------------------------------------------------------------

DO $jr_0015_persoonsprofiel$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = 'c46e788120a54db531345fcfd2596227d1131ab8e9af3e840ca3daf1e4dc7832') THEN
    RAISE NOTICE 'Overgeslagen: 0015_persoonsprofiel stond er al.';
  ELSE
    CREATE TYPE "public"."disc_type" AS ENUM('D', 'I', 'S', 'C');

    CREATE TYPE "public"."drink_preference" AS ENUM('koffie_zwart', 'koffie_suiker', 'koffie_melk', 'koffie_melk_suiker', 'cappuccino', 'latte_macchiato', 'thee', 'spa_rood', 'spa_blauw', 'anders');

    CREATE TYPE "public"."contact_channel" AS ENUM('mail', 'telefoon', 'whatsapp', 'app');

    CREATE TABLE "contact_children" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"contact_id" uuid NOT NULL,
    	"name" text NOT NULL,
    	"birth_day" integer,
    	"birth_month" integer,
    	"birth_year" integer,
    	"notes" text,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	CONSTRAINT "child_name_not_empty" CHECK (length(trim("contact_children"."name")) > 0),
    	CONSTRAINT "child_birthday_complete" CHECK (("contact_children"."birth_day" IS NULL) = ("contact_children"."birth_month" IS NULL)),
    	CONSTRAINT "child_birth_day_valid" CHECK ("contact_children"."birth_day" IS NULL OR ("contact_children"."birth_day" >= 1 AND "contact_children"."birth_day" <= 31)),
    	CONSTRAINT "child_birth_month_valid" CHECK ("contact_children"."birth_month" IS NULL OR ("contact_children"."birth_month" >= 1 AND "contact_children"."birth_month" <= 12))
    );


    ALTER TABLE "contacts" ADD COLUMN "preferred_channel" "contact_channel";

    ALTER TABLE "contacts" ADD COLUMN "disc_type" "disc_type";

    ALTER TABLE "contacts" ADD COLUMN "drink_preference" "drink_preference";

    ALTER TABLE "contacts" ADD COLUMN "partner_name" text;

    ALTER TABLE "contacts" ADD COLUMN "background" text;

    ALTER TABLE "contacts" ADD COLUMN "hobbies" text;

    ALTER TABLE "contact_children" ADD CONSTRAINT "contact_children_contact_id_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE cascade ON UPDATE no action;

    CREATE INDEX "contact_children_contact_idx" ON "contact_children" USING btree ("contact_id");

    -- Gegevens van kinderen van klanten horen zeker niet leesbaar te zijn via de
    -- publieke anon-key van Supabase.
    ALTER TABLE "contact_children" ENABLE ROW LEVEL SECURITY;

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('c46e788120a54db531345fcfd2596227d1131ab8e9af3e840ca3daf1e4dc7832', 1789483390887);
    RAISE NOTICE 'Toegepast: 0015_persoonsprofiel.';
  END IF;
END $jr_0015_persoonsprofiel$;

-- ---------------------------------------------------------------------------
-- 0016_bedrijfsprofiel
-- ---------------------------------------------------------------------------

DO $jr_0016_bedrijfsprofiel$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = 'f6e19f1ea5b682dd4a6524b3986bad3ea4947cdc5cef709b61b629d54b1b3a69') THEN
    RAISE NOTICE 'Overgeslagen: 0016_bedrijfsprofiel stond er al.';
  ELSE
    CREATE TYPE "public"."legal_form" AS ENUM('eenmanszaak', 'vof', 'maatschap', 'cv', 'bv', 'nv', 'stichting', 'vereniging', 'overheid', 'anders');

    CREATE TYPE "public"."relation_health" AS ENUM('uitstekend', 'goed', 'aandacht', 'zorgelijk');

    CREATE TABLE "competitors" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"organization_id" uuid NOT NULL,
    	"name" text NOT NULL,
    	"website" text,
    	"notes" text,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	"created_by_user_id" uuid,
    	CONSTRAINT "competitor_name_not_empty" CHECK (length(trim("competitors"."name")) > 0)
    );


    CREATE TABLE "organization_goals" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"organization_id" uuid NOT NULL,
    	"title" text NOT NULL,
    	"notes" text,
    	"target_on" timestamp with time zone,
    	"achieved_on" timestamp with time zone,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	"created_by_user_id" uuid,
    	CONSTRAINT "goal_title_not_empty" CHECK (length(trim("organization_goals"."title")) > 0)
    );


    CREATE TABLE "organization_locations" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"organization_id" uuid NOT NULL,
    	"name" text NOT NULL,
    	"address_line" text,
    	"postal_code" text,
    	"city" text,
    	"phone" text,
    	"notes" text,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	CONSTRAINT "location_name_not_empty" CHECK (length(trim("organization_locations"."name")) > 0)
    );


    ALTER TABLE "organizations" ADD COLUMN "region" text;

    ALTER TABLE "organizations" ADD COLUMN "legal_form" "legal_form";

    ALTER TABLE "organizations" ADD COLUMN "founded_on" timestamp with time zone;

    ALTER TABLE "organizations" ADD COLUMN "relation_health" "relation_health";

    ALTER TABLE "organizations" ADD COLUMN "core_activity" text;

    ALTER TABLE "organizations" ADD COLUMN "employee_count" integer;

    ALTER TABLE "organizations" ADD COLUMN "annual_revenue_cents" bigint;

    ALTER TABLE "organizations" ADD COLUMN "linkedin_url" text;

    ALTER TABLE "organizations" ADD COLUMN "facebook_url" text;

    ALTER TABLE "organizations" ADD COLUMN "instagram_url" text;

    ALTER TABLE "organizations" ADD COLUMN "youtube_url" text;

    ALTER TABLE "organizations" ADD COLUMN "tiktok_url" text;

    ALTER TABLE "organizations" ADD COLUMN "previous_agencies" text;

    ALTER TABLE "organizations" ADD COLUMN "alert_on" text;

    ALTER TABLE "competitors" ADD CONSTRAINT "competitors_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "competitors" ADD CONSTRAINT "competitors_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "organization_goals" ADD CONSTRAINT "organization_goals_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "organization_goals" ADD CONSTRAINT "organization_goals_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "organization_locations" ADD CONSTRAINT "organization_locations_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;

    CREATE INDEX "competitors_org_idx" ON "competitors" USING btree ("organization_id");

    CREATE INDEX "competitors_name_idx" ON "competitors" USING btree ("name");

    CREATE INDEX "organization_goals_org_idx" ON "organization_goals" USING btree ("organization_id");

    CREATE INDEX "organization_locations_org_idx" ON "organization_locations" USING btree ("organization_id");

    CREATE INDEX "organizations_region_idx" ON "organizations" USING btree ("region");

    CREATE INDEX "organizations_health_idx" ON "organizations" USING btree ("relation_health");

    ALTER TABLE "organizations" ADD CONSTRAINT "organization_employee_count_valid" CHECK ("organizations"."employee_count" IS NULL OR "organizations"."employee_count" >= 0);

    ALTER TABLE "organizations" ADD CONSTRAINT "organization_revenue_not_negative" CHECK ("organizations"."annual_revenue_cents" IS NULL OR "organizations"."annual_revenue_cents" >= 0);

    -- Row Level Security op de nieuwe tabellen: ook vestigingen, concurrenten en
    -- doelen horen niet leesbaar te zijn via de publieke anon-key van Supabase.
    ALTER TABLE "organization_locations" ENABLE ROW LEVEL SECURITY;

    ALTER TABLE "competitors" ENABLE ROW LEVEL SECURITY;

    ALTER TABLE "organization_goals" ENABLE ROW LEVEL SECURITY;

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('f6e19f1ea5b682dd4a6524b3986bad3ea4947cdc5cef709b61b629d54b1b3a69', 1789485847413);
    RAISE NOTICE 'Toegepast: 0016_bedrijfsprofiel.';
  END IF;
END $jr_0016_bedrijfsprofiel$;

-- ---------------------------------------------------------------------------
-- 0017_moneybird_velden
-- ---------------------------------------------------------------------------

DO $jr_0017_moneybird_velden$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = '72ea90495515204d18a04ab6c33f13681ed97a0c9dfcc5cb4a9ba0a73a1444aa') THEN
    RAISE NOTICE 'Overgeslagen: 0017_moneybird_velden stond er al.';
  ELSE
    CREATE TYPE "public"."klant_type" AS ENUM('bedrijf', 'particulier');

    CREATE TYPE "public"."verzendmethode" AS ENUM('email', 'peppol', 'zelf');

    ALTER TABLE "organizations" ADD COLUMN "customer_number" text;

    ALTER TABLE "organizations" ADD COLUMN "klant_type" "klant_type";

    ALTER TABLE "organizations" ADD COLUMN "moneybird_contact_id" text;

    ALTER TABLE "organizations" ADD COLUMN "verzendmethode" "verzendmethode";

    ALTER TABLE "organizations" ADD COLUMN "project_number" text;

    ALTER TABLE "organizations" ADD COLUMN "invoice_attn" text;

    CREATE UNIQUE INDEX "organizations_customer_number_idx" ON "organizations" USING btree ("customer_number");

    CREATE UNIQUE INDEX "organizations_moneybird_idx" ON "organizations" USING btree ("moneybird_contact_id");

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('72ea90495515204d18a04ab6c33f13681ed97a0c9dfcc5cb4a9ba0a73a1444aa', 1789486238916);
    RAISE NOTICE 'Toegepast: 0017_moneybird_velden.';
  END IF;
END $jr_0017_moneybird_velden$;

-- ---------------------------------------------------------------------------
-- 0018_wachtwoord_inloggen
-- ---------------------------------------------------------------------------

DO $jr_0018_wachtwoord_inloggen$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = 'd542be11e85bfce9d961a70d07fae2d85981058f315adfa6697f0925cdf5db36') THEN
    RAISE NOTICE 'Overgeslagen: 0018_wachtwoord_inloggen stond er al.';
  ELSE
    -- pgcrypto levert crypt() en gen_salt(): bcrypt in de database.
    --
    -- Waarom in de database en niet in de app: het scheelt een extra pakket, en
    -- het betekent dat een wachtwoord met één regel SQL te zetten is. Dat is
    -- precies wat je nodig hebt als niemand kan inloggen omdat de mail het niet
    -- doet — en dat is de reden dat dit er komt.
    CREATE EXTENSION IF NOT EXISTS pgcrypto;

    CREATE TABLE "login_attempts" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"email" text NOT NULL,
    	"attempted_at" timestamp with time zone DEFAULT now() NOT NULL,
    	"ip" text
    );


    ALTER TABLE "users" ADD COLUMN "password_hash" text;

    CREATE INDEX "login_attempts_email_idx" ON "login_attempts" USING btree ("email","attempted_at");

    -- Mislukte inlogpogingen zijn niet leesbaar via de publieke anon-key.
    ALTER TABLE "login_attempts" ENABLE ROW LEVEL SECURITY;


    -- Controleren dat crypt() ook echt bereikbaar is.
    --
    -- Op sommige installaties (Supabase onder andere) staat pgcrypto in een apart
    -- schema. Staat dat niet in het zoekpad, dan bestaat de extensie wel maar
    -- werkt crypt() niet — en dan zou niemand meer kunnen inloggen terwijl de
    -- migratie geslaagd lijkt. Liever hier hard stuklopen: de bouw stopt dan en
    -- de vorige versie blijft draaien.
    DO $pgcrypto_check$
    BEGIN
      PERFORM crypt('proef', gen_salt('bf', 4));
    EXCEPTION
      WHEN undefined_function THEN
        RAISE EXCEPTION 'pgcrypto is geinstalleerd maar crypt() is niet bereikbaar. Zet het schema van de extensie in het zoekpad, bijvoorbeeld: ALTER DATABASE postgres SET search_path TO public, extensions;';
    END
    $pgcrypto_check$;

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('d542be11e85bfce9d961a70d07fae2d85981058f315adfa6697f0925cdf5db36', 1789506364012);
    RAISE NOTICE 'Toegepast: 0018_wachtwoord_inloggen.';
  END IF;
END $jr_0018_wachtwoord_inloggen$;

-- ---------------------------------------------------------------------------
-- 0019_partnercontacten
-- ---------------------------------------------------------------------------

DO $jr_0019_partnercontacten$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = '1ad9cfabaf511cfdecceb02427839fc43bcace2f09a3978c36ca9444799bffef') THEN
    RAISE NOTICE 'Overgeslagen: 0019_partnercontacten stond er al.';
  ELSE
    -- Contactpersonen bij partners.
    --
    -- Tot nu toe had een partner een veld `contact_name`: een naam, meer niet.
    -- Geen mailadres, geen verjaardag, geen tweede persoon. Dat werkt zolang je
    -- vier partners hebt en elke drukker maar een contactpersoon.
    --
    -- Vanaf nu hangt een contactpersoon aan een klant OF aan een partner. Het is
    -- dezelfde soort mens met dezelfde soort gegevens, dus dezelfde tabel. Een
    -- aparte partnercontacten-tabel zou twee formulieren, twee zoekfuncties en
    -- een verjaardagsoverzicht opleveren dat de helft mist.
    --
    -- De check zorgt dat er precies een van de twee gevuld is. Zonder die check
    -- kan er een persoon ontstaan die nergens bij hoort, en die vind je nooit
    -- meer terug: elk overzicht komt via een klant of via een partner binnen.

    ALTER TABLE "contacts" ALTER COLUMN "organization_id" DROP NOT NULL;

    ALTER TABLE "contacts" ADD COLUMN "partner_id" uuid;

    ALTER TABLE "contacts" ADD CONSTRAINT "contacts_partner_id_partners_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id") ON DELETE cascade ON UPDATE no action;

    CREATE INDEX "contacts_partner_idx" ON "contacts" USING btree ("partner_id");

    CREATE UNIQUE INDEX "contacts_one_primary_partner_idx" ON "contacts" USING btree ("partner_id") WHERE "contacts"."is_primary";

    ALTER TABLE "contacts" ADD CONSTRAINT "contact_hoort_bij_een" CHECK (("contacts"."organization_id" IS NULL) != ("contacts"."partner_id" IS NULL));

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('1ad9cfabaf511cfdecceb02427839fc43bcace2f09a3978c36ca9444799bffef', 1789543744927);
    RAISE NOTICE 'Toegepast: 0019_partnercontacten.';
  END IF;
END $jr_0019_partnercontacten$;

-- ---------------------------------------------------------------------------
-- 0020_salespijplijn
-- ---------------------------------------------------------------------------

DO $jr_0020_salespijplijn$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = '23d46d7f2845bee09d420031993cd07dd47aff06d6fd209a9c70ef09257340ac') THEN
    RAISE NOTICE 'Overgeslagen: 0020_salespijplijn stond er al.';
  ELSE
    -- De salespijplijn: fases en deals.
    --
    -- Een deal hangt altijd aan een bedrijf. Er komt geen aparte leads-tabel
    -- naast de bedrijven die we al hebben, want een bedrijf heeft al een status
    -- (lead, prospect, klant, oud-klant). Twee lijsten met half-klanten naast
    -- elkaar betekent twee plekken waar dezelfde naam staat, en dan weet binnen
    -- een maand niemand meer welke van de twee klopt.
    --
    -- De fases staan in een tabel en niet in een enum, zodat je ze kunt
    -- hernoemen zonder migratie. Onderaan worden vijf fases neergezet als
    -- startpunt; wijzigen mag, en wat er al staat blijft staan.

    CREATE TYPE "public"."deal_kind" AS ENUM('retainer', 'project');

    CREATE TYPE "public"."deal_status" AS ENUM('open', 'won', 'lost');

    CREATE TABLE "deals" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"organization_id" uuid NOT NULL,
    	"contact_id" uuid,
    	"stage_id" uuid NOT NULL,
    	"title" text NOT NULL,
    	"kind" "deal_kind" DEFAULT 'retainer' NOT NULL,
    	"value_cents" integer,
    	"expected_close_on" timestamp with time zone,
    	"owner_user_id" uuid,
    	"source" "lead_source",
    	"next_action" text,
    	"next_action_on" timestamp with time zone,
    	"status" "deal_status" DEFAULT 'open' NOT NULL,
    	"lost_reason" text,
    	"closed_at" timestamp with time zone,
    	"notes" text,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
    	CONSTRAINT "deal_title_not_empty" CHECK (length(trim("deals"."title")) > 0),
    	CONSTRAINT "deal_value_not_negative" CHECK ("deals"."value_cents" IS NULL OR "deals"."value_cents" >= 0),
    	CONSTRAINT "deal_closed_matches_status" CHECK (("deals"."status" = 'open') = ("deals"."closed_at" IS NULL)),
    	CONSTRAINT "deal_lost_has_reason" CHECK ("deals"."status" <> 'lost' OR length(trim(COALESCE("deals"."lost_reason", ''))) > 0),
    	CONSTRAINT "deal_reason_only_when_lost" CHECK ("deals"."status" = 'lost' OR "deals"."lost_reason" IS NULL),
    	CONSTRAINT "deal_next_action_complete" CHECK ((length(trim(COALESCE("deals"."next_action", ''))) > 0) = ("deals"."next_action_on" IS NOT NULL))
    );


    CREATE TABLE "pipeline_stages" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"name" text NOT NULL,
    	"sort_order" integer DEFAULT 0 NOT NULL,
    	"probability_percent" integer DEFAULT 50 NOT NULL,
    	"description" text,
    	"active" boolean DEFAULT true NOT NULL,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
    	CONSTRAINT "stage_name_not_empty" CHECK (length(trim("pipeline_stages"."name")) > 0),
    	CONSTRAINT "stage_probability_valid" CHECK ("pipeline_stages"."probability_percent" >= 0 AND "pipeline_stages"."probability_percent" <= 100)
    );


    ALTER TABLE "activities" ADD COLUMN "deal_id" uuid;

    ALTER TABLE "deals" ADD CONSTRAINT "deals_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "deals" ADD CONSTRAINT "deals_contact_id_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "deals" ADD CONSTRAINT "deals_stage_id_pipeline_stages_id_fk" FOREIGN KEY ("stage_id") REFERENCES "public"."pipeline_stages"("id") ON DELETE restrict ON UPDATE no action;

    ALTER TABLE "deals" ADD CONSTRAINT "deals_owner_user_id_users_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;

    CREATE INDEX "deals_org_idx" ON "deals" USING btree ("organization_id");

    CREATE INDEX "deals_stage_idx" ON "deals" USING btree ("stage_id");

    CREATE INDEX "deals_owner_idx" ON "deals" USING btree ("owner_user_id");

    CREATE INDEX "deals_status_idx" ON "deals" USING btree ("status");

    CREATE INDEX "deals_next_action_idx" ON "deals" USING btree ("next_action_on");

    CREATE INDEX "pipeline_stages_order_idx" ON "pipeline_stages" USING btree ("sort_order");

    CREATE UNIQUE INDEX "pipeline_stages_name_idx" ON "pipeline_stages" USING btree ("name");

    ALTER TABLE "activities" ADD CONSTRAINT "activities_deal_id_deals_id_fk" FOREIGN KEY ("deal_id") REFERENCES "public"."deals"("id") ON DELETE set null ON UPDATE no action;

    CREATE INDEX "activities_deal_idx" ON "activities" USING btree ("deal_id");


    -- Row Level Security, net als op alle andere tabellen. Zie 0007_rls: de
    -- publieke REST-API van Supabase staat anders open voor iedereen met de
    -- anon-key, en een pijplijn met bedragen en klantnamen wil je daar niet in
    -- hebben. Er komen met opzet geen policies bij; zonder policy mag een rol
    -- die niet de eigenaar is helemaal niets.
    ALTER TABLE "pipeline_stages" ENABLE ROW LEVEL SECURITY;

    ALTER TABLE "deals" ENABLE ROW LEVEL SECURITY;


    -- Vijf fases om mee te beginnen. Alleen als de tabel nog leeg is: draait dit
    -- bestand een tweede keer, of heeft iemand de namen al aangepast, dan blijft
    -- staan wat er staat.
    INSERT INTO "pipeline_stages" ("name", "sort_order", "probability_percent", "description")
    SELECT * FROM (VALUES
      ('Nieuw', 1, 10, 'Er is contact geweest, meer weten we nog niet.'),
      ('Contact opgenomen', 2, 20, 'Gebeld of gemaild, gesprek staat nog niet.'),
      ('Gekwalificeerd', 3, 40, 'We weten wat ze zoeken en het past bij ons.'),
      ('Voorstel verstuurd', 4, 65, 'De offerte ligt bij de klant.'),
      ('Onderhandeling', 5, 85, 'Over de inhoud of de prijs wordt nog gesproken.')
    ) AS nieuw(name, sort_order, probability_percent, description)
    WHERE NOT EXISTS (SELECT 1 FROM "pipeline_stages");

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('23d46d7f2845bee09d420031993cd07dd47aff06d6fd209a9c70ef09257340ac', 1789545656715);
    RAISE NOTICE 'Toegepast: 0020_salespijplijn.';
  END IF;
END $jr_0020_salespijplijn$;

-- ---------------------------------------------------------------------------
-- 0021_salarishuis
-- ---------------------------------------------------------------------------

DO $jr_0021_salarishuis$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = 'f854d921caf18e266b26af81109de62f2259ce3968f8fbf42bda18ccb7b90849') THEN
    RAISE NOTICE 'Overgeslagen: 0021_salarishuis stond er al.';
  ELSE
    -- Het salarishuis: schalen, tredes en de bedragen die daaruit volgen.
    --
    -- Twee tabellen in plaats van een tabel met alle 65 bedragen erin. Reden:
    -- het huis is een formule en geen lijst. Zet je de uitkomsten neer, dan
    -- moet je bij elke indexering vijfenzestig regels bijwerken en is er geen
    -- manier om te zien of ze onderling nog kloppen.
    --
    -- Elke indexering is een NIEUW huis met een eigen ingangsdatum. Het oude
    -- blijft staan, want anders verandert met terugwerkende kracht wat er vorig
    -- jaar is afgesproken.
    --
    -- De opslag per schaal is ten opzichte van de VORIGE schaal. Senior staat op
    -- 125%, en dat is 125% van Medior, niet van de grondslag. Zie het commentaar
    -- bij salary_scales in het schema; dit is de val van dit hele onderdeel.

    CREATE TABLE "salary_houses" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"effective_from" timestamp with time zone NOT NULL,
    	"base_cents" integer NOT NULL,
    	"step_increase_bp" integer NOT NULL,
    	"pension_allowance_bp" integer DEFAULT 1000 NOT NULL,
    	"holiday_allowance_bp" integer DEFAULT 800 NOT NULL,
    	"fulltime_hours_week_quarters" integer DEFAULT 4000 NOT NULL,
    	"holiday_hours_fulltime" integer DEFAULT 200 NOT NULL,
    	"minimum_hourly_cents" integer,
    	"note" text,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	"created_by_user_id" uuid,
    	CONSTRAINT "salary_house_base_positive" CHECK ("salary_houses"."base_cents" > 0),
    	CONSTRAINT "salary_house_step_valid" CHECK ("salary_houses"."step_increase_bp" >= 0 AND "salary_houses"."step_increase_bp" <= 10000),
    	CONSTRAINT "salary_house_pension_valid" CHECK ("salary_houses"."pension_allowance_bp" >= 0 AND "salary_houses"."pension_allowance_bp" <= 10000),
    	CONSTRAINT "salary_house_holiday_valid" CHECK ("salary_houses"."holiday_allowance_bp" >= 0 AND "salary_houses"."holiday_allowance_bp" <= 10000),
    	CONSTRAINT "salary_house_fulltime_valid" CHECK ("salary_houses"."fulltime_hours_week_quarters" > 0 AND "salary_houses"."fulltime_hours_week_quarters" <= 8000),
    	CONSTRAINT "salary_house_holiday_hours_valid" CHECK ("salary_houses"."holiday_hours_fulltime" >= 0 AND "salary_houses"."holiday_hours_fulltime" <= 2000),
    	CONSTRAINT "salary_house_minimum_valid" CHECK ("salary_houses"."minimum_hourly_cents" IS NULL OR "salary_houses"."minimum_hourly_cents" > 0)
    );


    CREATE TABLE "salary_scales" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"house_id" uuid NOT NULL,
    	"name" text NOT NULL,
    	"sort_order" integer NOT NULL,
    	"multiplier_bp" integer NOT NULL,
    	"steps" integer NOT NULL,
    	CONSTRAINT "salary_scale_name_not_empty" CHECK (length(trim("salary_scales"."name")) > 0),
    	CONSTRAINT "salary_scale_order_positive" CHECK ("salary_scales"."sort_order" > 0),
    	CONSTRAINT "salary_scale_multiplier_valid" CHECK ("salary_scales"."multiplier_bp" > 0 AND "salary_scales"."multiplier_bp" <= 100000),
    	CONSTRAINT "salary_scale_steps_valid" CHECK ("salary_scales"."steps" > 0 AND "salary_scales"."steps" <= 100)
    );


    ALTER TABLE "salary_houses" ADD CONSTRAINT "salary_houses_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "salary_scales" ADD CONSTRAINT "salary_scales_house_id_salary_houses_id_fk" FOREIGN KEY ("house_id") REFERENCES "public"."salary_houses"("id") ON DELETE cascade ON UPDATE no action;

    CREATE UNIQUE INDEX "salary_houses_date_idx" ON "salary_houses" USING btree ("effective_from");

    CREATE UNIQUE INDEX "salary_scales_order_idx" ON "salary_scales" USING btree ("house_id","sort_order");

    CREATE UNIQUE INDEX "salary_scales_name_idx" ON "salary_scales" USING btree ("house_id","name");


    -- Row Level Security, net als op alle andere tabellen. Zie 0007_rls: de
    -- publieke REST-API van Supabase staat anders open voor iedereen met de
    -- anon-key, en salarisschalen horen daar niet in. Geen policies: zonder
    -- policy mag een rol die niet de eigenaar is helemaal niets.
    ALTER TABLE "salary_houses" ENABLE ROW LEVEL SECURITY;

    ALTER TABLE "salary_scales" ENABLE ROW LEVEL SECURITY;


    -- Het huis van 2026 zoals het nu in de sheet staat. Alleen als er nog geen
    -- huis is: draait dit bestand een tweede keer, of is er al iets aangepast,
    -- dan blijft staan wat er staat.
    --
    -- De grondslag is 2.578,00 fulltime bij 40 uur. Daarmee komt de hele tabel
    -- van 65 tredes op de euro uit; zie de test bij src/lib/salarishuis.ts.
    --
    -- Het minimumuurloon staat er bewust bij en bewust als los getal: het gaat
    -- elk halfjaar omhoog, sneller dan de grondslag. Junior trede 1 komt uit op
    -- ongeveer 14,87 per uur en zit daar dus vlak boven.
    INSERT INTO "salary_houses" (
      "effective_from", "base_cents", "step_increase_bp", "pension_allowance_bp",
      "holiday_allowance_bp", "fulltime_hours_week_quarters", "holiday_hours_fulltime",
      "minimum_hourly_cents", "note"
    )
    SELECT '2026-01-01T00:00:00Z'::timestamptz, 257800, 150, 1000, 800, 4000, 200, 1471,
           'Salarishuis 2026. Minimumuurloon controleren bij elke halfjaarlijkse wijziging.'
    WHERE NOT EXISTS (SELECT 1 FROM "salary_houses");


    INSERT INTO "salary_scales" ("house_id", "name", "sort_order", "multiplier_bp", "steps")
    SELECT h.id, s.name, s.sort_order, s.multiplier_bp, s.steps
    FROM "salary_houses" h
    CROSS JOIN (VALUES
      ('Junior', 1, 10000, 15),
      ('Medior', 2, 11500, 20),
      ('Senior', 3, 12500, 30)
    ) AS s(name, sort_order, multiplier_bp, steps)
    WHERE h."effective_from" = '2026-01-01T00:00:00Z'::timestamptz
      AND NOT EXISTS (SELECT 1 FROM "salary_scales" x WHERE x."house_id" = h.id);

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('f854d921caf18e266b26af81109de62f2259ce3968f8fbf42bda18ccb7b90849', 1789742093952);
    RAISE NOTICE 'Toegepast: 0021_salarishuis.';
  END IF;
END $jr_0021_salarishuis$;

-- ---------------------------------------------------------------------------
-- 0022_werving
-- ---------------------------------------------------------------------------

DO $jr_0022_werving$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = '92bd123367c560bad90fbeafde4bbcd33cd830524886741bb75159cff74cf6d0') THEN
    RAISE NOTICE 'Overgeslagen: 0022_werving stond er al.';
  ELSE
    -- Werving: vacatures en kandidaten.
    --
    -- Het mechanisme is hetzelfde als bij de salespijplijn - niet het bord met
    -- fases maar de volgende actie - met een verschil dat zwaarder weegt. Een
    -- deal die blijft liggen kost geld; een kandidaat die blijft liggen zit drie
    -- weken op antwoord te wachten en vertelt dat door.
    --
    -- Twee dingen die de database afdwingt in plaats van dat ze afhangen van
    -- discipline:
    --
    --   1. Een afgesloten kandidaat heeft een einddatum EN een bewaartermijn.
    --      Zonder die regel loopt de termijn nooit af voor wie vergeten is af te
    --      sluiten, en dan bewaar je sollicitatiegegevens tot in de eeuwigheid.
    --
    --   2. Een volgende actie heeft altijd een datum, en andersom. Een voornemen
    --      zonder datum is geen afspraak.
    --
    -- Er staat met opzet geen geboortedatum, leeftijd, foto of nationaliteit bij
    -- een kandidaat.

    CREATE TYPE "public"."candidate_source" AS ENUM('website', 'linkedin', 'indeed', 'school', 'doorverwijzing', 'zelf_benaderd', 'open_sollicitatie', 'anders');

    CREATE TYPE "public"."candidate_status" AS ENUM('nieuw', 'in_gesprek', 'tweede_gesprek', 'aanbod', 'aangenomen', 'afgewezen', 'afgehaakt');

    CREATE TYPE "public"."vacancy_kind" AS ENUM('dienstverband', 'stage', 'freelance');

    CREATE TYPE "public"."vacancy_status" AS ENUM('concept', 'open', 'gepauzeerd', 'vervuld', 'ingetrokken');

    CREATE TABLE "candidates" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"vacancy_id" uuid,
    	"name" text NOT NULL,
    	"first_name" text,
    	"infix" text,
    	"last_name" text,
    	"email" text,
    	"phone" text,
    	"linkedin_url" text,
    	"source" "candidate_source" DEFAULT 'website' NOT NULL,
    	"referred_by_user_id" uuid,
    	"school" text,
    	"study" text,
    	"status" "candidate_status" DEFAULT 'nieuw' NOT NULL,
    	"applied_on" timestamp with time zone DEFAULT now() NOT NULL,
    	"responded_on" timestamp with time zone,
    	"next_action" text,
    	"next_action_on" timestamp with time zone,
    	"notes" text,
    	"closed_on" timestamp with time zone,
    	"closed_reason" text,
    	"hired_user_id" uuid,
    	"retention_until" timestamp with time zone,
    	"retention_consent_on" timestamp with time zone,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
    	CONSTRAINT "candidate_name_not_empty" CHECK (length(trim("candidates"."name")) > 0),
    	CONSTRAINT "candidate_next_action_complete" CHECK ((length(trim(COALESCE("candidates"."next_action", ''))) > 0) = ("candidates"."next_action_on" IS NOT NULL)),
    	CONSTRAINT "candidate_closed_matches_status" CHECK (("candidates"."status" IN ('aangenomen', 'afgewezen', 'afgehaakt')) = ("candidates"."closed_on" IS NOT NULL)),
    	CONSTRAINT "candidate_retention_matches_closed" CHECK (("candidates"."closed_on" IS NULL) = ("candidates"."retention_until" IS NULL)),
    	CONSTRAINT "candidate_retention_after_closed" CHECK ("candidates"."retention_until" IS NULL OR "candidates"."retention_until" >= "candidates"."closed_on"),
    	CONSTRAINT "candidate_hired_only_when_hired" CHECK ("candidates"."hired_user_id" IS NULL OR "candidates"."status" = 'aangenomen'),
    	CONSTRAINT "candidate_responded_after_applied" CHECK ("candidates"."responded_on" IS NULL OR "candidates"."responded_on" >= "candidates"."applied_on")
    );


    CREATE TABLE "vacancies" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"title" text NOT NULL,
    	"kind" "vacancy_kind" DEFAULT 'dienstverband' NOT NULL,
    	"status" "vacancy_status" DEFAULT 'concept' NOT NULL,
    	"positions" integer DEFAULT 1 NOT NULL,
    	"owner_user_id" uuid,
    	"salary_scale_name" text,
    	"salary_step_min" integer,
    	"salary_step_max" integer,
    	"hours_week_quarters" integer,
    	"reason" text,
    	"description" text,
    	"opened_on" timestamp with time zone,
    	"closed_on" timestamp with time zone,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
    	CONSTRAINT "vacancy_title_not_empty" CHECK (length(trim("vacancies"."title")) > 0),
    	CONSTRAINT "vacancy_positions_valid" CHECK ("vacancies"."positions" > 0 AND "vacancies"."positions" <= 100),
    	CONSTRAINT "vacancy_hours_valid" CHECK ("vacancies"."hours_week_quarters" IS NULL OR ("vacancies"."hours_week_quarters" > 0 AND "vacancies"."hours_week_quarters" <= 8000)),
    	CONSTRAINT "vacancy_steps_ordered" CHECK ("vacancies"."salary_step_min" IS NULL OR "vacancies"."salary_step_max" IS NULL OR "vacancies"."salary_step_max" >= "vacancies"."salary_step_min"),
    	CONSTRAINT "vacancy_steps_positive" CHECK (("vacancies"."salary_step_min" IS NULL OR "vacancies"."salary_step_min" > 0) AND ("vacancies"."salary_step_max" IS NULL OR "vacancies"."salary_step_max" > 0)),
    	CONSTRAINT "vacancy_closed_after_opened" CHECK ("vacancies"."closed_on" IS NULL OR "vacancies"."opened_on" IS NULL OR "vacancies"."closed_on" >= "vacancies"."opened_on")
    );


    ALTER TABLE "candidates" ADD CONSTRAINT "candidates_vacancy_id_vacancies_id_fk" FOREIGN KEY ("vacancy_id") REFERENCES "public"."vacancies"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "candidates" ADD CONSTRAINT "candidates_referred_by_user_id_users_id_fk" FOREIGN KEY ("referred_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "candidates" ADD CONSTRAINT "candidates_hired_user_id_users_id_fk" FOREIGN KEY ("hired_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "vacancies" ADD CONSTRAINT "vacancies_owner_user_id_users_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;

    CREATE INDEX "candidates_vacancy_idx" ON "candidates" USING btree ("vacancy_id","status");

    CREATE INDEX "candidates_status_idx" ON "candidates" USING btree ("status");

    CREATE INDEX "candidates_retention_idx" ON "candidates" USING btree ("retention_until");

    CREATE INDEX "vacancies_status_idx" ON "vacancies" USING btree ("status");

    CREATE INDEX "vacancies_owner_idx" ON "vacancies" USING btree ("owner_user_id");


    -- Row Level Security, net als op alle andere tabellen. Zie 0007_rls: zonder
    -- dit staat de publieke REST-API van Supabase open voor iedereen met de
    -- anon-key, en sollicitatiegegevens horen daar al helemaal niet in. Geen
    -- policies: zonder policy mag een rol die niet de eigenaar is helemaal niets.
    ALTER TABLE "vacancies" ENABLE ROW LEVEL SECURITY;

    ALTER TABLE "candidates" ENABLE ROW LEVEL SECURITY;

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('92bd123367c560bad90fbeafde4bbcd33cd830524886741bb75159cff74cf6d0', 1789920106582);
    RAISE NOTICE 'Toegepast: 0022_werving.';
  END IF;
END $jr_0022_werving$;

-- ---------------------------------------------------------------------------
-- 0023_sollicitaties
-- ---------------------------------------------------------------------------

DO $jr_0023_sollicitaties$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = '87e5a375ac4ea5e4a9a5215788128438c25e4e7548de59d07571074aa7681800') THEN
    RAISE NOTICE 'Overgeslagen: 0023_sollicitaties stond er al.';
  ELSE
    -- Sollicitaties die via de website binnenkomen, met het cv erbij.
    --
    -- De bestanden staan in een eigen tabel met ON DELETE CASCADE op de
    -- kandidaat. Dat is hier geen detail maar de kern: loopt de bewaartermijn af
    -- en wordt de kandidaat gewist, dan gaat het cv vanzelf mee. Stond het
    -- bestand ergens anders, dan was er een tweede opruiming nodig die iemand
    -- vergeet - en dan bewaar je een cv van iemand die je allang uit je systeem
    -- had moeten hebben.

    CREATE TYPE "public"."candidate_document_kind" AS ENUM('cv', 'motivatie', 'overig');

    CREATE TABLE "candidate_documents" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"candidate_id" uuid NOT NULL,
    	"kind" "candidate_document_kind" DEFAULT 'cv' NOT NULL,
    	"content_type" text NOT NULL,
    	"bytes" integer NOT NULL,
    	"data" text NOT NULL,
    	"filename" text,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	CONSTRAINT "candidate_document_size_reasonable" CHECK ("candidate_documents"."bytes" > 0 AND "candidate_documents"."bytes" <= 5242880),
    	CONSTRAINT "candidate_document_type_allowed" CHECK ("candidate_documents"."content_type" IN (
            'application/pdf',
            'application/msword',
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
          ))
    );


    ALTER TABLE "candidates" ADD COLUMN "cv_source_url" text;

    ALTER TABLE "candidate_documents" ADD CONSTRAINT "candidate_documents_candidate_id_candidates_id_fk" FOREIGN KEY ("candidate_id") REFERENCES "public"."candidates"("id") ON DELETE cascade ON UPDATE no action;

    CREATE INDEX "candidate_documents_candidate_idx" ON "candidate_documents" USING btree ("candidate_id");


    -- Row Level Security, net als op alle andere tabellen. Zie 0007_rls. Zeker
    -- hier: dit zijn cv's van mensen die bij ons solliciteerden.
    ALTER TABLE "candidate_documents" ENABLE ROW LEVEL SECURITY;

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('87e5a375ac4ea5e4a9a5215788128438c25e4e7548de59d07571074aa7681800', 1789926158525);
    RAISE NOTICE 'Toegepast: 0023_sollicitaties.';
  END IF;
END $jr_0023_sollicitaties$;

-- ---------------------------------------------------------------------------
-- 0024_contracten
-- ---------------------------------------------------------------------------

DO $jr_0024_contracten$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = '83a2ef67fab3e131e8613fdbd4800982bd0ddffcb572b4a3ecef75ba5d7dde50') THEN
    RAISE NOTICE 'Overgeslagen: 0024_contracten stond er al.';
  ELSE
    -- De contractgenerator: sjablonen, functieprofielen en uitgeschreven contracten.
    --
    -- Een contract komt uit drie dingen: een sjabloon met artikelen, een
    -- functieprofiel met wat per functie verschilt, en de gegevens van deze ene
    -- persoon. Het resultaat wordt voluit bewaard - een oud contract verandert
    -- niet omdat iemand later een zin in het sjabloon heeft bijgewerkt.
    --
    -- De artikelen staan als losse rijen en niet als een lap tekst. Zo kan een
    -- artikel vervallen als de voorwaarde niet geldt, zonder dat iemand de
    -- nummering met de hand moet bijwerken.

    CREATE TYPE "public"."artikel_voorwaarde" AS ENUM('altijd', 'bepaalde_tijd', 'onbepaalde_tijd', 'proeftijd', 'relatiebeding', 'op_toeslag', 'pensioenregeling', 'vrijetijdsbudget', 'extra_afspraken');

    CREATE TYPE "public"."contract_soort" AS ENUM('proforma', 'definitief');

    CREATE TABLE "contract_template_articles" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"template_id" uuid NOT NULL,
    	"sort_order" integer NOT NULL,
    	"title" text NOT NULL,
    	"body" text NOT NULL,
    	"voorwaarde" "artikel_voorwaarde" DEFAULT 'altijd' NOT NULL,
    	CONSTRAINT "contract_article_title_not_empty" CHECK (length(trim("contract_template_articles"."title")) > 0),
    	CONSTRAINT "contract_article_body_not_empty" CHECK (length(trim("contract_template_articles"."body")) > 0)
    );


    CREATE TABLE "contract_templates" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"name" text NOT NULL,
    	"kind" "contract_type" NOT NULL,
    	"effective_from" timestamp with time zone NOT NULL,
    	"active" boolean DEFAULT true NOT NULL,
    	"intro" text,
    	"notes" text,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	CONSTRAINT "contract_template_name_not_empty" CHECK (length(trim("contract_templates"."name")) > 0)
    );


    CREATE TABLE "employer_settings" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"legal_name" text NOT NULL,
    	"registered_address" text NOT NULL,
    	"registered_postal_code" text NOT NULL,
    	"registered_city" text NOT NULL,
    	"work_address" text NOT NULL,
    	"work_postal_code" text NOT NULL,
    	"work_city" text NOT NULL,
    	"signatories" text NOT NULL,
    	"kvk_number" text,
    	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
    	CONSTRAINT "employer_name_not_empty" CHECK (length(trim("employer_settings"."legal_name")) > 0),
    	CONSTRAINT "employer_signatories_not_empty" CHECK (length(trim("employer_settings"."signatories")) > 0)
    );


    CREATE TABLE "generated_contracts" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"soort" "contract_soort" DEFAULT 'proforma' NOT NULL,
    	"template_id" uuid,
    	"job_profile_id" uuid,
    	"candidate_id" uuid,
    	"user_id" uuid,
    	"employee_name" text NOT NULL,
    	"employee_aanhef" "aanhef",
    	"employee_address" text,
    	"employee_postal_code" text,
    	"employee_city" text,
    	"employee_birth_date" timestamp with time zone,
    	"job_title" text NOT NULL,
    	"contract_type" "contract_type" NOT NULL,
    	"started_on" timestamp with time zone NOT NULL,
    	"ends_on" timestamp with time zone,
    	"duration_months" integer,
    	"probation_months" integer DEFAULT 0 NOT NULL,
    	"hours_week_quarters" integer NOT NULL,
    	"salary_scale_name" text,
    	"salary_step" integer,
    	"gross_monthly_cents" integer NOT NULL,
    	"op_allowance_cents" integer DEFAULT 0 NOT NULL,
    	"holiday_allowance_bp" integer DEFAULT 800 NOT NULL,
    	"holiday_hours_per_year" integer,
    	"aanzeggen_voor" timestamp with time zone,
    	"aangezegd_op" timestamp with time zone,
    	"body" text NOT NULL,
    	"summary" text,
    	"signed_on" timestamp with time zone,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	"created_by_user_id" uuid,
    	CONSTRAINT "contract_belongs_to_someone" CHECK ("generated_contracts"."candidate_id" IS NOT NULL OR "generated_contracts"."user_id" IS NOT NULL),
    	CONSTRAINT "contract_permanent_has_no_end" CHECK ("generated_contracts"."contract_type" <> 'onbepaalde_tijd' OR "generated_contracts"."ends_on" IS NULL),
    	CONSTRAINT "contract_ends_after_start" CHECK ("generated_contracts"."ends_on" IS NULL OR "generated_contracts"."ends_on" > "generated_contracts"."started_on"),
    	CONSTRAINT "contract_probation_valid" CHECK ("generated_contracts"."probation_months" >= 0 AND "generated_contracts"."probation_months" <= 2),
    	CONSTRAINT "contract_no_probation_when_short" CHECK ("generated_contracts"."probation_months" = 0 OR "generated_contracts"."contract_type" = 'onbepaalde_tijd' OR "generated_contracts"."duration_months" IS NULL OR "generated_contracts"."duration_months" > 6),
    	CONSTRAINT "contract_hours_valid" CHECK ("generated_contracts"."hours_week_quarters" > 0 AND "generated_contracts"."hours_week_quarters" <= 8000),
    	CONSTRAINT "contract_salary_positive" CHECK ("generated_contracts"."gross_monthly_cents" > 0),
    	CONSTRAINT "contract_body_not_empty" CHECK (length(trim("generated_contracts"."body")) > 0)
    );


    CREATE TABLE "job_profiles" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"title" text NOT NULL,
    	"active" boolean DEFAULT true NOT NULL,
    	"default_scale_name" text,
    	"default_hours_week_quarters" integer,
    	"has_relation_clause" boolean DEFAULT false NOT NULL,
    	"relation_clause_motivation" text,
    	"relation_clause_months" integer DEFAULT 12 NOT NULL,
    	"extra_clauses" text,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
    	CONSTRAINT "job_profile_title_not_empty" CHECK (length(trim("job_profiles"."title")) > 0),
    	CONSTRAINT "job_profile_relation_needs_motivation" CHECK ("job_profiles"."has_relation_clause" = false OR length(trim(COALESCE("job_profiles"."relation_clause_motivation", ''))) > 0),
    	CONSTRAINT "job_profile_relation_months_valid" CHECK ("job_profiles"."relation_clause_months" >= 0 AND "job_profiles"."relation_clause_months" <= 60)
    );


    ALTER TABLE "contract_template_articles" ADD CONSTRAINT "contract_template_articles_template_id_contract_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."contract_templates"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "generated_contracts" ADD CONSTRAINT "generated_contracts_template_id_contract_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."contract_templates"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "generated_contracts" ADD CONSTRAINT "generated_contracts_job_profile_id_job_profiles_id_fk" FOREIGN KEY ("job_profile_id") REFERENCES "public"."job_profiles"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "generated_contracts" ADD CONSTRAINT "generated_contracts_candidate_id_candidates_id_fk" FOREIGN KEY ("candidate_id") REFERENCES "public"."candidates"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "generated_contracts" ADD CONSTRAINT "generated_contracts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "generated_contracts" ADD CONSTRAINT "generated_contracts_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;

    CREATE UNIQUE INDEX "contract_template_articles_order_idx" ON "contract_template_articles" USING btree ("template_id","sort_order");

    CREATE INDEX "contract_templates_kind_idx" ON "contract_templates" USING btree ("kind","effective_from");

    CREATE INDEX "generated_contracts_candidate_idx" ON "generated_contracts" USING btree ("candidate_id");

    CREATE INDEX "generated_contracts_user_idx" ON "generated_contracts" USING btree ("user_id");

    CREATE INDEX "generated_contracts_aanzeggen_idx" ON "generated_contracts" USING btree ("aanzeggen_voor");

    CREATE UNIQUE INDEX "job_profiles_title_idx" ON "job_profiles" USING btree ("title");


    -- Row Level Security, net als op alle andere tabellen. Zie 0007_rls. Hier
    -- staan salarissen, adressen en geboortedatums in.
    ALTER TABLE "employer_settings" ENABLE ROW LEVEL SECURITY;

    ALTER TABLE "job_profiles" ENABLE ROW LEVEL SECURITY;

    ALTER TABLE "contract_templates" ENABLE ROW LEVEL SECURITY;

    ALTER TABLE "contract_template_articles" ENABLE ROW LEVEL SECURITY;

    ALTER TABLE "generated_contracts" ENABLE ROW LEVEL SECURITY;


    -- De gegevens van de werkgever. Het bezoekadres is het nieuwe kantoor aan de
    -- Aalbekerweg, dat per 1 oktober 2026 in gebruik gaat; de statutaire
    -- vestiging blijft de Klimmenerweg. In het contract van Voncken stonden die
    -- twee door elkaar - daarom zijn het nu twee velden.
    INSERT INTO "employer_settings" (
      "legal_name", "registered_address", "registered_postal_code", "registered_city",
      "work_address", "work_postal_code", "work_city", "signatories"
    )
    SELECT 'James Robinson B.V.', 'Klimmenerweg 8', '6336 AV', 'Hulsberg',
           'Aalbekerweg 4', '6336 AD', 'Hulsberg',
           'dhr. J. Coumans en dhr. J. Kikken'
    WHERE NOT EXISTS (SELECT 1 FROM "employer_settings");


    -- Een eerste functieprofiel, met de motivering die in het bestaande contract
    -- stond. Let op: die motivering is geschreven voor een marketing manager met
    -- een eigen portefeuille. Voor een andere functie hoort er een andere tekst
    -- te staan, anders valt het relatiebeding om.
    INSERT INTO "job_profiles" (
      "title", "default_scale_name", "has_relation_clause", "relation_clause_motivation",
      "relation_clause_months"
    )
    SELECT 'Marketing Manager', 'Medior', true,
           'De werknemer vervult de functie van Marketing Manager en krijgt uit dien hoofde een eigen portefeuille opdrachtgevers onder diens verantwoordelijkheid. De werknemer is voor die opdrachtgevers het primaire aanspreekpunt en beschikt daardoor over bedrijfsgevoelige kennis die niet publiek toegankelijk is: de marketingstrategie, budgetten en resultaten per opdrachtgever, de gehanteerde tarieven en retainerafspraken, en de persoonlijke relaties met beslissers bij die opdrachtgevers. Het bedrijfsmodel van werkgever berust op langjarige partnerships in plaats van losse opdrachten; het duurzame klantenbestand is daarmee het belangrijkste bedrijfsdebiet van werkgever. Wanneer werknemer die kennis en relaties na afloop van deze overeenkomst zou aanwenden ten behoeve van zichzelf of een derde, wordt de werkgever rechtstreeks in dat bedrijfsdebiet geraakt. Werkgever heeft dit belang afgewogen tegen het belang van werknemer bij vrije arbeidskeuze en de beperking daarom begrensd tot bestaande relaties van werkgever en tot een periode van twaalf maanden.',
           12
    WHERE NOT EXISTS (SELECT 1 FROM "job_profiles");


    -- Het sjabloon voor een arbeidsovereenkomst voor bepaalde tijd, overgenomen
    -- uit de overeenkomst die James Robinson nu gebruikt.
    --
    -- Drie dingen zijn bewust anders dan in het origineel:
    --
    --  1. De verwijzingen naar artikelnummers ("het bepaalde in 15.1 en 15.2")
    --     zijn vervangen door omschrijvingen. Artikelen kunnen vervallen als een
    --     voorwaarde niet geldt, en dan klopt een nummer niet meer.
    --  2. De motivering onder het relatiebeding is een plaatshouder geworden en
    --     staat bij het functieprofiel. In het origineel stond er een tekst die
    --     voor een marketing manager was geschreven.
    --  3. In het origineel stond "haar verantwoordelijkheid" en "Zij is" in een
    --     contract voor een man. Dat is vervangen door "de werknemer" en "diens".
    INSERT INTO "contract_templates" ("name", "kind", "effective_from", "intro")
    SELECT 'Arbeidsovereenkomst bepaalde tijd', 'bepaalde_tijd', '2026-01-01T00:00:00Z'::timestamptz,
           'Beste {{voornaam}},

    Wat fijn dat je bij James Robinson komt werken. Hieronder staat het contract; dit zijn de belangrijkste punten op een rij.

    - Je begint op {{ingangsdatum}} als {{functie}}.
    - {{duur_zin}}
    - Je werkt {{uren_per_week}} uur per week.
    - Je bruto maandsalaris is {{salaris}} ({{schaal_trede}}), plus {{vakantietoeslag_percent}}% vakantietoeslag.
    {{op_toeslag_zin}}- Je hebt recht op {{vakantie_uren}} uur vakantie per jaar.
    {{proeftijd_zin}}{{relatiebeding_zin}}
    Loop het rustig door en stel vooral vragen als iets niet duidelijk is. Liever nu dan later.

    Met vriendelijke groet,
    {{werkgever_ondertekenaars}}'
    WHERE NOT EXISTS (SELECT 1 FROM "contract_templates" WHERE "kind" = 'bepaalde_tijd');


    INSERT INTO "contract_template_articles" ("template_id", "sort_order", "title", "body", "voorwaarde")
    SELECT t.id, a.sort_order, a.title, a.body, a.voorwaarde::"artikel_voorwaarde"
    FROM "contract_templates" t
    CROSS JOIN (VALUES
      (1, 'Aard overeenkomst', 'Deze overeenkomst is een arbeidsovereenkomst in de zin van artikel 7:610 van het Burgerlijk Wetboek.

    Deze arbeidsovereenkomst is geen oproepovereenkomst in de zin van artikel 7:628a lid 9 en 10 van het Burgerlijk Wetboek.

    Op deze arbeidsovereenkomst is geen cao van toepassing. Werkgever heeft een Personeelshandboek / Bedrijfsreglement. Dit is van toepassing op de arbeidsovereenkomst. Werknemer heeft voorafgaand aan de ondertekening van deze arbeidsovereenkomst een exemplaar van het vigerend Personeelshandboek / Bedrijfsreglement ontvangen. Werknemer verklaart van de inhoud daarvan kennis te hebben genomen en het Personeelshandboek / Bedrijfsreglement te zullen naleven.', 'altijd'),
      (2, 'Ingangsdatum', 'De werknemer treedt op {{ingangsdatum}} in dienst van de werkgever.', 'altijd'),
      (3, 'Functie', 'De werknemer vervult de functie van {{functie}}.

    De werkgever kan van de werknemer verlangen ook andere werkzaamheden te verrichten dan die welke tot een normale uitoefening van de functie behoren, indien en voor zover deze andere werkzaamheden redelijkerwijs van de werknemer gevergd kunnen worden.', 'altijd'),
      (4, 'Standplaats', 'De overeengekomen werkzaamheden zullen gewoonlijk in c.q. vanuit de vestiging van de werkgever aan {{werkplek_adres}}, {{werkplek_postcode}} {{werkplek_plaats}} worden verricht.

    De werkgever behoudt zich het recht voor de werknemer over te plaatsen naar een andere vestiging, mocht zich deze situatie ooit voordoen.', 'altijd'),
      (5, 'Duur', 'De arbeidsovereenkomst wordt aangegaan voor bepaalde tijd, voor de duur van {{looptijd}}, ingaande op {{ingangsdatum}}. De arbeidsovereenkomst eindigt derhalve van rechtswege op {{einddatum}}, zonder dat opzegging is vereist en zonder dat daartoe toestemming van het UWV nodig is.

    Partijen zijn bevoegd de arbeidsovereenkomst tussentijds op te zeggen, met inachtneming van de wettelijke opzegtermijn. Voor de procedure voor beëindiging, daarin begrepen de vereisten en de (vaststelling van de) geldende opzegtermijnen welke werkgever en/of werknemer in acht dienen te nemen, wordt verwezen naar Titel 10 van Boek 7 van het Burgerlijk Wetboek en naar het Bedrijfsreglement / Personeelshandboek.

    De werkgever zal de werknemer uiterlijk één maand voor het einde van rechtswege schriftelijk informeren over het al dan niet voortzetten van de arbeidsovereenkomst en, bij voortzetting, over de voorwaarden waaronder (aanzegging conform artikel 7:668 van het Burgerlijk Wetboek).', 'bepaalde_tijd'),
      (6, 'Proeftijd', 'Voor deze arbeidsovereenkomst geldt een proeftijd van {{proeftijd}}, ingaande op de eerste dag van het dienstverband. Gedurende de proeftijd zijn zowel werkgever als werknemer bevoegd de arbeidsovereenkomst met onmiddellijke ingang te beëindigen.', 'proeftijd'),
      (7, 'Arbeidstijd', 'De arbeidsovereenkomst wordt aangegaan voor {{uren_per_week}} uur per week.

    De dagen en tijden waarop de arbeid dient te worden verricht worden bepaald door de werkgever, welke daarbij, zoveel als de eisen van een goede bedrijfsvoering toelaten, rekening houdt met de wensen van de werknemer.

    De werknemer werkt in beginsel de overeengekomen vaste arbeidsduur per week. De werknemer is tevens bereid om extra uren te werken indien de werkgever hierom verzoekt. Eventueel meer gewerkte uren worden of in geld of in verlof (tijd voor tijd) vergoed tegen 100%, een en ander in overleg tussen werkgever en werknemer, en voor zover de tijd-voor-tijd-regeling wettelijk is toegestaan.', 'altijd'),
      (8, 'Salaris', 'Het salaris bedraagt ten tijde van het aangaan van de overeenkomst bruto {{salaris}} per maand ({{schaal_trede}}) bij een arbeidsduur van {{uren_per_week}} uur per week, exclusief {{vakantietoeslag_percent}}% vakantietoeslag.

    Het netto salaris zal maandelijks tegen het einde van de maand uitbetaald worden op een door de werknemer aan te wijzen bank- of postrekening.

    De werknemer stemt ermee in dat de loonstrook door de werkgever op elektronische wijze kan worden verstrekt.', 'altijd'),
      (9, 'Arbeidsongeschiktheid', 'In geval van arbeidsongeschiktheid dient de werknemer dit vóór aanvang van de arbeidstijd bij de werkgever te melden.

    De werknemer is verplicht zich te onderwerpen aan de controlevoorschriften ter zake van ziekteverzuim, welke door of namens de werkgever zijn of zullen worden vastgesteld.

    Bij arbeidsongeschiktheid geldt de wettelijke loondoorbetalingsverplichting. Gedurende de 1e 52 weken bedraagt dit 100% van het bruto loon waarbij het loon niet lager mag zijn dan het voorgeschreven minimumloon. Gedurende de 2e 52 weken bedraagt de loondoorbetalingsverplichting 70% zonder de ondergrens van het minimumloon. Ziektegevallen welke elkaar opvolgen binnen 4 weken worden als één ziektegeval beschouwd.

    Bij niet-nakoming van de controlevoorschriften is de werkgever bevoegd tot opschorting van de betaling van het loon op grond van het bepaalde in artikel 7:629 lid 6 van het Burgerlijk Wetboek.', 'altijd'),
      (10, 'Vakantie', 'Aan de werknemer wordt een recht op vakantie met behoud van salaris toegekend naar evenredigheid van het aantal gewerkte uren. Uitgangspunt daarbij is een recht op vakantie bij een fulltime dienstbetrekking van {{vakantiedagen_fulltime}} dagen ({{vakantie_uren_fulltime}} uur) per kalenderjaar. Bij een arbeidsduur van {{uren_per_week}} uur per week komt dit neer op {{vakantie_uren}} uur vakantie per kalenderjaar.

    Werknemer heeft, onverminderd de verlofaanspraken uit hoofde van deze arbeidsovereenkomst, recht op de vormen van verlof zoals genoemd in de Wet arbeid en zorg, indien en voor zover door werknemer voldaan wordt aan de voorwaarden die deze wet (en/of een toekomstige vervangende regeling van deze wet) daaraan stelt. De rechten van werknemer op overig betaald en onbetaald verlof staan vermeld in het Personeelshandboek / Bedrijfsreglement.', 'altijd'),
      (11, 'Vakantietoeslag', 'Aan de werknemer zal {{vakantietoeslag_percent}}% van het bruto salaris als vakantietoeslag worden uitgekeerd.

    De betaling van de vakantietoeslag lopende over de periode van 1 juni tot en met 31 mei zal plaatsvinden in de maand mei.', 'altijd'),
      (12, 'Beëindiging', 'Bij beëindiging van de arbeidsovereenkomst zal verrekening van te veel dan wel te weinig opgenomen vakantiedagen en te veel dan wel te weinig uitbetaalde vakantietoeslag geschieden door inhouding op dan wel uitbetaling bij het laatste maandsalaris.', 'altijd'),
      (13, 'Pensioen', 'Er is geen pensioenregeling overeengekomen. De werknemer ontvangt ter compensatie een bruto OP-toeslag van {{op_toeslag_percent}}% over het vaste bruto maandloon, t.w.v. bruto {{op_toeslag_bedrag}} per maand. Over de OP-toeslag wordt geen vakantiegeld uitbetaald. Indien in de toekomst een pensioenregeling wordt overeengekomen, dan komt deze OP-toeslag te vervallen.', 'op_toeslag'),
      (14, 'Geheimhouding', 'De werknemer erkent dat aan de werknemer door de werkgever geheimhouding is opgelegd van alle bijzonderheden van het bedrijf van de werkgever en de cliënten van de werkgever betreffende, of daarmee verband houdende.

    Het is aan de werknemer verboden om hetzij tijdens de duur van de arbeidsovereenkomst, hetzij erna op enigerlei wijze, direct of indirect in welke vorm ook, mededelingen te doen van of aangaande het bedrijf van de werkgever alsmede van of aangaande de cliënten van de werkgever.

    Bij overtreding van de in dit artikel vervatte verboden verbeurt de werknemer aan de werkgever een dadelijk en ineens zonder sommatie of ingebrekestelling opeisbare boete van € 1.750,00 voor elke overtreding, zonder dat de werkgever gehouden zal zijn schade te bewijzen en onverminderd het recht van de werkgever om in plaats van deze boete een schadevergoeding te eisen.', 'altijd'),
      (15, 'Verbod van nevenwerkzaamheden', 'Het is de werknemer verboden gedurende de loop van de arbeidsovereenkomst nevenwerkzaamheden te verrichten voor een andere werkgever of opdrachtgever, direct of indirect, en zaken te doen of diensten te verlenen voor eigen rekening (al dan niet tegen vergoeding), behoudens voorafgaande schriftelijke toestemming van de werkgever. De werkgever zal deze toestemming niet onthouden, tenzij daarvoor een objectieve rechtvaardigingsgrond bestaat.

    Indien de werknemer arbeidsongeschikt wordt als gevolg van nevenwerkzaamheden die op grond van dit artikel zijn verboden, zal de werkgever gerechtigd zijn de arbeidsovereenkomst op die grond te doen eindigen althans zal de werkgever op grond van wanprestatie van de werknemer niet gehouden zijn tot doorbetaling van loon.', 'altijd'),
      (16, 'Relatiebeding', 'Het is werknemer niet toegestaan om gedurende een periode van {{relatiebeding_maanden}} maanden na het einde van de arbeidsovereenkomst op enige wijze zakelijke betrekkingen aan te gaan of te onderhouden met (voormalige) relaties van werkgever, behoudens de voorafgaande schriftelijke toestemming van de werkgever, ongeacht op wiens initiatief deze betrekkingen en/of contacten tot stand zijn gekomen. Van een dergelijke relatie is sprake als werkgever in het jaar voorafgaande aan de beëindiging van deze overeenkomst zakelijke contacten met deze relatie heeft onderhouden, dan wel getracht heeft deze tot stand te doen komen. Tijdens het dienstverband is het ook niet toegestaan om voor eigen rekening of in een dienstverband elders contacten te onderhouden met, dan wel diensten te leveren aan, klanten van de werkgever.

    Werkgever acht dit beding noodzakelijk vanwege de volgende zwaarwegende bedrijfsbelangen. {{relatiebeding_motivering}}

    Bij overtreding van het in dit artikel bepaalde verbeurt de werknemer aan de werkgever een dadelijk en ineens zonder sommatie of ingebrekestelling opeisbare boete van € 2.500,00 per overtreding en € 250,00 voor elke dag dat de overtreding voortduurt, zonder dat de werkgever gehouden zal zijn schade te bewijzen, onverminderd het recht van de werkgever om in plaats van deze boete een schadevergoeding te eisen.', 'relatiebeding'),
      (17, 'Bestemming boetes', 'De in deze overeenkomst opgenomen boetes komen ten goede aan de werkgever.

    Als de boete ziet op een niet-nakoming van het relatiebeding, dan is deze rechtstreeks aan de werkgever verschuldigd en strekt deze tot persoonlijk voordeel. Hiermee wordt uitdrukkelijk afgeweken van artikel 7:650 lid 3-5 BW.', 'altijd'),
      (18, 'Intellectueel eigendomsbeding', 'Alle (intellectuele eigendoms)-rechten vallen op basis van de Auteurswet exclusief en in onverdeelde eigendom van werkgever. Werknemer is gehouden om mee te werken aan het overdragen van de auteursrechten aan de werkgever, van alle werken die zijn ontstaan, bedacht, vervaardigd of anderszins tot stand zijn gekomen bij de uitvoering van de werkzaamheden door werknemer onder deze overeenkomst. Dit gaat om behaalde resultaten die alleen of in samenwerking met anderen tot stand zijn gekomen in het kader van de arbeidsovereenkomst. Dergelijke resultaten omvatten ook werken die niet behoorden tot de bedongen werkzaamheden van de werknemer.', 'altijd'),
      (19, 'Sociale zekerheid en verzekeringen', 'De werknemer is verzekerd tegen arbeidsongeschiktheid (WGA), werkloosheid (WW), ziekte (Zw) en ontvangt een uitkering gedurende zwangerschaps-/bevallingsverlof (WAZO) en betaald ouderschapsverlof.

    De eventuele premies voor deze verzekeringen worden door de werkgever betaald aan de Belastingdienst / UWV en ingehouden op het bruto loon van de werknemer.

    Werkgever heeft ten behoeve van werknemer een ziekteverzuimverzekering en een bedrijfsongevallenverzekering afgesloten en, indien noodzakelijk, een beroepsaansprakelijkheidsverzekering. De premies worden door werkgever voldaan.', 'altijd'),
      (20, 'Algemene Verordening Gegevensbescherming', 'Vanuit de Algemene Verordening Gegevensbescherming (AVG) draagt de werkgever de informatieverplichting jegens werknemer over de verwerking van de persoonsgegevens van werknemer.

    Werkgever heeft, in hetgeen gesteld wordt in het vorige lid van dit artikel, een verklaring opgesteld waarmee werkgever voldoet aan haar verplichting jegens werknemer op het gebied van de AVG (hierna: AVG-verklaring).

    Werkgever legt de AVG-verklaring (als bijlage bij deze Overeenkomst) voor aan werknemer.

    Werknemer dient deze AVG-verklaring in te vullen en te ondertekenen, en levert deze in voor de datum van indiensttreding bij werkgever.', 'altijd'),
      (21, 'Overige afspraken', 'Aan de werknemer wordt een budget toegekend van € 100,00 per jaar voor vrijetijdsbesteding bij klanten van James Robinson. Dit bedrag kan achteraf bij werkgever worden gedeclareerd.', 'vrijetijdsbudget'),
      (22, 'Aanvullende afspraken bij deze functie', '{{extra_afspraken}}', 'extra_afspraken'),
      (23, 'Afwijkingen en aanpassingen', 'Deze arbeidsovereenkomst wordt geacht een volledige weergave te bevatten van de afspraken ter zake tussen partijen, zoals die bestaan op het moment van de ondertekening van de overeenkomst.

    Aanvullingen op, en afwijkingen van deze arbeidsovereenkomst zullen alleen geldig zijn indien en voor zover zij schriftelijk tussen partijen zijn overeengekomen, of schriftelijk door de werkgever zijn bevestigd.

    De werknemer gaat akkoord met het personeelshandboek en eventuele wijzigingen/uitbreidingen die in de toekomst worden doorgevoerd in desbetreffende handboek.', 'altijd'),
      (24, 'Eenzijdig wijzigingsbeding', 'De in deze overeenkomst van werkgever opgenomen (arbeids-)voorwaarden kunnen binnen de grenzen van redelijkheid door werkgever eenzijdig gewijzigd worden, indien de omstandigheden daartoe naar zijn oordeel aanleiding geven.

    Werknemer verplicht zich medewerking te verlenen aan voorstellen van werkgever die verband houden met gewijzigde werk- en/of bedrijfsomstandigheden, tenzij aanvaarding van die voorstellen in redelijkheid niet van werknemer kan worden gevraagd.

    In geval dat enige bepaling van deze overeenkomst door de bevoegde rechter nietig of anderszins onverbindend wordt verklaard, blijven de overige bepalingen van deze overeenkomst onverkort van kracht. Partijen zullen zich inspannen de nietig verklaarde bepaling te vervangen door een geldende bepaling, welke zoveel mogelijk bij de nietig verklaarde bepaling zal aansluiten.', 'altijd'),
      (25, 'Toepasselijk recht / bevoegde rechter', 'Op deze arbeidsovereenkomst is het Nederlandse recht bij uitsluiting van ieder ander rechtsstelsel van toepassing.

    De Nederlandse rechter is bij uitsluiting van ieder ander bevoegd tot beslechting van geschillen voortvloeiend uit deze overeenkomst.', 'altijd'),
      (26, 'Verstrekking kopie arbeidsovereenkomst', 'Door ondertekening van deze overeenkomst verklaart de werknemer een kopie van deze overeenkomst en het vigerende Personeelshandboek / Bedrijfsreglement te hebben ontvangen.', 'altijd')
    ) AS a(sort_order, title, body, voorwaarde)
    WHERE t."kind" = 'bepaalde_tijd'
      AND NOT EXISTS (SELECT 1 FROM "contract_template_articles" x WHERE x."template_id" = t.id);

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('83a2ef67fab3e131e8613fdbd4800982bd0ddffcb572b4a3ecef75ba5d7dde50', 1789943874994);
    RAISE NOTICE 'Toegepast: 0024_contracten.';
  END IF;
END $jr_0024_contracten$;

-- ---------------------------------------------------------------------------
-- 0025_contract-opmerkingen
-- ---------------------------------------------------------------------------

DO $jr_0025_contract_opmerkingen$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = 'a13c877860523657ddfd9968c521d54e82622f5993b928a905a9cfd7da6382fc') THEN
    RAISE NOTICE 'Overgeslagen: 0025_contract-opmerkingen stond er al.';
  ELSE
    -- Waarschuwingen bij een contract bewaren.
    --
    -- De generator rekent uit dat de proeftijd is teruggebracht, dat er
    -- uiterlijk op een bepaalde datum moet worden aangezegd, of dat er geen
    -- relatiebeding in komt. Die waarschuwingen stonden alleen tijdens het
    -- opstellen in beeld en waren daarna weg - terwijl je ze juist een maand
    -- later nodig hebt.

    ALTER TABLE "generated_contracts" ADD COLUMN "remarks" text;

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('a13c877860523657ddfd9968c521d54e82622f5993b928a905a9cfd7da6382fc', 1789944496355);
    RAISE NOTICE 'Toegepast: 0025_contract-opmerkingen.';
  END IF;
END $jr_0025_contract_opmerkingen$;

-- ---------------------------------------------------------------------------
-- 0026_campagnebriefings
-- ---------------------------------------------------------------------------

DO $jr_0026_campagnebriefings$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = 'ed8f795e3c215238284b2b2bef143873d5c5754e1dfbbb0e8bcaec8bfb934c07') THEN
    RAISE NOTICE 'Overgeslagen: 0026_campagnebriefings stond er al.';
  ELSE
    CREATE TYPE "public"."budget_mode" AS ENUM('berekend', 'vast');

    CREATE TYPE "public"."campaign_kind" AS ENUM('retainer', 'project');

    CREATE TYPE "public"."campaign_status" AS ENUM('concept', 'voorstel', 'akkoord', 'afgerond');

    CREATE TYPE "public"."channel_status" AS ENUM('bestaat', 'maken');

    CREATE TABLE "campaign_audiences" (
    	"campaign_id" uuid NOT NULL,
    	"audience_id" uuid NOT NULL,
    	CONSTRAINT "campaign_audiences_campaign_id_audience_id_pk" PRIMARY KEY("campaign_id","audience_id")
    );


    CREATE TABLE "campaign_channels" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"campaign_id" uuid NOT NULL,
    	"position" integer DEFAULT 0 NOT NULL,
    	"kind" text NOT NULL,
    	"quantity" text,
    	"note" text,
    	"status" "channel_status" DEFAULT 'maken' NOT NULL
    );


    CREATE TABLE "campaign_contacts" (
    	"campaign_id" uuid NOT NULL,
    	"contact_id" uuid NOT NULL,
    	CONSTRAINT "campaign_contacts_campaign_id_contact_id_pk" PRIMARY KEY("campaign_id","contact_id")
    );


    CREATE TABLE "campaign_kpis" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"campaign_id" uuid NOT NULL,
    	"position" integer DEFAULT 0 NOT NULL,
    	"label" text NOT NULL,
    	"date_on" timestamp with time zone,
    	"target_quantity" integer NOT NULL,
    	"price_cents" integer,
    	CONSTRAINT "kpi_quantity_positive" CHECK ("campaign_kpis"."target_quantity" > 0),
    	CONSTRAINT "kpi_price_valid" CHECK ("campaign_kpis"."price_cents" IS NULL OR "campaign_kpis"."price_cents" >= 0)
    );


    CREATE TABLE "campaign_timeline" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"campaign_id" uuid NOT NULL,
    	"due_on" timestamp with time zone,
    	"description" text NOT NULL,
    	"assignee_user_id" uuid,
    	"assignee_label" text,
    	"clickup_task_id" text,
    	CONSTRAINT "timeline_description_not_empty" CHECK (length(trim("campaign_timeline"."description")) > 0)
    );


    CREATE TABLE "campaign_versions" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"campaign_id" uuid NOT NULL,
    	"version" integer NOT NULL,
    	"status" "campaign_status" NOT NULL,
    	"snapshot" jsonb NOT NULL,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	"created_by_user_id" uuid
    );


    CREATE TABLE "campaigns" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"organization_id" uuid NOT NULL,
    	"title" text NOT NULL,
    	"status" "campaign_status" DEFAULT 'concept' NOT NULL,
    	"kind" "campaign_kind",
    	"marketing_manager_id" uuid,
    	"summary" text,
    	"goal_sentence" text,
    	"result_definition" text,
    	"budget_mode" "budget_mode" DEFAULT 'berekend' NOT NULL,
    	"fixed_budget_cents" integer,
    	"budget_note" text,
    	"kpi_notes" text,
    	"offer_what" text,
    	"offer_message" text,
    	"offer_why_now" text,
    	"offer_not_promised" text,
    	"region" text,
    	"exclusions" text,
    	"audience_notes" text,
    	"start_on" timestamp with time zone,
    	"end_on" timestamp with time zone,
    	"planning_notes" text,
    	"client_does" text,
    	"agreement_notes" text,
    	"background_previous" text,
    	"background_risks" text,
    	"units_per_conversion_hundredths" integer DEFAULT 100 NOT NULL,
    	"conversion_rate_bp" integer,
    	"click_through_rate_bp" integer,
    	"cpm_cents" integer,
    	"buffer_bp" integer DEFAULT 2000 NOT NULL,
    	"source_units" text,
    	"source_conversion" text,
    	"source_click_through" text,
    	"source_cpm" text,
    	"assumption_notes" text,
    	"proposal_fields" text[] DEFAULT ARRAY[]::text[] NOT NULL,
    	"version" integer DEFAULT 0 NOT NULL,
    	"clickup_task_id" text,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
    	"created_by_user_id" uuid,
    	CONSTRAINT "campaign_title_not_empty" CHECK (length(trim("campaigns"."title")) > 0),
    	CONSTRAINT "campaign_units_positive" CHECK ("campaigns"."units_per_conversion_hundredths" > 0),
    	CONSTRAINT "campaign_rates_valid" CHECK (("campaigns"."conversion_rate_bp" IS NULL OR "campaigns"."conversion_rate_bp" BETWEEN 1 AND 10000)
              AND ("campaigns"."click_through_rate_bp" IS NULL OR "campaigns"."click_through_rate_bp" BETWEEN 1 AND 10000)
              AND "campaigns"."buffer_bp" BETWEEN 0 AND 10000),
    	CONSTRAINT "campaign_fixed_budget" CHECK ("campaigns"."fixed_budget_cents" IS NULL OR "campaigns"."fixed_budget_cents" > 0),
    	CONSTRAINT "campaign_period" CHECK ("campaigns"."start_on" IS NULL OR "campaigns"."end_on" IS NULL OR "campaigns"."end_on" >= "campaigns"."start_on")
    );


    CREATE TABLE "organization_audiences" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"organization_id" uuid NOT NULL,
    	"name" text NOT NULL,
    	"description" text,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	CONSTRAINT "audience_name_not_empty" CHECK (length(trim("organization_audiences"."name")) > 0)
    );


    ALTER TABLE "campaign_audiences" ADD CONSTRAINT "campaign_audiences_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "campaign_audiences" ADD CONSTRAINT "campaign_audiences_audience_id_organization_audiences_id_fk" FOREIGN KEY ("audience_id") REFERENCES "public"."organization_audiences"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "campaign_channels" ADD CONSTRAINT "campaign_channels_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "campaign_contacts" ADD CONSTRAINT "campaign_contacts_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "campaign_contacts" ADD CONSTRAINT "campaign_contacts_contact_id_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "campaign_kpis" ADD CONSTRAINT "campaign_kpis_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "campaign_timeline" ADD CONSTRAINT "campaign_timeline_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "campaign_timeline" ADD CONSTRAINT "campaign_timeline_assignee_user_id_users_id_fk" FOREIGN KEY ("assignee_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "campaign_versions" ADD CONSTRAINT "campaign_versions_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "campaign_versions" ADD CONSTRAINT "campaign_versions_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_marketing_manager_id_users_id_fk" FOREIGN KEY ("marketing_manager_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "organization_audiences" ADD CONSTRAINT "organization_audiences_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;

    CREATE INDEX "campaign_channels_campaign_idx" ON "campaign_channels" USING btree ("campaign_id");

    CREATE INDEX "campaign_kpis_campaign_idx" ON "campaign_kpis" USING btree ("campaign_id");

    CREATE INDEX "campaign_timeline_campaign_idx" ON "campaign_timeline" USING btree ("campaign_id");

    CREATE UNIQUE INDEX "campaign_versions_idx" ON "campaign_versions" USING btree ("campaign_id","version","status");

    CREATE INDEX "campaigns_org_idx" ON "campaigns" USING btree ("organization_id");

    CREATE INDEX "campaigns_status_idx" ON "campaigns" USING btree ("status");

    CREATE INDEX "organization_audiences_org_idx" ON "organization_audiences" USING btree ("organization_id");

    -- Row Level Security, net als op alle andere tabellen. Zie 0007_rls.
    ALTER TABLE "organization_audiences" ENABLE ROW LEVEL SECURITY;

    ALTER TABLE "campaigns" ENABLE ROW LEVEL SECURITY;

    ALTER TABLE "campaign_contacts" ENABLE ROW LEVEL SECURITY;

    ALTER TABLE "campaign_audiences" ENABLE ROW LEVEL SECURITY;

    ALTER TABLE "campaign_kpis" ENABLE ROW LEVEL SECURITY;

    ALTER TABLE "campaign_channels" ENABLE ROW LEVEL SECURITY;

    ALTER TABLE "campaign_timeline" ENABLE ROW LEVEL SECURITY;

    ALTER TABLE "campaign_versions" ENABLE ROW LEVEL SECURITY;

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('ed8f795e3c215238284b2b2bef143873d5c5754e1dfbbb0e8bcaec8bfb934c07', 1790928914426);
    RAISE NOTICE 'Toegepast: 0026_campagnebriefings.';
  END IF;
END $jr_0026_campagnebriefings$;

-- ---------------------------------------------------------------------------
-- 0027_campagne_specialisten_en_bandbreedte
-- ---------------------------------------------------------------------------

DO $jr_0027_campagne_specialisten_en_bandbreedte$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = 'aeacee0fa88ff391041709cf818f939b68492474910a6ccbfbb7d5f0dc6c86e0') THEN
    RAISE NOTICE 'Overgeslagen: 0027_campagne_specialisten_en_bandbreedte stond er al.';
  ELSE
    CREATE TABLE "campaign_specialists" (
    	"campaign_id" uuid NOT NULL,
    	"user_id" uuid NOT NULL,
    	CONSTRAINT "campaign_specialists_campaign_id_user_id_pk" PRIMARY KEY("campaign_id","user_id")
    );


    ALTER TABLE "campaigns" ADD COLUMN "ads_share_bp" integer;

    ALTER TABLE "campaign_specialists" ADD CONSTRAINT "campaign_specialists_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "campaign_specialists" ADD CONSTRAINT "campaign_specialists_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "campaigns" ADD CONSTRAINT "campaign_ads_share_valid" CHECK ("campaigns"."ads_share_bp" IS NULL OR "campaigns"."ads_share_bp" BETWEEN 1 AND 10000);


    ALTER TABLE "campaign_specialists" ENABLE ROW LEVEL SECURITY;

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('aeacee0fa88ff391041709cf818f939b68492474910a6ccbfbb7d5f0dc6c86e0', 1790945570930);
    RAISE NOTICE 'Toegepast: 0027_campagne_specialisten_en_bandbreedte.';
  END IF;
END $jr_0027_campagne_specialisten_en_bandbreedte$;

-- ---------------------------------------------------------------------------
-- 0028_klantreis_en_klantprofiel
-- ---------------------------------------------------------------------------

DO $jr_0028_klantreis_en_klantprofiel$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = 'e973016e51ac991ce57b559049f01adc95c1385d3fbbf6ae831ef872eac0199f') THEN
    RAISE NOTICE 'Overgeslagen: 0028_klantreis_en_klantprofiel stond er al.';
  ELSE
    CREATE TABLE "client_journey_items" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"organization_id" uuid NOT NULL,
    	"item_key" text NOT NULL,
    	"done_at" timestamp with time zone DEFAULT now() NOT NULL,
    	"done_by_user_id" uuid
    );


    CREATE TABLE "organization_profiles" (
    	"organization_id" uuid PRIMARY KEY NOT NULL,
    	"sells" text,
    	"why_chosen" text,
    	"pricing_and_competition" text,
    	"year_rhythm" text,
    	"capacity" text,
    	"best_customer" text,
    	"region" text,
    	"not_wanted" text,
    	"brand_style" text,
    	"brand_tone" text,
    	"brand_imagery" text,
    	"website_system" text,
    	"email_setup" text,
    	"booking_system" text,
    	"client_commitments" text,
    	"sensitivities" text,
    	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
    	"updated_by_user_id" uuid
    );


    ALTER TABLE "client_journey_items" ADD CONSTRAINT "client_journey_items_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "client_journey_items" ADD CONSTRAINT "client_journey_items_done_by_user_id_users_id_fk" FOREIGN KEY ("done_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "organization_profiles" ADD CONSTRAINT "organization_profiles_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "organization_profiles" ADD CONSTRAINT "organization_profiles_updated_by_user_id_users_id_fk" FOREIGN KEY ("updated_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;

    CREATE UNIQUE INDEX "client_journey_items_org_item_idx" ON "client_journey_items" USING btree ("organization_id","item_key");


    ALTER TABLE "client_journey_items" ENABLE ROW LEVEL SECURITY;

    ALTER TABLE "organization_profiles" ENABLE ROW LEVEL SECURITY;

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('e973016e51ac991ce57b559049f01adc95c1385d3fbbf6ae831ef872eac0199f', 1790946582694);
    RAISE NOTICE 'Toegepast: 0028_klantreis_en_klantprofiel.';
  END IF;
END $jr_0028_klantreis_en_klantprofiel$;

-- ---------------------------------------------------------------------------
-- 0029_merkkluis
-- ---------------------------------------------------------------------------

DO $jr_0029_merkkluis$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = '924c1742249385fe40abe83420c46b84b40def31c0ac48dd31bfbab0fbdbe5ba') THEN
    RAISE NOTICE 'Overgeslagen: 0029_merkkluis stond er al.';
  ELSE
    CREATE TYPE "public"."brand_color_role" AS ENUM('primair', 'secundair', 'accent', 'achtergrond', 'tekst');

    CREATE TYPE "public"."brand_file_kind" AS ENUM('logo', 'beeld', 'element', 'lettertype');

    CREATE TYPE "public"."brand_font_role" AS ENUM('koppen', 'tekst', 'accent');

    CREATE TYPE "public"."font_licence" AS ENUM('open', 'web', 'desktop', 'onbekend');

    CREATE TYPE "public"."image_source" AS ENUM('eigen', 'klant', 'stock', 'ai');

    CREATE TYPE "public"."logo_background" AS ENUM('licht', 'donker', 'beide');

    CREATE TYPE "public"."logo_colorway" AS ENUM('kleur', 'zwart', 'wit');

    CREATE TYPE "public"."logo_variant" AS ENUM('primair', 'beeldmerk', 'woordmerk', 'anders');

    CREATE TYPE "public"."people_consent" AS ENUM('geen', 'toestemming', 'onbekend');

    CREATE TYPE "public"."voice_address" AS ENUM('je', 'u', 'wisselend');

    CREATE TABLE "brand_colors" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"organization_id" uuid NOT NULL,
    	"name" text NOT NULL,
    	"hex" text NOT NULL,
    	"role" "brand_color_role" NOT NULL,
    	"position" integer DEFAULT 0 NOT NULL,
    	"notes" text,
    	CONSTRAINT "brand_color_hex_valid" CHECK ("brand_colors"."hex" ~ '^#[0-9A-F]{6}$'),
    	CONSTRAINT "brand_color_name_not_empty" CHECK (length(trim("brand_colors"."name")) > 0)
    );


    CREATE TABLE "brand_files" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"organization_id" uuid NOT NULL,
    	"kind" "brand_file_kind" NOT NULL,
    	"title" text NOT NULL,
    	"storage_key" text NOT NULL,
    	"has_thumbnail" boolean DEFAULT false NOT NULL,
    	"content_type" text NOT NULL,
    	"bytes" integer NOT NULL,
    	"width" integer,
    	"height" integer,
    	"filename" text,
    	"tags" text[] DEFAULT ARRAY[]::text[] NOT NULL,
    	"notes" text,
    	"logo_variant" "logo_variant",
    	"logo_background" "logo_background",
    	"logo_colorway" "logo_colorway",
    	"focus_x" integer DEFAULT 50 NOT NULL,
    	"focus_y" integer DEFAULT 50 NOT NULL,
    	"source" "image_source",
    	"usage" text[] DEFAULT ARRAY[]::text[] NOT NULL,
    	"usable_until" timestamp with time zone,
    	"people_consent" "people_consent",
    	"ai_altered" boolean DEFAULT false NOT NULL,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	"created_by_user_id" uuid,
    	CONSTRAINT "brand_file_title_not_empty" CHECK (length(trim("brand_files"."title")) > 0),
    	CONSTRAINT "brand_file_focus_valid" CHECK ("brand_files"."focus_x" BETWEEN 0 AND 100 AND "brand_files"."focus_y" BETWEEN 0 AND 100),
    	CONSTRAINT "brand_file_bytes_positive" CHECK ("brand_files"."bytes" > 0)
    );


    CREATE TABLE "brand_fonts" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"organization_id" uuid NOT NULL,
    	"name" text NOT NULL,
    	"role" "brand_font_role" NOT NULL,
    	"weights" text,
    	"licence" "font_licence" DEFAULT 'onbekend' NOT NULL,
    	"fallback" text,
    	"file_id" uuid,
    	"notes" text,
    	CONSTRAINT "brand_font_name_not_empty" CHECK (length(trim("brand_fonts"."name")) > 0)
    );


    CREATE TABLE "brand_voices" (
    	"organization_id" uuid PRIMARY KEY NOT NULL,
    	"address" "voice_address",
    	"character" text,
    	"words_yes" text,
    	"words_no" text,
    	"good_examples" text,
    	"bad_examples" text,
    	"ctas" text,
    	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
    	"updated_by_user_id" uuid
    );


    ALTER TABLE "brand_colors" ADD CONSTRAINT "brand_colors_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "brand_files" ADD CONSTRAINT "brand_files_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "brand_files" ADD CONSTRAINT "brand_files_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "brand_fonts" ADD CONSTRAINT "brand_fonts_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "brand_fonts" ADD CONSTRAINT "brand_fonts_file_id_brand_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."brand_files"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "brand_voices" ADD CONSTRAINT "brand_voices_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "brand_voices" ADD CONSTRAINT "brand_voices_updated_by_user_id_users_id_fk" FOREIGN KEY ("updated_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;

    CREATE INDEX "brand_colors_org_idx" ON "brand_colors" USING btree ("organization_id");

    CREATE INDEX "brand_files_org_idx" ON "brand_files" USING btree ("organization_id","kind");

    CREATE UNIQUE INDEX "brand_files_storage_idx" ON "brand_files" USING btree ("storage_key");

    CREATE INDEX "brand_fonts_org_idx" ON "brand_fonts" USING btree ("organization_id");


    ALTER TABLE "brand_files" ENABLE ROW LEVEL SECURITY;

    ALTER TABLE "brand_colors" ENABLE ROW LEVEL SECURITY;

    ALTER TABLE "brand_fonts" ENABLE ROW LEVEL SECURITY;

    ALTER TABLE "brand_voices" ENABLE ROW LEVEL SECURITY;

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('924c1742249385fe40abe83420c46b84b40def31c0ac48dd31bfbab0fbdbe5ba', 1790956140407);
    RAISE NOTICE 'Toegepast: 0029_merkkluis.';
  END IF;
END $jr_0029_merkkluis$;

-- ---------------------------------------------------------------------------
-- 0030_stylesheet
-- ---------------------------------------------------------------------------

DO $jr_0030_stylesheet$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = 'af8d390eceb8299a45f4f814a2bafb3b4300633e6cfee1825dfababcdaa5658f') THEN
    RAISE NOTICE 'Overgeslagen: 0030_stylesheet stond er al.';
  ELSE
    CREATE TYPE "public"."text_style_role" AS ENUM('h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'body', 'label', 'micro');

    ALTER TYPE "public"."logo_variant" ADD VALUE 'secundair' BEFORE 'beeldmerk';

    CREATE TABLE "brand_stylesheets" (
    	"organization_id" uuid PRIMARY KEY NOT NULL,
    	"logos_not_applicable" text[] DEFAULT ARRAY[]::text[] NOT NULL,
    	"button_font_family" text,
    	"button_weight" integer,
    	"button_size_px" integer,
    	"button_uppercase" boolean DEFAULT false NOT NULL,
    	"button_radius_px" integer,
    	"button_normal_bg" text,
    	"button_normal_text" text,
    	"button_normal_border" text,
    	"button_hover_bg" text,
    	"button_hover_text" text,
    	"button_hover_border" text,
    	"button_active_bg" text,
    	"button_active_text" text,
    	"button_active_border" text,
    	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
    	"updated_by_user_id" uuid,
    	CONSTRAINT "brand_button_weight_valid" CHECK ("brand_stylesheets"."button_weight" IS NULL OR "brand_stylesheets"."button_weight" BETWEEN 100 AND 900),
    	CONSTRAINT "brand_button_size_valid" CHECK ("brand_stylesheets"."button_size_px" IS NULL OR "brand_stylesheets"."button_size_px" BETWEEN 6 AND 200),
    	CONSTRAINT "brand_button_radius_valid" CHECK ("brand_stylesheets"."button_radius_px" IS NULL OR "brand_stylesheets"."button_radius_px" BETWEEN 0 AND 999),
    	CONSTRAINT "brand_button_normal_bg_valid" CHECK ("brand_stylesheets"."button_normal_bg" IS NULL OR "brand_stylesheets"."button_normal_bg" ~ '^#[0-9A-F]{6}$'),
    	CONSTRAINT "brand_button_normal_text_valid" CHECK ("brand_stylesheets"."button_normal_text" IS NULL OR "brand_stylesheets"."button_normal_text" ~ '^#[0-9A-F]{6}$'),
    	CONSTRAINT "brand_button_normal_border_valid" CHECK ("brand_stylesheets"."button_normal_border" IS NULL OR "brand_stylesheets"."button_normal_border" ~ '^#[0-9A-F]{6}$'),
    	CONSTRAINT "brand_button_hover_bg_valid" CHECK ("brand_stylesheets"."button_hover_bg" IS NULL OR "brand_stylesheets"."button_hover_bg" ~ '^#[0-9A-F]{6}$'),
    	CONSTRAINT "brand_button_hover_text_valid" CHECK ("brand_stylesheets"."button_hover_text" IS NULL OR "brand_stylesheets"."button_hover_text" ~ '^#[0-9A-F]{6}$'),
    	CONSTRAINT "brand_button_hover_border_valid" CHECK ("brand_stylesheets"."button_hover_border" IS NULL OR "brand_stylesheets"."button_hover_border" ~ '^#[0-9A-F]{6}$'),
    	CONSTRAINT "brand_button_active_bg_valid" CHECK ("brand_stylesheets"."button_active_bg" IS NULL OR "brand_stylesheets"."button_active_bg" ~ '^#[0-9A-F]{6}$'),
    	CONSTRAINT "brand_button_active_text_valid" CHECK ("brand_stylesheets"."button_active_text" IS NULL OR "brand_stylesheets"."button_active_text" ~ '^#[0-9A-F]{6}$'),
    	CONSTRAINT "brand_button_active_border_valid" CHECK ("brand_stylesheets"."button_active_border" IS NULL OR "brand_stylesheets"."button_active_border" ~ '^#[0-9A-F]{6}$')
    );


    CREATE TABLE "brand_text_styles" (
    	"organization_id" uuid NOT NULL,
    	"role" text_style_role NOT NULL,
    	"font_family" text NOT NULL,
    	"weight" integer DEFAULT 400 NOT NULL,
    	"italic" boolean DEFAULT false NOT NULL,
    	"size_px" integer NOT NULL,
    	"line_height_pct" integer DEFAULT 120 NOT NULL,
    	"tracking_tenths" integer DEFAULT 0 NOT NULL,
    	"uppercase" boolean DEFAULT false NOT NULL,
    	"color_hex" text,
    	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
    	CONSTRAINT "brand_text_styles_organization_id_role_pk" PRIMARY KEY("organization_id","role"),
    	CONSTRAINT "brand_text_style_weight_valid" CHECK ("brand_text_styles"."weight" BETWEEN 100 AND 900),
    	CONSTRAINT "brand_text_style_size_valid" CHECK ("brand_text_styles"."size_px" BETWEEN 6 AND 400),
    	CONSTRAINT "brand_text_style_line_height_valid" CHECK ("brand_text_styles"."line_height_pct" BETWEEN 50 AND 300),
    	CONSTRAINT "brand_text_style_tracking_valid" CHECK ("brand_text_styles"."tracking_tenths" BETWEEN -500 AND 500),
    	CONSTRAINT "brand_text_style_family_not_empty" CHECK (length(trim("brand_text_styles"."font_family")) > 0),
    	CONSTRAINT "brand_text_style_color_valid" CHECK ("brand_text_styles"."color_hex" IS NULL OR "brand_text_styles"."color_hex" ~ '^#[0-9A-F]{6}$')
    );


    ALTER TABLE "brand_stylesheets" ADD CONSTRAINT "brand_stylesheets_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "brand_stylesheets" ADD CONSTRAINT "brand_stylesheets_updated_by_user_id_users_id_fk" FOREIGN KEY ("updated_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "brand_text_styles" ADD CONSTRAINT "brand_text_styles_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "brand_stylesheets" ENABLE ROW LEVEL SECURITY;

    ALTER TABLE "brand_text_styles" ENABLE ROW LEVEL SECURITY;

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('af8d390eceb8299a45f4f814a2bafb3b4300633e6cfee1825dfababcdaa5658f', 1791007749212);
    RAISE NOTICE 'Toegepast: 0030_stylesheet.';
  END IF;
END $jr_0030_stylesheet$;

-- ---------------------------------------------------------------------------
-- 0031_performance
-- ---------------------------------------------------------------------------

DO $jr_0031_performance$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = '27f2979205e2d2532531b5b18e915dfacdc74ff3ab734d42823cccb422ca1004') THEN
    RAISE NOTICE 'Overgeslagen: 0031_performance stond er al.';
  ELSE
    CREATE TYPE "public"."analytics_source" AS ENUM('ga4', 'search_console', 'google_ads', 'meta_ads', 'linkedin_ads', 'tiktok_ads');

    CREATE TABLE "analytics_connections" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"organization_id" uuid NOT NULL,
    	"source" "analytics_source" NOT NULL,
    	"external_id" text NOT NULL,
    	"active" boolean DEFAULT true NOT NULL,
    	"history_from" date,
    	"last_synced_at" timestamp with time zone,
    	"last_error" text,
    	"last_error_at" timestamp with time zone,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	CONSTRAINT "analytics_connection_external_id_not_empty" CHECK (length(trim("analytics_connections"."external_id")) > 0)
    );


    CREATE TABLE "performance_daily" (
    	"organization_id" uuid NOT NULL,
    	"day" date NOT NULL,
    	"bron" text NOT NULL,
    	"provider" "analytics_source" NOT NULL,
    	"impressions" bigint,
    	"clicks" bigint,
    	"sessions" integer,
    	"conversions" integer,
    	"cost_cents" bigint,
    	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
    	CONSTRAINT "performance_daily_organization_id_day_bron_provider_pk" PRIMARY KEY("organization_id","day","bron","provider"),
    	CONSTRAINT "performance_daily_not_negative" CHECK (COALESCE("performance_daily"."impressions", 0) >= 0 AND COALESCE("performance_daily"."clicks", 0) >= 0 AND COALESCE("performance_daily"."sessions", 0) >= 0 AND COALESCE("performance_daily"."conversions", 0) >= 0 AND COALESCE("performance_daily"."cost_cents", 0) >= 0)
    );


    ALTER TABLE "analytics_connections" ADD CONSTRAINT "analytics_connections_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "performance_daily" ADD CONSTRAINT "performance_daily_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;

    CREATE UNIQUE INDEX "analytics_connections_org_source_idx" ON "analytics_connections" USING btree ("organization_id","source");

    CREATE INDEX "performance_daily_day_idx" ON "performance_daily" USING btree ("day");

    ALTER TABLE "analytics_connections" ENABLE ROW LEVEL SECURITY;

    ALTER TABLE "performance_daily" ENABLE ROW LEVEL SECURITY;

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('27f2979205e2d2532531b5b18e915dfacdc74ff3ab734d42823cccb422ca1004', 1791203735745);
    RAISE NOTICE 'Toegepast: 0031_performance.';
  END IF;
END $jr_0031_performance$;

-- ---------------------------------------------------------------------------
-- 0032_google_verbindingen
-- ---------------------------------------------------------------------------

DO $jr_0032_google_verbindingen$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = 'c85271132a3a7c54c1c466678a4e4ce72d4c4452edce6e20b2e820ceb9ee9b9b') THEN
    RAISE NOTICE 'Overgeslagen: 0032_google_verbindingen stond er al.';
  ELSE
    CREATE TABLE "google_connections" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"email" text NOT NULL,
    	"refresh_token_enc" text NOT NULL,
    	"scopes" text NOT NULL,
    	"last_error" text,
    	"last_error_at" timestamp with time zone,
    	"created_by_user_id" uuid,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
    );


    ALTER TABLE "analytics_connections" ADD COLUMN "google_connection_id" uuid;

    ALTER TABLE "analytics_connections" ADD COLUMN "display_name" text;

    ALTER TABLE "google_connections" ADD CONSTRAINT "google_connections_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;

    CREATE UNIQUE INDEX "google_connections_email_idx" ON "google_connections" USING btree ("email");

    ALTER TABLE "analytics_connections" ADD CONSTRAINT "analytics_connections_google_connection_id_google_connections_id_fk" FOREIGN KEY ("google_connection_id") REFERENCES "public"."google_connections"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "google_connections" ENABLE ROW LEVEL SECURITY;

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('c85271132a3a7c54c1c466678a4e4ce72d4c4452edce6e20b2e820ceb9ee9b9b', 1791225950640);
    RAISE NOTICE 'Toegepast: 0032_google_verbindingen.';
  END IF;
END $jr_0032_google_verbindingen$;

-- ---------------------------------------------------------------------------
-- 0033_briefing_verwerkingen
-- ---------------------------------------------------------------------------

DO $jr_0033_briefing_verwerkingen$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = 'a313d58581fd78505896a0f857c5bbd30f4c87b19dd2024dc07ae4dbc562865a') THEN
    RAISE NOTICE 'Overgeslagen: 0033_briefing_verwerkingen stond er al.';
  ELSE
    CREATE TYPE "public"."verwerking_status" AS ENUM('wacht', 'bezig', 'klaar', 'fout', 'teruggedraaid');

    CREATE TABLE "campaign_verwerkingen" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"campaign_id" uuid NOT NULL,
    	"status" "verwerking_status" DEFAULT 'wacht' NOT NULL,
    	"invoer" text,
    	"bestand_naam" text,
    	"bestand_type" text,
    	"bestand_sleutel" text,
    	"wijzigingen" text[] DEFAULT ARRAY[]::text[] NOT NULL,
    	"open_vragen" text[] DEFAULT ARRAY[]::text[] NOT NULL,
    	"voor" jsonb,
    	"fout" text,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	"gestart_op" timestamp with time zone,
    	"klaar_op" timestamp with time zone,
    	"created_by_user_id" uuid,
    	CONSTRAINT "verwerking_heeft_invoer" CHECK (length(trim(coalesce("campaign_verwerkingen"."invoer", ''))) > 0 OR "campaign_verwerkingen"."bestand_sleutel" IS NOT NULL)
    );


    ALTER TABLE "campaign_verwerkingen" ADD CONSTRAINT "campaign_verwerkingen_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "campaign_verwerkingen" ADD CONSTRAINT "campaign_verwerkingen_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;

    CREATE INDEX "campaign_verwerkingen_campaign_idx" ON "campaign_verwerkingen" USING btree ("campaign_id","created_at");

    ALTER TABLE "campaign_verwerkingen" ENABLE ROW LEVEL SECURITY;

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('a313d58581fd78505896a0f857c5bbd30f4c87b19dd2024dc07ae4dbc562865a', 1791299472678);
    RAISE NOTICE 'Toegepast: 0033_briefing_verwerkingen.';
  END IF;
END $jr_0033_briefing_verwerkingen$;

-- ---------------------------------------------------------------------------
-- 0034_deliverables
-- ---------------------------------------------------------------------------

DO $jr_0034_deliverables$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = 'a501269df30e364611a4c94e60dab5dd5902efce168d1b44bcc7e63c744e3e99') THEN
    RAISE NOTICE 'Overgeslagen: 0034_deliverables stond er al.';
  ELSE
    ALTER TABLE "campaign_channels" ADD COLUMN "name" text;

    ALTER TABLE "campaign_channels" ADD COLUMN "live_from" timestamp with time zone;

    ALTER TABLE "campaign_channels" ADD COLUMN "live_until" timestamp with time zone;

    ALTER TABLE "campaign_channels" ADD CONSTRAINT "channel_live_period" CHECK ("campaign_channels"."live_from" IS NULL OR "campaign_channels"."live_until" IS NULL OR "campaign_channels"."live_until" >= "campaign_channels"."live_from");

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('a501269df30e364611a4c94e60dab5dd5902efce168d1b44bcc7e63c744e3e99', 1791353234386);
    RAISE NOTICE 'Toegepast: 0034_deliverables.';
  END IF;
END $jr_0034_deliverables$;

-- ---------------------------------------------------------------------------
-- 0035_verwerking_bron
-- ---------------------------------------------------------------------------

DO $jr_0035_verwerking_bron$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = 'f3fdcafcac72c756e52e50a82746ab03ea8c5eb9e46b3a42894cc9723866d39b') THEN
    RAISE NOTICE 'Overgeslagen: 0035_verwerking_bron stond er al.';
  ELSE
    ALTER TABLE "campaign_verwerkingen" ADD COLUMN "bron" text DEFAULT 'ai' NOT NULL;

    ALTER TABLE "campaign_verwerkingen" ADD CONSTRAINT "verwerking_bron_geldig" CHECK ("campaign_verwerkingen"."bron" IN ('ai', 'import'));

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('f3fdcafcac72c756e52e50a82746ab03ea8c5eb9e46b3a42894cc9723866d39b', 1791354112091);
    RAISE NOTICE 'Toegepast: 0035_verwerking_bron.';
  END IF;
END $jr_0035_verwerking_bron$;

-- ---------------------------------------------------------------------------
-- 0036_formulieren
-- ---------------------------------------------------------------------------

DO $jr_0036_formulieren$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = '9aab4a09df8098fa781e5d2741d0001621aa953adb1c48345a36e579a711061e') THEN
    RAISE NOTICE 'Overgeslagen: 0036_formulieren stond er al.';
  ELSE
    CREATE TYPE "public"."formulier_soort" AS ENUM('vragenlijst', 'quickscan', 'intake');

    CREATE TYPE "public"."formulier_status" AS ENUM('open', 'ingevuld', 'vrijgegeven');

    CREATE TABLE "client_forms" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"organization_id" uuid NOT NULL,
    	"deal_id" uuid,
    	"soort" "formulier_soort" NOT NULL,
    	"status" "formulier_status" DEFAULT 'open' NOT NULL,
    	"antwoorden" jsonb DEFAULT '{}'::jsonb NOT NULL,
    	"uitkomst" text,
    	"link_versie" integer DEFAULT 0 NOT NULL,
    	"link_verloopt_op" timestamp with time zone,
    	"ingevuld_op" timestamp with time zone,
    	"ingevuld_door_klant" boolean DEFAULT false NOT NULL,
    	"vrijgegeven_op" timestamp with time zone,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
    	"created_by_user_id" uuid,
    	"updated_by_user_id" uuid,
    	CONSTRAINT "client_forms_uitkomst_geldig" CHECK ("client_forms"."uitkomst" IS NULL OR "client_forms"."uitkomst" IN ('groen', 'oranje', 'later', 'rood'))
    );


    ALTER TABLE "client_forms" ADD CONSTRAINT "client_forms_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "client_forms" ADD CONSTRAINT "client_forms_deal_id_deals_id_fk" FOREIGN KEY ("deal_id") REFERENCES "public"."deals"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "client_forms" ADD CONSTRAINT "client_forms_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "client_forms" ADD CONSTRAINT "client_forms_updated_by_user_id_users_id_fk" FOREIGN KEY ("updated_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;

    CREATE INDEX "client_forms_org_idx" ON "client_forms" USING btree ("organization_id","created_at");

    CREATE INDEX "client_forms_deal_idx" ON "client_forms" USING btree ("deal_id");

    ALTER TABLE "client_forms" ENABLE ROW LEVEL SECURITY;

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('9aab4a09df8098fa781e5d2741d0001621aa953adb1c48345a36e579a711061e', 1791354949607);
    RAISE NOTICE 'Toegepast: 0036_formulieren.';
  END IF;
END $jr_0036_formulieren$;

-- ---------------------------------------------------------------------------
-- 0037_contract_blijft_bij_wissen
-- ---------------------------------------------------------------------------

DO $jr_0037_contract_blijft_bij_wissen$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = '2684693ad2feb215abcf9b44ea20801fa2318bd4145b1c5aa1c4b30ebdbb68a5') THEN
    RAISE NOTICE 'Overgeslagen: 0037_contract_blijft_bij_wissen stond er al.';
  ELSE
    ALTER TABLE "generated_contracts" DROP CONSTRAINT "generated_contracts_candidate_id_candidates_id_fk";


    ALTER TABLE "generated_contracts" ADD CONSTRAINT "generated_contracts_candidate_id_candidates_id_fk" FOREIGN KEY ("candidate_id") REFERENCES "public"."candidates"("id") ON DELETE set null ON UPDATE no action;

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('2684693ad2feb215abcf9b44ea20801fa2318bd4145b1c5aa1c4b30ebdbb68a5', 1791385529594);
    RAISE NOTICE 'Toegepast: 0037_contract_blijft_bij_wissen.';
  END IF;
END $jr_0037_contract_blijft_bij_wissen$;

-- ---------------------------------------------------------------------------
-- 0038_werving_contractfase
-- ---------------------------------------------------------------------------

DO $jr_0038_werving_contractfase$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = 'dba800f59fd3747e3338eda4f8f1ef9a687a94d7b31ce4253df77bf8ad5a3bec') THEN
    RAISE NOTICE 'Overgeslagen: 0038_werving_contractfase stond er al.';
  ELSE
    CREATE TYPE "public"."candidate_note_kind" AS ENUM('notitie', 'gesprek', 'status');

    CREATE TYPE "public"."personal_document_kind" AS ENUM('id_kopie', 'loonheffing', 'overig');

    ALTER TYPE "public"."candidate_status" ADD VALUE 'contract' BEFORE 'aangenomen';

    CREATE TABLE "candidate_notes" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"candidate_id" uuid NOT NULL,
    	"kind" "candidate_note_kind" DEFAULT 'notitie' NOT NULL,
    	"body" text NOT NULL,
    	"created_by_user_id" uuid,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	CONSTRAINT "candidate_note_not_empty" CHECK (length(trim("candidate_notes"."body")) > 0)
    );


    CREATE TABLE "personal_document_views" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"document_id" uuid NOT NULL,
    	"user_id" uuid,
    	"viewed_at" timestamp with time zone DEFAULT now() NOT NULL
    );


    CREATE TABLE "personal_documents" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"record_id" uuid NOT NULL,
    	"kind" "personal_document_kind" NOT NULL,
    	"content_type" text NOT NULL,
    	"bytes" integer NOT NULL,
    	"data_enc" text NOT NULL,
    	"filename" text,
    	"uploaded_by_user_id" uuid,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	CONSTRAINT "personal_document_size_reasonable" CHECK ("personal_documents"."bytes" > 0 AND "personal_documents"."bytes" <= 5242880),
    	CONSTRAINT "personal_document_type_allowed" CHECK ("personal_documents"."content_type" IN ('application/pdf', 'image/jpeg', 'image/png'))
    );


    CREATE TABLE "personal_records" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"candidate_id" uuid,
    	"user_id" uuid,
    	"official_first_names" text,
    	"infix" text,
    	"last_name" text,
    	"birth_date" timestamp with time zone,
    	"birth_place" text,
    	"address_line" text,
    	"postal_code" text,
    	"city" text,
    	"iban_enc" text,
    	"iban_last4" text,
    	"account_holder" text,
    	"link_versie" integer DEFAULT 0 NOT NULL,
    	"link_verloopt_op" timestamp with time zone,
    	"aangeleverd_op" timestamp with time zone,
    	"doorgegeven_op" timestamp with time zone,
    	"doorgegeven_door_user_id" uuid,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
    	CONSTRAINT "personal_record_belongs_to_someone" CHECK ("personal_records"."candidate_id" IS NOT NULL OR "personal_records"."user_id" IS NOT NULL)
    );


    ALTER TABLE "candidates" ADD COLUMN "official_first_names" text;

    ALTER TABLE "candidate_notes" ADD CONSTRAINT "candidate_notes_candidate_id_candidates_id_fk" FOREIGN KEY ("candidate_id") REFERENCES "public"."candidates"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "candidate_notes" ADD CONSTRAINT "candidate_notes_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "personal_document_views" ADD CONSTRAINT "personal_document_views_document_id_personal_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."personal_documents"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "personal_document_views" ADD CONSTRAINT "personal_document_views_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "personal_documents" ADD CONSTRAINT "personal_documents_record_id_personal_records_id_fk" FOREIGN KEY ("record_id") REFERENCES "public"."personal_records"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "personal_documents" ADD CONSTRAINT "personal_documents_uploaded_by_user_id_users_id_fk" FOREIGN KEY ("uploaded_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "personal_records" ADD CONSTRAINT "personal_records_candidate_id_candidates_id_fk" FOREIGN KEY ("candidate_id") REFERENCES "public"."candidates"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "personal_records" ADD CONSTRAINT "personal_records_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "personal_records" ADD CONSTRAINT "personal_records_doorgegeven_door_user_id_users_id_fk" FOREIGN KEY ("doorgegeven_door_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;

    CREATE INDEX "candidate_notes_candidate_idx" ON "candidate_notes" USING btree ("candidate_id","created_at");

    CREATE INDEX "personal_document_views_document_idx" ON "personal_document_views" USING btree ("document_id");

    CREATE INDEX "personal_documents_record_idx" ON "personal_documents" USING btree ("record_id");

    CREATE UNIQUE INDEX "personal_records_candidate_uniq" ON "personal_records" USING btree ("candidate_id");

    CREATE UNIQUE INDEX "personal_records_user_uniq" ON "personal_records" USING btree ("user_id");

    ALTER TABLE "candidate_notes" ENABLE ROW LEVEL SECURITY;

    ALTER TABLE "personal_records" ENABLE ROW LEVEL SECURITY;

    ALTER TABLE "personal_documents" ENABLE ROW LEVEL SECURITY;

    ALTER TABLE "personal_document_views" ENABLE ROW LEVEL SECURITY;

    -- De bestaande notitie van een kandidaat wordt de eerste regel op zijn tijdlijn.
    INSERT INTO "candidate_notes" ("candidate_id", "kind", "body", "created_at")
    SELECT "id", 'notitie', "notes", "created_at" FROM "candidates" WHERE length(trim(COALESCE("notes", ''))) > 0;

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('dba800f59fd3747e3338eda4f8f1ef9a687a94d7b31ce4253df77bf8ad5a3bec', 1791387605304);
    RAISE NOTICE 'Toegepast: 0038_werving_contractfase.';
  END IF;
END $jr_0038_werving_contractfase$;

-- ---------------------------------------------------------------------------
-- 0039_hr_aanname
-- ---------------------------------------------------------------------------

DO $jr_0039_hr_aanname$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = '8f904a558095f6e824d89cce4ae7ee5c073131977a872edb779a90ee182a97b1') THEN
    RAISE NOTICE 'Overgeslagen: 0039_hr_aanname stond er al.';
  ELSE
    -- Aannemen in één stap.
    --
    -- 1. Een getekend contract is een eigen documentsoort bij de persoonsgegevens,
    --    versleuteld net als de kopie ID.
    -- 2. De OP-toeslag krijgt een eigen veld in de salarishistorie. Zonder dat veld
    --    viel hij weg zodra een contract in het dossier kwam, en rekende het
    --    portaal elke collega zonder pensioenregeling tien procent te goedkoop.
    ALTER TYPE "public"."personal_document_kind" ADD VALUE IF NOT EXISTS 'contract';

    ALTER TABLE "salary_records" ADD COLUMN "op_allowance_cents" integer DEFAULT 0 NOT NULL;

    ALTER TABLE "salary_records" ADD CONSTRAINT "salary_op_allowance_valid" CHECK ("salary_records"."op_allowance_cents" >= 0);

    -- Salarisregels die uit een contract zijn ontstaan, krijgen de OP-toeslag van
    -- dat contract alsnog mee.
    UPDATE "salary_records" sr
    SET "op_allowance_cents" = gc."op_allowance_cents"
    FROM "generated_contracts" gc
    WHERE gc."user_id" = sr."user_id"
      AND gc."soort" = 'definitief'
      AND gc."started_on" = sr."effective_from"
      AND gc."gross_monthly_cents" = sr."gross_monthly_cents"
      AND sr."op_allowance_cents" = 0;

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('8f904a558095f6e824d89cce4ae7ee5c073131977a872edb779a90ee182a97b1', 1791528410773);
    RAISE NOTICE 'Toegepast: 0039_hr_aanname.';
  END IF;
END $jr_0039_hr_aanname$;

-- ---------------------------------------------------------------------------
-- 0040_contract_ondertekenaars
-- ---------------------------------------------------------------------------

DO $jr_0040_contract_ondertekenaars$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = 'c0087a23ab00327264247bf39565fcff7898423a02f39da48dc81c726f5baa57') THEN
    RAISE NOTICE 'Overgeslagen: 0040_contract_ondertekenaars stond er al.';
  ELSE
    -- Wie tekent er namens de werkgever.
    --
    -- Eigenaren tekenen standaard elk contract; bij het opstellen kun je iemand
    -- uitvinken. De keuze wordt per contract bewaard, zodat een oud contract de
    -- namen houdt waarmee het getekend is.
    ALTER TABLE "generated_contracts" ADD COLUMN "employer_signers" text;

    ALTER TABLE "users" ADD COLUMN "is_owner" boolean DEFAULT false NOT NULL;

    -- De huidige eigenaren: Jim Coumans en Jim Kikken.
    UPDATE "users" SET "is_owner" = true
    WHERE "organization_id" IS NULL
      AND "role" IN ('staff', 'admin')
      AND (
        lower("email") = 'jim@jamesrobinson.nl'
        OR lower(trim(coalesce("first_name", '') || ' ' || coalesce("last_name", ''))) IN ('jim coumans', 'jim kikken')
        OR lower(trim(coalesce("name", ''))) IN ('jim coumans', 'jim kikken')
      );

    -- Volledige namen in plaats van "dhr. J. Coumans en dhr. J. Kikken".
    UPDATE "employer_settings" SET "signatories" = 'Jim Coumans en Jim Kikken'
    WHERE "signatories" = 'dhr. J. Coumans en dhr. J. Kikken';

    -- De contracttekst gelijk aan de pro forma die we zelf gebruiken.
    UPDATE "contract_template_articles"
    SET "body" = replace("body", 'aan te wijzen bank- of postrekening.', 'aan te wijzen bankrekening.')
    WHERE "body" LIKE '%aan te wijzen bank- of postrekening.%';

    UPDATE "contract_template_articles"
    SET "body" = replace("body",
      'staan vermeld in het Personeelshandboek / Bedrijfsreglement.',
      'staan vermeld in het Personeelshandboek / Bedrijfsreglement. Een praktische uitleg van de vormen van betaald verlof en de wijze waarop dat verlof kan worden aangevraagd, is ook terug te vinden op de website van het UWV en de website van de Rijksoverheid.')
    WHERE "body" LIKE '%staan vermeld in het Personeelshandboek / Bedrijfsreglement.%'
      AND "body" NOT LIKE '%website van de Rijksoverheid%';

    UPDATE "contract_template_articles"
    SET "body" = replace("body",
      'Vanuit de Algemene Verordening Gegevensbescherming (AVG) draagt',
      'Vanuit de Algemene Verordening Gegevensbescherming (AVG), die per 25 mei 2018 van toepassing is, draagt')
    WHERE "body" LIKE 'Vanuit de Algemene Verordening Gegevensbescherming (AVG) draagt%';

    -- Adres en geboortedatum die bij een contract zijn ingevuld, horen bij de
    -- persoonsgegevens: daar staat het voortaan, en het contract leest het daar.
    INSERT INTO "personal_records" ("candidate_id", "official_first_names", "infix", "last_name")
    SELECT k."id", k."official_first_names", k."infix", k."last_name"
    FROM "candidates" k
    WHERE EXISTS (SELECT 1 FROM "generated_contracts" gc WHERE gc."candidate_id" = k."id")
      AND NOT EXISTS (SELECT 1 FROM "personal_records" pr WHERE pr."candidate_id" = k."id")
      AND (k."hired_user_id" IS NULL OR NOT EXISTS (SELECT 1 FROM "personal_records" pu WHERE pu."user_id" = k."hired_user_id"));

    UPDATE "personal_records" pr
    SET "address_line" = COALESCE(pr."address_line", laatste."employee_address"),
        "postal_code" = COALESCE(pr."postal_code", laatste."employee_postal_code"),
        "city" = COALESCE(pr."city", laatste."employee_city"),
        "birth_date" = COALESCE(pr."birth_date", laatste."employee_birth_date"),
        "updated_at" = now()
    FROM (
      SELECT DISTINCT ON ("candidate_id") "candidate_id", "employee_address", "employee_postal_code", "employee_city", "employee_birth_date"
      FROM "generated_contracts"
      WHERE "candidate_id" IS NOT NULL
      ORDER BY "candidate_id", "created_at" DESC
    ) laatste
    WHERE pr."candidate_id" = laatste."candidate_id";

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('c0087a23ab00327264247bf39565fcff7898423a02f39da48dc81c726f5baa57', 1791534157611);
    RAISE NOTICE 'Toegepast: 0040_contract_ondertekenaars.';
  END IF;
END $jr_0040_contract_ondertekenaars$;

-- ---------------------------------------------------------------------------
-- 0041_bedrijfsgegevens
-- ---------------------------------------------------------------------------

DO $jr_0041_bedrijfsgegevens$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = 'ca52f6c141f26b97c53155db06ab09dcd60bc93e4c4e83108a35e897acfcdb65') THEN
    RAISE NOTICE 'Overgeslagen: 0041_bedrijfsgegevens stond er al.';
  ELSE
    ALTER TYPE "public"."personal_document_kind" ADD VALUE IF NOT EXISTS 'avg_verklaring';

    CREATE TABLE "company_documents" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"kind" text NOT NULL,
    	"filename" text NOT NULL,
    	"content_type" text NOT NULL,
    	"bytes" integer NOT NULL,
    	"storage_key" text NOT NULL,
    	"token" text NOT NULL,
    	"note" text,
    	"uploaded_by_user_id" uuid,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	CONSTRAINT "company_document_kind_valid" CHECK ("company_documents"."kind" IN ('personeelshandboek')),
    	CONSTRAINT "company_document_size_reasonable" CHECK ("company_documents"."bytes" > 0 AND "company_documents"."bytes" <= 15728640)
    );


    CREATE TABLE "company_locations" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"name" text NOT NULL,
    	"address_line" text NOT NULL,
    	"postal_code" text NOT NULL,
    	"city" text NOT NULL,
    	"phone" text,
    	"email" text,
    	"office_hours" text,
    	"is_main" boolean DEFAULT false NOT NULL,
    	"active" boolean DEFAULT true NOT NULL,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
    	CONSTRAINT "location_name_not_empty" CHECK (length(trim("company_locations"."name")) > 0),
    	CONSTRAINT "location_address_not_empty" CHECK (length(trim("company_locations"."address_line")) > 0 AND length(trim("company_locations"."city")) > 0)
    );


    ALTER TABLE "employer_settings" ALTER COLUMN "registered_address" DROP NOT NULL;

    ALTER TABLE "employer_settings" ALTER COLUMN "registered_postal_code" DROP NOT NULL;

    ALTER TABLE "employer_settings" ALTER COLUMN "registered_city" DROP NOT NULL;

    ALTER TABLE "employer_settings" ALTER COLUMN "work_address" DROP NOT NULL;

    ALTER TABLE "employer_settings" ALTER COLUMN "work_postal_code" DROP NOT NULL;

    ALTER TABLE "employer_settings" ALTER COLUMN "work_city" DROP NOT NULL;

    ALTER TABLE "employer_settings" ADD COLUMN "trade_name" text DEFAULT 'James Robinson' NOT NULL;

    ALTER TABLE "employer_settings" ADD COLUMN "tagline" text;

    ALTER TABLE "employer_settings" ADD COLUMN "vat_number" text;

    ALTER TABLE "employer_settings" ADD COLUMN "email" text;

    ALTER TABLE "employer_settings" ADD COLUMN "phone" text;

    ALTER TABLE "employer_settings" ADD COLUMN "website" text;

    ALTER TABLE "employer_settings" ADD COLUMN "logo_key" text;

    ALTER TABLE "employer_settings" ADD COLUMN "logo_content_type" text;

    ALTER TABLE "employer_settings" ADD COLUMN "avg_text" text;

    ALTER TABLE "generated_contracts" ADD COLUMN "employee_short_name" text;

    ALTER TABLE "generated_contracts" ADD COLUMN "location_id" uuid;

    ALTER TABLE "generated_contracts" ADD COLUMN "sign_place" text;

    ALTER TABLE "generated_contracts" ADD COLUMN "sign_date" timestamp with time zone;

    ALTER TABLE "generated_contracts" ADD COLUMN "employer_snapshot" jsonb;

    ALTER TABLE "generated_contracts" ADD COLUMN "invoer" jsonb;

    ALTER TABLE "generated_contracts" ADD COLUMN "handbook_document_id" uuid;

    ALTER TABLE "generated_contracts" ADD COLUMN "handbook_given_on" timestamp with time zone;

    ALTER TABLE "company_documents" ADD CONSTRAINT "company_documents_uploaded_by_user_id_users_id_fk" FOREIGN KEY ("uploaded_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;

    CREATE INDEX "company_documents_kind_idx" ON "company_documents" USING btree ("kind","created_at");

    CREATE UNIQUE INDEX "company_documents_token_idx" ON "company_documents" USING btree ("token");

    CREATE UNIQUE INDEX "company_locations_one_main" ON "company_locations" USING btree ("is_main") WHERE "company_locations"."is_main";

    ALTER TABLE "generated_contracts" ADD CONSTRAINT "generated_contracts_location_id_company_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."company_locations"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "generated_contracts" ADD CONSTRAINT "generated_contracts_handbook_document_id_company_documents_id_fk" FOREIGN KEY ("handbook_document_id") REFERENCES "public"."company_documents"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "company_locations" ENABLE ROW LEVEL SECURITY;

    ALTER TABLE "company_documents" ENABLE ROW LEVEL SECURITY;

    /* --- Bedrijfsgegevens: de naam in de kop, contact en de hoofdvestiging --- */
    UPDATE "employer_settings" SET
      "tagline" = COALESCE("tagline", 'Performance Agency'),
      "email" = COALESCE("email", 'support@jamesrobinson.nl'),
      "phone" = COALESCE("phone", '045 792 0009'),
      "website" = COALESCE("website", 'www.jamesrobinson.nl'),
      "updated_at" = now();

    /* Wie standaard tekent: voluit, zonder "dhr. J.", ook als de tekst net anders was dan in 0040. */
    UPDATE "employer_settings" SET "signatories" = 'Jim Coumans en Jim Kikken', "updated_at" = now()
    WHERE "signatories" ILIKE '%dhr.%';

    /* Ons adres is Aalbekerweg 4 in Hulsberg: dat is de hoofdvestiging, en voorlopig de enige standplaats. */
    INSERT INTO "company_locations" ("name", "address_line", "postal_code", "city", "phone", "email", "is_main")
    SELECT 'Hulsberg', 'Aalbekerweg 4', '6336 AD', 'Hulsberg', '045 792 0009', 'support@jamesrobinson.nl', true
    WHERE NOT EXISTS (SELECT 1 FROM "company_locations");

    /* --- Contracttekst: Personeelshandboek in plaats van Bedrijfsreglement --- */
    UPDATE "contract_template_articles" SET "body" = REPLACE("body", 'Werkgever heeft een Personeelshandboek / Bedrijfsreglement. Dit is van toepassing op de arbeidsovereenkomst. Werknemer heeft voorafgaand aan de ondertekening van deze arbeidsovereenkomst een exemplaar van het vigerend Personeelshandboek / Bedrijfsreglement ontvangen. Werknemer verklaart van de inhoud daarvan kennis te hebben genomen en het Personeelshandboek / Bedrijfsreglement te zullen naleven.', 'Het Personeelshandboek van de werkgever is van toepassing op deze arbeidsovereenkomst. De werknemer heeft voorafgaand aan de ondertekening een exemplaar van het geldende Personeelshandboek ontvangen, verklaart van de inhoud kennis te hebben genomen en zal het naleven.');

    UPDATE "contract_template_articles" SET "body" = REPLACE(REPLACE(REPLACE("body",
      'Personeelshandboek / Bedrijfsreglement', 'Personeelshandboek'),
      'Bedrijfsreglement / Personeelshandboek', 'Personeelshandboek'),
      'Bedrijfsreglement', 'Personeelshandboek');

    UPDATE "contract_template_articles" SET "body" = REPLACE(REPLACE(REPLACE("body",
      'het vigerende Personeelshandboek', 'het geldende Personeelshandboek'),
      'De werknemer gaat akkoord met het personeelshandboek en eventuele wijzigingen/uitbreidingen die in de toekomst worden doorgevoerd in desbetreffende handboek.',
      'De werknemer gaat akkoord met het Personeelshandboek en met wijzigingen en aanvullingen die de werkgever daarin later doorvoert.'),
      'het personeelshandboek', 'het Personeelshandboek');

    /* --- Salaris: het bedrag bij aanvang, met schaal en trede op de peildatum --- */
    UPDATE "contract_template_articles" SET "body" = REPLACE("body", 'Het salaris bedraagt ten tijde van het aangaan van de overeenkomst bruto {{salaris}} per maand ({{schaal_trede}}) bij een arbeidsduur van {{uren_per_week}} uur per week, exclusief {{vakantietoeslag_percent}}% vakantietoeslag.', 'Het salaris bedraagt bij aanvang van de arbeidsovereenkomst bruto {{salaris}} per maand bij een arbeidsduur van {{uren_per_week}} uur per week, exclusief {{vakantietoeslag_percent}}% vakantietoeslag.{{#als schaal}} Dit bedrag is gebaseerd op {{schaal_trede}} van het salarishuis van de werkgever, zoals dat gold op {{salaris_peildatum}}.{{/als}}');

    /* --- Arbeidstijd: bereikbaar op werkdagen, als maatwerk per contract --- */
    UPDATE "contract_template_articles" SET "body" = "body" || E'\n\n' || '{{#als bereikbaar}}Partijen spreken af dat de werknemer de overeengekomen {{uren_per_week}} uur per week in overleg met de werkgever verdeelt over de werkdagen maandag tot en met vrijdag. Daarnaast is de werknemer op die werkdagen tijdens kantoortijden{{kantoortijden}} redelijkerwijs bereikbaar voor korte afstemming met de werkgever, collega’s en opdrachtgevers. Tijd die de werknemer daarbij aan werkzaamheden besteedt, telt mee als arbeidstijd. Bereikbaarheid verplicht de werknemer niet tot het werken van meer uren dan overeengekomen.{{/als}}'
    WHERE "title" = 'Arbeidstijd' AND "body" NOT LIKE '%#als bereikbaar%';

    /* --- Nevenwerkzaamheden: met toestemming (standaard) of vrij behalve voor klanten --- */
    UPDATE "contract_template_articles" SET "title" = 'Nevenwerkzaamheden' WHERE "title" = 'Verbod van nevenwerkzaamheden';

    UPDATE "contract_template_articles" SET "body" = REPLACE("body", 'Het is de werknemer verboden gedurende de loop van de arbeidsovereenkomst nevenwerkzaamheden te verrichten voor een andere werkgever of opdrachtgever, direct of indirect, en zaken te doen of diensten te verlenen voor eigen rekening (al dan niet tegen vergoeding), behoudens voorafgaande schriftelijke toestemming van de werkgever. De werkgever zal deze toestemming niet onthouden, tenzij daarvoor een objectieve rechtvaardigingsgrond bestaat.', '{{#als nevenwerk_toestemming}}Het is de werknemer verboden gedurende de loop van de arbeidsovereenkomst nevenwerkzaamheden te verrichten voor een andere werkgever of opdrachtgever, direct of indirect, en zaken te doen of diensten te verlenen voor eigen rekening (al dan niet tegen vergoeding), behoudens voorafgaande schriftelijke toestemming van de werkgever. De werkgever zal deze toestemming niet onthouden, tenzij daarvoor een objectieve rechtvaardigingsgrond bestaat.{{/als}}{{#als nevenwerk_vrij}}Het staat de werknemer vrij om naast deze arbeidsovereenkomst nevenwerkzaamheden te verrichten, in loondienst of als zelfstandige. Dat geldt niet voor werkzaamheden voor of ten behoeve van klanten van de werkgever, en evenmin voor ondernemingen die met een klant van de werkgever in een groep zijn verbonden, zoals moeder-, dochter- en zustermaatschappijen. Onder klanten worden verstaan: opdrachtgevers voor wie de werkgever op dat moment werkzaamheden verricht of in de twaalf maanden daarvoor heeft verricht. Deze uitzondering is noodzakelijk om belangenverstrengeling te voorkomen en de klantrelaties en vertrouwelijke informatie van de werkgever te beschermen.' || E'\n' || '' || E'\n' || 'De werknemer meldt nevenwerkzaamheden vooraf schriftelijk aan de werkgever, met de naam van de opdrachtgever of werkgever, zodat de werkgever kan nagaan of het een klant betreft. Nevenwerkzaamheden mogen de goede vervulling van de functie en de naleving van de Arbeidstijdenwet niet in de weg staan.{{/als}}')
    WHERE "body" NOT LIKE '%#als nevenwerk_toestemming%';

    /* --- Begeleidende tekst: de link naar het personeelshandboek --- */
    UPDATE "contract_templates" SET "intro" = REPLACE("intro", 'Loop het rustig door en stel vooral vragen als iets niet duidelijk is.', '{{handboek_zin}}Loop het rustig door en stel vooral vragen als iets niet duidelijk is.')
    WHERE "intro" NOT LIKE '%handboek_zin%';

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('ca52f6c141f26b97c53155db06ab09dcd60bc93e4c4e83108a35e897acfcdb65', 1791537597712);
    RAISE NOTICE 'Toegepast: 0041_bedrijfsgegevens.';
  END IF;
END $jr_0041_bedrijfsgegevens$;

-- ---------------------------------------------------------------------------
-- 0042_standaardteksten
-- ---------------------------------------------------------------------------

DO $jr_0042_standaardteksten$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = '8e4d48e486519e2feca0e77870a873f628f3bea9b6242fc29ed4f44a28e29386') THEN
    RAISE NOTICE 'Overgeslagen: 0042_standaardteksten stond er al.';
  ELSE
    CREATE TABLE "text_templates" (
    	"key" text PRIMARY KEY NOT NULL,
    	"subject" text,
    	"body" text NOT NULL,
    	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
    	"updated_by_user_id" uuid
    );


    ALTER TABLE "employer_settings" ADD COLUMN "regelingen" text[] DEFAULT '{}'::text[] NOT NULL;

    ALTER TABLE "text_templates" ADD CONSTRAINT "text_templates_updated_by_user_id_users_id_fk" FOREIGN KEY ("updated_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "text_templates" ENABLE ROW LEVEL SECURITY;

    /* Bedrijfsbreed geregeld, zoals bevestigd: de drie verzekeringen uit het contract. */
    UPDATE "employer_settings" SET "regelingen" = ARRAY['ziekteverzuimverzekering', 'bedrijfsongevallenverzekering', 'beroepsaansprakelijkheidsverzekering']
    WHERE "regelingen" = '{}'::text[];

    /* --- Contracttekst laten kloppen --- */
    /* Nevenwerkzaamheden: het lid over ontslag en loonstop bij arbeidsongeschiktheid door nevenwerk
       is nietig (opzegverbod bij ziekte, art. 7:629 en 7:670 BW). Weg ermee. */
    UPDATE "contract_template_articles" SET "body" = REPLACE("body", '' || E'\n' || '' || E'\n' || 'Indien de werknemer arbeidsongeschikt wordt als gevolg van nevenwerkzaamheden die op grond van dit artikel zijn verboden, zal de werkgever gerechtigd zijn de arbeidsovereenkomst op die grond te doen eindigen althans zal de werkgever op grond van wanprestatie van de werknemer niet gehouden zijn tot doorbetaling van loon.', '');

    /* Boetes: de afwijking van 7:650 lid 3-5 geldt voor alle boetes en wijst de artikelen aan (lid 6). */
    UPDATE "contract_template_articles" SET "body" = REPLACE("body", 'De in deze overeenkomst opgenomen boetes komen ten goede aan de werkgever.' || E'\n' || '' || E'\n' || 'Als de boete ziet op een niet-nakoming van het relatiebeding, dan is deze rechtstreeks aan de werkgever verschuldigd en strekt deze tot persoonlijk voordeel. Hiermee wordt uitdrukkelijk afgeweken van artikel 7:650 lid 3-5 BW.', 'De boetes in deze overeenkomst zijn rechtstreeks aan de werkgever verschuldigd en komen ten goede aan de werkgever.' || E'\n' || '' || E'\n' || 'Voor de boetes in de artikelen over geheimhouding{{#als relatiebeding}} en het relatiebeding{{/als}} wijken partijen uitdrukkelijk af van artikel 7:650 lid 3, 4 en 5 van het Burgerlijk Wetboek. Deze afwijking geldt voor zover het loon van de werknemer hoger is dan het wettelijk minimumloon (artikel 7:650 lid 6 van het Burgerlijk Wetboek).');

    /* Werknemerspremies worden sinds 2013 niet meer op het loon ingehouden. */
    UPDATE "contract_template_articles" SET "body" = REPLACE("body", 'De eventuele premies voor deze verzekeringen worden door de werkgever betaald aan de Belastingdienst / UWV en ingehouden op het bruto loon van de werknemer.', 'De premies voor de werknemersverzekeringen komen voor rekening van de werkgever. De werkgever houdt op het loon de loonheffing in en draagt die af aan de Belastingdienst.');

    /* Verzekeringen: uit wat bedrijfsbreed geregeld is, niet vast in de tekst. */
    UPDATE "contract_template_articles" SET "body" = REPLACE("body", 'Werkgever heeft ten behoeve van werknemer een ziekteverzuimverzekering en een bedrijfsongevallenverzekering afgesloten en, indien noodzakelijk, een beroepsaansprakelijkheidsverzekering. De premies worden door werkgever voldaan.', '{{#als verzekeringen}}De werkgever heeft {{verzekeringen_zin}} afgesloten. De premies daarvan komen voor rekening van de werkgever.{{/als}}');

    /* Eenzijdig wijzigen: de maatstaf van de wet (art. 7:613 BW), niet "naar zijn oordeel". */
    UPDATE "contract_template_articles" SET "body" = REPLACE("body", 'De in deze overeenkomst van werkgever opgenomen (arbeids-)voorwaarden kunnen binnen de grenzen van redelijkheid door werkgever eenzijdig gewijzigd worden, indien de omstandigheden daartoe naar zijn oordeel aanleiding geven.', 'De werkgever kan de arbeidsvoorwaarden in deze overeenkomst eenzijdig wijzigen als de werkgever daarbij een zodanig zwaarwichtig belang heeft dat het belang van de werknemer dat door de wijziging zou worden geschaad, daarvoor naar maatstaven van redelijkheid en billijkheid moet wijken (artikel 7:613 van het Burgerlijk Wetboek).');

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('8e4d48e486519e2feca0e77870a873f628f3bea9b6242fc29ed4f44a28e29386', 1791540491448);
    RAISE NOTICE 'Toegepast: 0042_standaardteksten.';
  END IF;
END $jr_0042_standaardteksten$;

-- ---------------------------------------------------------------------------
-- 0043_loonheffingsformulier
-- ---------------------------------------------------------------------------

DO $jr_0043_loonheffingsformulier$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = '8f496686dafdc30ae40489f62e22afc2b3fe16438fb7f692ddf191b8f54de07f') THEN
    RAISE NOTICE 'Overgeslagen: 0043_loonheffingsformulier stond er al.';
  ELSE
    ALTER TABLE "company_documents" DROP CONSTRAINT "company_document_kind_valid";

    ALTER TABLE "company_documents" ADD CONSTRAINT "company_document_kind_valid" CHECK ("company_documents"."kind" IN ('personeelshandboek', 'loonheffingsformulier'));

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('8f496686dafdc30ae40489f62e22afc2b3fe16438fb7f692ddf191b8f54de07f', 1791548327684);
    RAISE NOTICE 'Toegepast: 0043_loonheffingsformulier.';
  END IF;
END $jr_0043_loonheffingsformulier$;

-- ---------------------------------------------------------------------------
-- 0044_losse_contacten
-- ---------------------------------------------------------------------------

DO $jr_0044_losse_contacten$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = '7cc9eba57c7d902280466c0a5a7112683caebd1f845b8a611b0d1af04e7d7411') THEN
    RAISE NOTICE 'Overgeslagen: 0044_losse_contacten stond er al.';
  ELSE
    ALTER TABLE "contacts" DROP CONSTRAINT "contact_hoort_bij_een";

    ALTER TABLE "contacts" ADD CONSTRAINT "contact_niet_bij_allebei" CHECK ("contacts"."organization_id" IS NULL OR "contacts"."partner_id" IS NULL);

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('7cc9eba57c7d902280466c0a5a7112683caebd1f845b8a611b0d1af04e7d7411', 1791553449670);
    RAISE NOTICE 'Toegepast: 0044_losse_contacten.';
  END IF;
END $jr_0044_losse_contacten$;

-- ---------------------------------------------------------------------------
-- 0045_contact_bedrijfsnaam
-- ---------------------------------------------------------------------------

DO $jr_0045_contact_bedrijfsnaam$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = '2986eec5dc102622e44ecee746673a2ac7b48f17979a17507107a50bac47448f') THEN
    RAISE NOTICE 'Overgeslagen: 0045_contact_bedrijfsnaam stond er al.';
  ELSE
    ALTER TABLE "contacts" ADD COLUMN "company_name" text;

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('2986eec5dc102622e44ecee746673a2ac7b48f17979a17507107a50bac47448f', 1791553513903);
    RAISE NOTICE 'Toegepast: 0045_contact_bedrijfsnaam.';
  END IF;
END $jr_0045_contact_bedrijfsnaam$;

-- ---------------------------------------------------------------------------
-- 0046_salaris_fulltime
-- ---------------------------------------------------------------------------

DO $jr_0046_salaris_fulltime$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = '24680f99a9f8cc429b1036425cc9928af2ce927c8aba842e68305a39339524ab') THEN
    RAISE NOTICE 'Overgeslagen: 0046_salaris_fulltime stond er al.';
  ELSE
    -- Artikel salaris: bij deeltijd ook het salaris bij een volledige werkweek
    -- en de deeltijdfactor. Alleen waar de standaardzin nog staat; een eigen
    -- tekst blijft zoals hij is.
    UPDATE "contract_template_articles"
    SET "body" = REPLACE(
      "body",
      'zoals dat gold op {{salaris_peildatum}}.{{/als}}',
      'zoals dat gold op {{salaris_peildatum}}.{{/als}}{{#als deeltijd}} Bij een volledige werkweek van {{uren_fulltime}} uur is dat bruto {{salaris_fulltime}} per maand; de deeltijdfactor is {{deeltijdfactor}}.{{/als}}'
    )
    WHERE "body" LIKE '%zoals dat gold op {{salaris_peildatum}}.{{/als}}%'
      AND "body" NOT LIKE '%{{#als deeltijd}}%';

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('24680f99a9f8cc429b1036425cc9928af2ce927c8aba842e68305a39339524ab', 1791554384470);
    RAISE NOTICE 'Toegepast: 0046_salaris_fulltime.';
  END IF;
END $jr_0046_salaris_fulltime$;

-- ---------------------------------------------------------------------------
-- 0047_persoonsgegevens_compleet
-- ---------------------------------------------------------------------------

DO $jr_0047_persoonsgegevens_compleet$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = '6af0ca6f92486d9ba8da119e6d896a78949857ce881aa9ab8ff83a6f51b202aa') THEN
    RAISE NOTICE 'Overgeslagen: 0047_persoonsgegevens_compleet stond er al.';
  ELSE
    ALTER TABLE "personal_records" ADD COLUMN "gender" text;

    ALTER TABLE "personal_records" ADD COLUMN "nationality" text;

    ALTER TABLE "personal_records" ADD COLUMN "private_email" text;

    ALTER TABLE "personal_records" ADD COLUMN "private_phone" text;

    ALTER TABLE "personal_records" ADD COLUMN "emergency_name" text;

    ALTER TABLE "personal_records" ADD COLUMN "emergency_relation" text;

    ALTER TABLE "personal_records" ADD COLUMN "emergency_phone" text;

    ALTER TABLE "personal_records" ADD CONSTRAINT "personal_record_gender_valid" CHECK ("personal_records"."gender" IS NULL OR "personal_records"."gender" IN ('man', 'vrouw', 'x'));

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('6af0ca6f92486d9ba8da119e6d896a78949857ce881aa9ab8ff83a6f51b202aa', 1791554817581);
    RAISE NOTICE 'Toegepast: 0047_persoonsgegevens_compleet.';
  END IF;
END $jr_0047_persoonsgegevens_compleet$;

-- ---------------------------------------------------------------------------
-- 0048_salarisadministratie
-- ---------------------------------------------------------------------------

DO $jr_0048_salarisadministratie$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = 'c895cd9536318431247e20f2c172e78570661ad0334aee40a38afd804cc259c6') THEN
    RAISE NOTICE 'Overgeslagen: 0048_salarisadministratie stond er al.';
  ELSE
    ALTER TABLE "employer_settings" ADD COLUMN "payroll_contact_id" uuid;

    ALTER TABLE "employer_settings" ADD CONSTRAINT "employer_settings_payroll_contact_id_contacts_id_fk" FOREIGN KEY ("payroll_contact_id") REFERENCES "public"."contacts"("id") ON DELETE set null ON UPDATE no action;

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('c895cd9536318431247e20f2c172e78570661ad0334aee40a38afd804cc259c6', 1791881556056);
    RAISE NOTICE 'Toegepast: 0048_salarisadministratie.';
  END IF;
END $jr_0048_salarisadministratie$;

-- ---------------------------------------------------------------------------
-- 0049_uitingen_check
-- ---------------------------------------------------------------------------

DO $jr_0049_uitingen_check$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = '697ce777bbd9287f619f5f0081151348a12d6946bded3ddb4f34f6475623db5c') THEN
    RAISE NOTICE 'Overgeslagen: 0049_uitingen_check stond er al.';
  ELSE
    CREATE TYPE "public"."check_categorie" AS ENUM('merk', 'afspraak', 'toon', 'doelgroep', 'taal', 'feiten', 'huisstijl', 'overig');

    CREATE TYPE "public"."check_oordeel" AS ENUM('groen', 'oranje', 'rood');

    CREATE TYPE "public"."check_status" AS ENUM('wacht', 'bezig', 'klaar', 'fout');

    CREATE TABLE "check_regels" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"titel" text NOT NULL,
    	"tekst" text NOT NULL,
    	"categorie" "check_categorie" DEFAULT 'overig' NOT NULL,
    	"actief" boolean DEFAULT true NOT NULL,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
    	"updated_by_user_id" uuid,
    	CONSTRAINT "check_regel_titel_not_empty" CHECK (length(trim("check_regels"."titel")) > 0),
    	CONSTRAINT "check_regel_tekst_not_empty" CHECK (length(trim("check_regels"."tekst")) > 0)
    );


    CREATE TABLE "klant_afspraken" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"organization_id" uuid NOT NULL,
    	"tekst" text NOT NULL,
    	"categorie" "check_categorie" DEFAULT 'afspraak' NOT NULL,
    	"merk_id" uuid,
    	"doelgroep_id" uuid,
    	"kanaal" text,
    	"soort" text,
    	"actief" boolean DEFAULT true NOT NULL,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	"created_by_user_id" uuid,
    	CONSTRAINT "klant_afspraak_tekst_not_empty" CHECK (length(trim("klant_afspraken"."tekst")) > 0)
    );


    CREATE TABLE "klant_merken" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"organization_id" uuid NOT NULL,
    	"naam" text NOT NULL,
    	"omschrijving" text,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	CONSTRAINT "klant_merk_naam_not_empty" CHECK (length(trim("klant_merken"."naam")) > 0)
    );


    CREATE TABLE "uiting_checks" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"organization_id" uuid NOT NULL,
    	"titel" text NOT NULL,
    	"soort" text NOT NULL,
    	"kanaal" text,
    	"merk_id" uuid,
    	"kanaal_merk_id" uuid,
    	"doelgroep_id" uuid,
    	"campaign_id" uuid,
    	"doel" text,
    	"tekst" text,
    	"uiting_url" text,
    	"lp_url" text,
    	"toelichting" text,
    	"bestanden" jsonb DEFAULT '[]'::jsonb NOT NULL,
    	"versie" integer DEFAULT 1 NOT NULL,
    	"vorige_check_id" uuid,
    	"status" "check_status" DEFAULT 'wacht' NOT NULL,
    	"oordeel" "check_oordeel",
    	"uitkomst" jsonb,
    	"fout" text,
    	"invoer_tokens" integer,
    	"uitvoer_tokens" integer,
    	"gestart_op" timestamp with time zone,
    	"klaar_op" timestamp with time zone,
    	"vrijgegeven_op" timestamp with time zone,
    	"vrijgegeven_door_user_id" uuid,
    	"vrijgave_reden" text,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	"created_by_user_id" uuid,
    	CONSTRAINT "uiting_check_titel_not_empty" CHECK (length(trim("uiting_checks"."titel")) > 0),
    	CONSTRAINT "uiting_check_heeft_uiting" CHECK (length(trim(coalesce("uiting_checks"."tekst", ''))) > 0 OR "uiting_checks"."uiting_url" IS NOT NULL OR jsonb_array_length("uiting_checks"."bestanden") > 0),
    	CONSTRAINT "uiting_check_vrijgave_na_check" CHECK ("uiting_checks"."vrijgegeven_op" IS NULL OR "uiting_checks"."status" = 'klaar')
    );


    ALTER TABLE "brand_files" ADD COLUMN "merk_id" uuid;

    ALTER TABLE "organization_audiences" ADD COLUMN "address" "voice_address";

    ALTER TABLE "organization_audiences" ADD COLUMN "style_notes" text;

    ALTER TABLE "check_regels" ADD CONSTRAINT "check_regels_updated_by_user_id_users_id_fk" FOREIGN KEY ("updated_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "klant_afspraken" ADD CONSTRAINT "klant_afspraken_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "klant_afspraken" ADD CONSTRAINT "klant_afspraken_merk_id_klant_merken_id_fk" FOREIGN KEY ("merk_id") REFERENCES "public"."klant_merken"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "klant_afspraken" ADD CONSTRAINT "klant_afspraken_doelgroep_id_organization_audiences_id_fk" FOREIGN KEY ("doelgroep_id") REFERENCES "public"."organization_audiences"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "klant_afspraken" ADD CONSTRAINT "klant_afspraken_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "klant_merken" ADD CONSTRAINT "klant_merken_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "uiting_checks" ADD CONSTRAINT "uiting_checks_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "uiting_checks" ADD CONSTRAINT "uiting_checks_merk_id_klant_merken_id_fk" FOREIGN KEY ("merk_id") REFERENCES "public"."klant_merken"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "uiting_checks" ADD CONSTRAINT "uiting_checks_kanaal_merk_id_klant_merken_id_fk" FOREIGN KEY ("kanaal_merk_id") REFERENCES "public"."klant_merken"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "uiting_checks" ADD CONSTRAINT "uiting_checks_doelgroep_id_organization_audiences_id_fk" FOREIGN KEY ("doelgroep_id") REFERENCES "public"."organization_audiences"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "uiting_checks" ADD CONSTRAINT "uiting_checks_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "uiting_checks" ADD CONSTRAINT "uiting_checks_vorige_check_id_uiting_checks_id_fk" FOREIGN KEY ("vorige_check_id") REFERENCES "public"."uiting_checks"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "uiting_checks" ADD CONSTRAINT "uiting_checks_vrijgegeven_door_user_id_users_id_fk" FOREIGN KEY ("vrijgegeven_door_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "uiting_checks" ADD CONSTRAINT "uiting_checks_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;

    CREATE INDEX "klant_afspraken_org_idx" ON "klant_afspraken" USING btree ("organization_id");

    CREATE UNIQUE INDEX "klant_merken_org_naam_idx" ON "klant_merken" USING btree ("organization_id",lower("naam"));

    CREATE INDEX "uiting_checks_org_idx" ON "uiting_checks" USING btree ("organization_id","created_at");

    CREATE INDEX "uiting_checks_created_idx" ON "uiting_checks" USING btree ("created_at");

    ALTER TABLE "brand_files" ADD CONSTRAINT "brand_files_merk_id_klant_merken_id_fk" FOREIGN KEY ("merk_id") REFERENCES "public"."klant_merken"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "check_regels" ENABLE ROW LEVEL SECURITY;

    ALTER TABLE "klant_merken" ENABLE ROW LEVEL SECURITY;

    ALTER TABLE "klant_afspraken" ENABLE ROW LEVEL SECURITY;

    ALTER TABLE "uiting_checks" ENABLE ROW LEVEL SECURITY;

    INSERT INTO "check_regels" ("titel", "tekst", "categorie") VALUES
      ('Foutloos Nederlands', 'Geen spelfouten, typefouten of grammaticafouten. Let op samenstellingen, d/t, hoofdletters en leestekens. Merk- en productnamen precies zoals de klant ze schrijft.', 'taal'),
      ('Het juiste merk', 'Het logo van het merk waar de inhoud over gaat staat erop, in de juiste variant voor de achtergrond, goed leesbaar en niet vervormd.', 'merk'),
      ('Klopt met de landingspagina', 'Aanbod, prijzen, data, tijden en voorwaarden in de uiting zijn dezelfde als op de pagina waar hij naartoe linkt. Wat de uiting belooft, vindt de bezoeker daar terug.', 'feiten'),
      ('Eén duidelijke actie', 'De uiting vraagt om één ding (reserveren, tickets kopen, aanvragen), en dat past bij het doel.', 'overig'),
      ('Geen loze beloftes', 'Geen beloftes, garanties of superlatieven die we niet kunnen onderbouwen.', 'feiten'),
      ('Aanspreekvorm consequent', 'Je of u, zoals afgesproken voor dit merk en deze doelgroep, en in de hele uiting hetzelfde.', 'toon');

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('697ce777bbd9287f619f5f0081151348a12d6946bded3ddb4f34f6475623db5c', 1792574576805);
    RAISE NOTICE 'Toegepast: 0049_uitingen_check.';
  END IF;
END $jr_0049_uitingen_check$;

-- ---------------------------------------------------------------------------
-- 0050_partneraanvragen
-- ---------------------------------------------------------------------------

DO $jr_0050_partneraanvragen$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = '706125abaebec49f6d91b6c4a4ff008cf907340177f11659af553d9ff803faa1') THEN
    RAISE NOTICE 'Overgeslagen: 0050_partneraanvragen stond er al.';
  ELSE
    ALTER TYPE "public"."partner_type" ADD VALUE 'animator' BEFORE 'other';

    CREATE TABLE "partner_aanvraag_werk" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"aanvraag_id" uuid NOT NULL,
    	"naam" text NOT NULL,
    	"omschrijving" text,
    	"uren_honderdsten" integer NOT NULL,
    	"uurtarief_cents" integer NOT NULL,
    	"aan" boolean DEFAULT false NOT NULL,
    	"volgorde" integer DEFAULT 0 NOT NULL,
    	CONSTRAINT "partner_aanvraag_werk_naam_not_empty" CHECK (length(trim("partner_aanvraag_werk"."naam")) > 0),
    	CONSTRAINT "partner_aanvraag_werk_uren_positive" CHECK ("partner_aanvraag_werk"."uren_honderdsten" > 0),
    	CONSTRAINT "partner_aanvraag_werk_tarief_positive" CHECK ("partner_aanvraag_werk"."uurtarief_cents" > 0)
    );


    CREATE TABLE "partner_aanvragen" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"organization_id" uuid NOT NULL,
    	"titel" text NOT NULL,
    	"specialisme" text NOT NULL,
    	"vraag" text NOT NULL,
    	"branche" text,
    	"voorkeursdatum" date,
    	"datum_toelichting" text,
    	"locatie" text,
    	"dagdelen" integer,
    	"stuks" integer,
    	"status" text DEFAULT 'open' NOT NULL,
    	"quote_id" uuid,
    	"notities" text,
    	"created_by_user_id" uuid,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
    	CONSTRAINT "partner_aanvraag_titel_not_empty" CHECK (length(trim("partner_aanvragen"."titel")) > 0),
    	CONSTRAINT "partner_aanvraag_vraag_not_empty" CHECK (length(trim("partner_aanvragen"."vraag")) > 0),
    	CONSTRAINT "partner_aanvraag_status_geldig" CHECK ("partner_aanvragen"."status" IN ('open', 'voorstel', 'geannuleerd')),
    	CONSTRAINT "partner_aanvraag_omvang_positive" CHECK (("partner_aanvragen"."dagdelen" IS NULL OR "partner_aanvragen"."dagdelen" > 0) AND ("partner_aanvragen"."stuks" IS NULL OR "partner_aanvragen"."stuks" > 0))
    );


    CREATE TABLE "partner_pakketten" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"partner_id" uuid NOT NULL,
    	"specialisme" text NOT NULL,
    	"naam" text NOT NULL,
    	"omschrijving" text,
    	"prijs_cents" integer NOT NULL,
    	"eenheid" text DEFAULT 'opdracht' NOT NULL,
    	"geldig_tot" date,
    	"actief" boolean DEFAULT true NOT NULL,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
    	CONSTRAINT "partner_pakket_naam_not_empty" CHECK (length(trim("partner_pakketten"."naam")) > 0),
    	CONSTRAINT "partner_pakket_prijs_positive" CHECK ("partner_pakketten"."prijs_cents" > 0),
    	CONSTRAINT "partner_pakket_eenheid_geldig" CHECK ("partner_pakketten"."eenheid" IN ('opdracht', 'dagdeel', 'dag', 'uur', 'stuk'))
    );


    CREATE TABLE "partner_uitvragen" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"aanvraag_id" uuid NOT NULL,
    	"partner_id" uuid NOT NULL,
    	"pakket_id" uuid,
    	"indicatie_cents" integer,
    	"status" text DEFAULT 'verstuurd' NOT NULL,
    	"link_versie" integer DEFAULT 1 NOT NULL,
    	"verstuurd_op" timestamp with time zone DEFAULT now() NOT NULL,
    	"mail_fout" text,
    	"beschikbaar" boolean,
    	"andere_datum" text,
    	"antwoord_pakket_id" uuid,
    	"antwoord_prijs_cents" integer,
    	"antwoord_opmerking" text,
    	"beantwoord_op" timestamp with time zone,
    	"prijs_cents" integer,
    	"bevestigd_op" timestamp with time zone,
    	"bevestigd_door_user_id" uuid,
    	"beoordeling" integer,
    	"beoordeling_notitie" text,
    	"created_by_user_id" uuid,
    	CONSTRAINT "partner_uitvraag_status_geldig" CHECK ("partner_uitvragen"."status" IN ('verstuurd', 'beantwoord', 'bevestigd', 'afgewezen')),
    	CONSTRAINT "partner_uitvraag_prijzen_positive" CHECK (("partner_uitvragen"."antwoord_prijs_cents" IS NULL OR "partner_uitvragen"."antwoord_prijs_cents" > 0) AND ("partner_uitvragen"."prijs_cents" IS NULL OR "partner_uitvragen"."prijs_cents" > 0)),
    	CONSTRAINT "partner_uitvraag_beoordeling_geldig" CHECK ("partner_uitvragen"."beoordeling" IS NULL OR "partner_uitvragen"."beoordeling" BETWEEN 1 AND 5),
    	CONSTRAINT "partner_uitvraag_bevestigd_met_prijs" CHECK ("partner_uitvragen"."status" <> 'bevestigd' OR "partner_uitvragen"."prijs_cents" IS NOT NULL)
    );


    CREATE TABLE "partner_werk_sjablonen" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"naam" text NOT NULL,
    	"omschrijving" text,
    	"uren_honderdsten" integer NOT NULL,
    	"uurtarief_cents" integer NOT NULL,
    	"standaard_aan" boolean DEFAULT false NOT NULL,
    	"volgorde" integer DEFAULT 0 NOT NULL,
    	"actief" boolean DEFAULT true NOT NULL,
    	CONSTRAINT "partner_werk_sjabloon_naam_not_empty" CHECK (length(trim("partner_werk_sjablonen"."naam")) > 0),
    	CONSTRAINT "partner_werk_sjabloon_uren_positive" CHECK ("partner_werk_sjablonen"."uren_honderdsten" > 0),
    	CONSTRAINT "partner_werk_sjabloon_tarief_positive" CHECK ("partner_werk_sjablonen"."uurtarief_cents" > 0)
    );


    ALTER TABLE "partners" ADD COLUMN "specialismen" text[] DEFAULT ARRAY[]::text[] NOT NULL;

    ALTER TABLE "partners" ADD COLUMN "branches" text[] DEFAULT ARRAY[]::text[] NOT NULL;

    ALTER TABLE "partners" ADD COLUMN "werkgebied" text;

    ALTER TABLE "partners" ADD COLUMN "sterktes" text;

    ALTER TABLE "partner_aanvraag_werk" ADD CONSTRAINT "partner_aanvraag_werk_aanvraag_id_partner_aanvragen_id_fk" FOREIGN KEY ("aanvraag_id") REFERENCES "public"."partner_aanvragen"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "partner_aanvragen" ADD CONSTRAINT "partner_aanvragen_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "partner_aanvragen" ADD CONSTRAINT "partner_aanvragen_quote_id_quotes_id_fk" FOREIGN KEY ("quote_id") REFERENCES "public"."quotes"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "partner_aanvragen" ADD CONSTRAINT "partner_aanvragen_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "partner_pakketten" ADD CONSTRAINT "partner_pakketten_partner_id_partners_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "partner_uitvragen" ADD CONSTRAINT "partner_uitvragen_aanvraag_id_partner_aanvragen_id_fk" FOREIGN KEY ("aanvraag_id") REFERENCES "public"."partner_aanvragen"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "partner_uitvragen" ADD CONSTRAINT "partner_uitvragen_partner_id_partners_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "partner_uitvragen" ADD CONSTRAINT "partner_uitvragen_pakket_id_partner_pakketten_id_fk" FOREIGN KEY ("pakket_id") REFERENCES "public"."partner_pakketten"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "partner_uitvragen" ADD CONSTRAINT "partner_uitvragen_antwoord_pakket_id_partner_pakketten_id_fk" FOREIGN KEY ("antwoord_pakket_id") REFERENCES "public"."partner_pakketten"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "partner_uitvragen" ADD CONSTRAINT "partner_uitvragen_bevestigd_door_user_id_users_id_fk" FOREIGN KEY ("bevestigd_door_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "partner_uitvragen" ADD CONSTRAINT "partner_uitvragen_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;

    CREATE INDEX "partner_aanvraag_werk_idx" ON "partner_aanvraag_werk" USING btree ("aanvraag_id");

    CREATE INDEX "partner_aanvragen_org_idx" ON "partner_aanvragen" USING btree ("organization_id");

    CREATE INDEX "partner_aanvragen_created_idx" ON "partner_aanvragen" USING btree ("created_at");

    CREATE INDEX "partner_pakketten_partner_idx" ON "partner_pakketten" USING btree ("partner_id");

    CREATE UNIQUE INDEX "partner_uitvragen_paar_idx" ON "partner_uitvragen" USING btree ("aanvraag_id","partner_id");

    CREATE INDEX "partner_uitvragen_partner_idx" ON "partner_uitvragen" USING btree ("partner_id");

    ALTER TABLE "partner_pakketten" ENABLE ROW LEVEL SECURITY;

    ALTER TABLE "partner_werk_sjablonen" ENABLE ROW LEVEL SECURITY;

    ALTER TABLE "partner_aanvragen" ENABLE ROW LEVEL SECURITY;

    ALTER TABLE "partner_aanvraag_werk" ENABLE ROW LEVEL SECURITY;

    ALTER TABLE "partner_uitvragen" ENABLE ROW LEVEL SECURITY;

    INSERT INTO "partner_werk_sjablonen" ("naam", "omschrijving", "uren_honderdsten", "uurtarief_cents", "standaard_aan", "volgorde") VALUES
      ('Basisfee: acquisitie en coördinatie', 'De aanvraag uitzetten, partners vergelijken en de opdracht regelen.', 100, 10000, true, 10),
      ('Briefing van de partner', 'De opdracht uitwerken tot een briefing en die met de partner doorlopen.', 100, 10000, false, 20),
      ('Uitwerking', 'Wat wij na de opname of het ontwerp zelf doen: selectie, montage, opmaak, inzet in campagnes.', 200, 10000, false, 30);

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('706125abaebec49f6d91b6c4a4ff008cf907340177f11659af553d9ff803faa1', 1792658417211);
    RAISE NOTICE 'Toegepast: 0050_partneraanvragen.';
  END IF;
END $jr_0050_partneraanvragen$;

-- ---------------------------------------------------------------------------
-- 0051_partnerofferte
-- ---------------------------------------------------------------------------

DO $jr_0051_partnerofferte$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = '517cdb66514f9a976c10b9245070d867ab0439a1ba0def15fd8b49f654763bce') THEN
    RAISE NOTICE 'Overgeslagen: 0051_partnerofferte stond er al.';
  ELSE
    ALTER TABLE "partner_uitvragen" ADD COLUMN "handmatig" boolean DEFAULT false NOT NULL;

    ALTER TABLE "partner_uitvragen" ADD COLUMN "offerte_naam" text;

    ALTER TABLE "partner_uitvragen" ADD COLUMN "offerte_type" text;

    ALTER TABLE "partner_uitvragen" ADD COLUMN "offerte_sleutel" text;

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('517cdb66514f9a976c10b9245070d867ab0439a1ba0def15fd8b49f654763bce', 1792739983519);
    RAISE NOTICE 'Toegepast: 0051_partnerofferte.';
  END IF;
END $jr_0051_partnerofferte$;

-- ---------------------------------------------------------------------------
-- 0052_resultaten
-- ---------------------------------------------------------------------------

DO $jr_0052_resultaten$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = 'f7cab52f6a99178fa53a0a95104eb2c686d34eb2158af9592a06a45160360a2d') THEN
    RAISE NOTICE 'Overgeslagen: 0052_resultaten stond er al.';
  ELSE
    CREATE TYPE "public"."main_goal" AS ENUM('aanvragen', 'reserveringen', 'omzet', 'naamsbekendheid');

    ALTER TABLE "organizations" ADD COLUMN "main_goal" "main_goal";

    ALTER TABLE "organizations" ADD COLUMN "live_on" date;

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('f7cab52f6a99178fa53a0a95104eb2c686d34eb2158af9592a06a45160360a2d', 1794400750282);
    RAISE NOTICE 'Toegepast: 0052_resultaten.';
  END IF;
END $jr_0052_resultaten$;

-- ---------------------------------------------------------------------------
-- 0053_rapportage_acties
-- ---------------------------------------------------------------------------

DO $jr_0053_rapportage_acties$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = '43882ccb3c3980e4a5ff66b03c32a70341319477430ec01b250a4333c5aca228') THEN
    RAISE NOTICE 'Overgeslagen: 0053_rapportage_acties stond er al.';
  ELSE
    CREATE TABLE "report_actions" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"organization_id" uuid NOT NULL,
    	"month" text NOT NULL,
    	"finding_code" text NOT NULL,
    	"finding_title" text NOT NULL,
    	"action" text NOT NULL,
    	"owner" text NOT NULL,
    	"status" text DEFAULT 'gepland' NOT NULL,
    	"created_by_user_id" uuid,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	CONSTRAINT "report_actions_month_format" CHECK ("report_actions"."month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
    	CONSTRAINT "report_actions_owner_valid" CHECK ("report_actions"."owner" IN ('wij', 'jullie', 'kost_geld')),
    	CONSTRAINT "report_actions_status_valid" CHECK ("report_actions"."status" IN ('gepland', 'bezig', 'klaar')),
    	CONSTRAINT "report_actions_action_not_empty" CHECK (length(trim("report_actions"."action")) > 0)
    );


    ALTER TABLE "report_actions" ADD CONSTRAINT "report_actions_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "report_actions" ADD CONSTRAINT "report_actions_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;

    CREATE UNIQUE INDEX "report_actions_uniek_idx" ON "report_actions" USING btree ("organization_id","month","finding_code","action");

    CREATE INDEX "report_actions_org_month_idx" ON "report_actions" USING btree ("organization_id","month");

    ALTER TABLE "report_actions" ENABLE ROW LEVEL SECURITY;

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('43882ccb3c3980e4a5ff66b03c32a70341319477430ec01b250a4333c5aca228', 1794408330434);
    RAISE NOTICE 'Toegepast: 0053_rapportage_acties.';
  END IF;
END $jr_0053_rapportage_acties$;

-- ---------------------------------------------------------------------------
-- 0054_voorstelgenerator
-- ---------------------------------------------------------------------------

DO $jr_0054_voorstelgenerator$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = 'f0910d1e82eb6a278568e8ce3b75d79d9328dfbe72aa93316faf3b6b579f0783') THEN
    RAISE NOTICE 'Overgeslagen: 0054_voorstelgenerator stond er al.';
  ELSE
    CREATE TABLE "proposal_settings" (
    	"key" text PRIMARY KEY NOT NULL,
    	"data" jsonb NOT NULL,
    	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
    );


    CREATE TABLE "proposals" (
    	"id" text PRIMARY KEY NOT NULL,
    	"naam" text NOT NULL,
    	"bedrijfsnaam" text,
    	"plaats" text,
    	"organization_id" uuid,
    	"staat" jsonb NOT NULL,
    	"updated_by_user_id" uuid,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
    	CONSTRAINT "proposals_id_format" CHECK ("proposals"."id" ~ '^[a-z0-9][a-z0-9-]{0,80}$'),
    	CONSTRAINT "proposals_naam_not_empty" CHECK (length(trim("proposals"."naam")) > 0)
    );


    ALTER TABLE "proposals" ADD CONSTRAINT "proposals_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "proposals" ADD CONSTRAINT "proposals_updated_by_user_id_users_id_fk" FOREIGN KEY ("updated_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;

    CREATE INDEX "proposals_updated_idx" ON "proposals" USING btree ("updated_at");

    ALTER TABLE "proposals" ENABLE ROW LEVEL SECURITY;

    ALTER TABLE "proposal_settings" ENABLE ROW LEVEL SECURITY;

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('f0910d1e82eb6a278568e8ce3b75d79d9328dfbe72aa93316faf3b6b579f0783', 1794415927267);
    RAISE NOTICE 'Toegepast: 0054_voorstelgenerator.';
  END IF;
END $jr_0054_voorstelgenerator$;

-- ---------------------------------------------------------------------------
-- 0055_voorstel_profiel
-- ---------------------------------------------------------------------------

DO $jr_0055_voorstel_profiel$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = 'af5ea856e591f45d088a169a091d5f51dc6cfc8f1b0f59a259e18a6e5c0673a2') THEN
    RAISE NOTICE 'Overgeslagen: 0055_voorstel_profiel stond er al.';
  ELSE
    ALTER TABLE "users" ADD COLUMN "sell_rate_cents" integer;

    ALTER TABLE "users" ADD COLUMN "voorstel_profiel" jsonb;

    -- De verkooptarieven zoals Jim ze opgaf (18 november 2026). Alleen invullen waar
    -- nog niets staat, en alleen bij medewerkers (geen organisatie). Gezocht op de
    -- volledige naam of op de naam die bij het account staat.
    UPDATE "users" SET "sell_rate_cents" = 12500
    WHERE "organization_id" IS NULL AND "sell_rate_cents" IS NULL
      AND lower(coalesce(nullif(concat_ws(' ', "first_name", "infix", "last_name"), ''), "name", '')) IN ('jim coumans', 'jim kikken', 'stan doyen', 'gino smits');

    UPDATE "users" SET "sell_rate_cents" = 10000
    WHERE "organization_id" IS NULL AND "sell_rate_cents" IS NULL
      AND lower(coalesce(nullif(concat_ws(' ', "first_name", "infix", "last_name"), ''), "name", '')) IN ('alex grau', 'daan voncken', 'jordy knubben');

    -- Afwijkende tarieven die in een voorstel gekozen kunnen worden.
    UPDATE "users" SET "voorstel_profiel" = '{"tarieven":[15000]}'::jsonb
    WHERE "organization_id" IS NULL AND "voorstel_profiel" IS NULL
      AND lower(coalesce(nullif(concat_ws(' ', "first_name", "infix", "last_name"), ''), "name", '')) IN ('jim coumans', 'jim kikken', 'stan doyen');

    UPDATE "users" SET "voorstel_profiel" = '{"tarieven":[7500]}'::jsonb
    WHERE "organization_id" IS NULL AND "voorstel_profiel" IS NULL
      AND lower(coalesce(nullif(concat_ws(' ', "first_name", "infix", "last_name"), ''), "name", '')) = 'jordy knubben';

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('af5ea856e591f45d088a169a091d5f51dc6cfc8f1b0f59a259e18a6e5c0673a2', 1795019770969);
    RAISE NOTICE 'Toegepast: 0055_voorstel_profiel.';
  END IF;
END $jr_0055_voorstel_profiel$;

-- ---------------------------------------------------------------------------
-- 0056_linkedin_verbinding
-- ---------------------------------------------------------------------------

DO $jr_0056_linkedin_verbinding$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = '6dd8e6694c6bdbfcb0da1ed5ec7db49e5e42c3dabbdc14e2ba408b9d15964a98') THEN
    RAISE NOTICE 'Overgeslagen: 0056_linkedin_verbinding stond er al.';
  ELSE
    CREATE TABLE "linkedin_connections" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"member_urn" text NOT NULL,
    	"label" text NOT NULL,
    	"access_token_enc" text NOT NULL,
    	"access_token_expires_at" timestamp with time zone NOT NULL,
    	"refresh_token_enc" text NOT NULL,
    	"refresh_token_expires_at" timestamp with time zone NOT NULL,
    	"scopes" text NOT NULL,
    	"last_error" text,
    	"last_error_at" timestamp with time zone,
    	"created_by_user_id" uuid,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
    );


    ALTER TABLE "analytics_connections" ADD COLUMN "linkedin_connection_id" uuid;

    ALTER TABLE "linkedin_connections" ADD CONSTRAINT "linkedin_connections_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;

    CREATE UNIQUE INDEX "linkedin_connections_member_idx" ON "linkedin_connections" USING btree ("member_urn");

    ALTER TABLE "analytics_connections" ADD CONSTRAINT "analytics_connections_linkedin_connection_id_linkedin_connections_id_fk" FOREIGN KEY ("linkedin_connection_id") REFERENCES "public"."linkedin_connections"("id") ON DELETE set null ON UPDATE no action;

    -- Net als google_connections: alleen de server (service role) mag erbij, nooit de anon-sleutel.
    ALTER TABLE "linkedin_connections" ENABLE ROW LEVEL SECURITY;

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('6dd8e6694c6bdbfcb0da1ed5ec7db49e5e42c3dabbdc14e2ba408b9d15964a98', 1795450356942);
    RAISE NOTICE 'Toegepast: 0056_linkedin_verbinding.';
  END IF;
END $jr_0056_linkedin_verbinding$;

-- ---------------------------------------------------------------------------
-- 0057_ahrefs_seo
-- ---------------------------------------------------------------------------

DO $jr_0057_ahrefs_seo$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = 'c9cb4018ab3f0e933c1afb2fe4b946e3d727a37f3820f83583cc65dfb1c7f9d2') THEN
    RAISE NOTICE 'Overgeslagen: 0057_ahrefs_seo stond er al.';
  ELSE
    ALTER TYPE "public"."analytics_source" ADD VALUE 'ahrefs';

    CREATE TABLE "seo_daily" (
    	"organization_id" uuid NOT NULL,
    	"day" date NOT NULL,
    	"domain_rating" real,
    	"organic_keywords" integer,
    	"organic_traffic" integer,
    	"referring_domains" integer,
    	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
    	CONSTRAINT "seo_daily_organization_id_day_pk" PRIMARY KEY("organization_id","day"),
    	CONSTRAINT "seo_daily_not_negative" CHECK (COALESCE("seo_daily"."domain_rating", 0) >= 0 AND COALESCE("seo_daily"."organic_keywords", 0) >= 0 AND COALESCE("seo_daily"."organic_traffic", 0) >= 0 AND COALESCE("seo_daily"."referring_domains", 0) >= 0)
    );


    ALTER TABLE "seo_daily" ADD CONSTRAINT "seo_daily_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;

    CREATE INDEX "seo_daily_day_idx" ON "seo_daily" USING btree ("day");

    -- Net als performance_daily: alleen de server (service role) mag erbij, nooit de anon-sleutel.
    ALTER TABLE "seo_daily" ENABLE ROW LEVEL SECURITY;

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('c9cb4018ab3f0e933c1afb2fe4b946e3d727a37f3820f83583cc65dfb1c7f9d2', 1795508813421);
    RAISE NOTICE 'Toegepast: 0057_ahrefs_seo.';
  END IF;
END $jr_0057_ahrefs_seo$;

-- ---------------------------------------------------------------------------
-- 0058_koppeling_campagnes
-- ---------------------------------------------------------------------------

DO $jr_0058_koppeling_campagnes$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = '24f58fe59010840310a7b1186f1707e3e58172c8c161786c53d3bd2b0296a13c') THEN
    RAISE NOTICE 'Overgeslagen: 0058_koppeling_campagnes stond er al.';
  ELSE
    ALTER TABLE "analytics_connections" ADD COLUMN "campaigns" jsonb;

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('24f58fe59010840310a7b1186f1707e3e58172c8c161786c53d3bd2b0296a13c', 1795509090276);
    RAISE NOTICE 'Toegepast: 0058_koppeling_campagnes.';
  END IF;
END $jr_0058_koppeling_campagnes$;

-- ---------------------------------------------------------------------------
-- 0059_google_bedrijfsprofiel
-- ---------------------------------------------------------------------------

DO $jr_0059_google_bedrijfsprofiel$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = 'a44094ee601267c1b21992aa7dbbb994893121ea89e6bcec5c8f5dbffa9f52de') THEN
    RAISE NOTICE 'Overgeslagen: 0059_google_bedrijfsprofiel stond er al.';
  ELSE
    ALTER TYPE "public"."analytics_source" ADD VALUE 'google_business';

    CREATE TABLE "business_profile_daily" (
    	"organization_id" uuid NOT NULL,
    	"day" date NOT NULL,
    	"impressions_maps" integer,
    	"impressions_search" integer,
    	"website_clicks" integer,
    	"call_clicks" integer,
    	"direction_requests" integer,
    	"messaging_clicks" integer,
    	"bookings" integer,
    	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
    	CONSTRAINT "business_profile_daily_organization_id_day_pk" PRIMARY KEY("organization_id","day"),
    	CONSTRAINT "business_profile_daily_not_negative" CHECK (COALESCE("business_profile_daily"."impressions_maps", 0) >= 0 AND COALESCE("business_profile_daily"."impressions_search", 0) >= 0 AND COALESCE("business_profile_daily"."website_clicks", 0) >= 0 AND COALESCE("business_profile_daily"."call_clicks", 0) >= 0 AND COALESCE("business_profile_daily"."direction_requests", 0) >= 0 AND COALESCE("business_profile_daily"."messaging_clicks", 0) >= 0 AND COALESCE("business_profile_daily"."bookings", 0) >= 0)
    );


    ALTER TABLE "business_profile_daily" ADD CONSTRAINT "business_profile_daily_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;

    CREATE INDEX "business_profile_daily_day_idx" ON "business_profile_daily" USING btree ("day");

    -- Net als performance_daily: alleen de server (service role) mag erbij, nooit de anon-sleutel.
    ALTER TABLE "business_profile_daily" ENABLE ROW LEVEL SECURITY;

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('a44094ee601267c1b21992aa7dbbb994893121ea89e6bcec5c8f5dbffa9f52de', 1795509463724);
    RAISE NOTICE 'Toegepast: 0059_google_bedrijfsprofiel.';
  END IF;
END $jr_0059_google_bedrijfsprofiel$;

-- ---------------------------------------------------------------------------
-- 0060_koppeling_accounts
-- ---------------------------------------------------------------------------

DO $jr_0060_koppeling_accounts$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = '065103df13636c3f93e4681cc3f63607a23d97a3db9f62183ba981702928b0b7') THEN
    RAISE NOTICE 'Overgeslagen: 0060_koppeling_accounts stond er al.';
  ELSE
    ALTER TABLE "analytics_connections" ADD COLUMN "accounts" jsonb;

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('065103df13636c3f93e4681cc3f63607a23d97a3db9f62183ba981702928b0b7', 1795517971588);
    RAISE NOTICE 'Toegepast: 0060_koppeling_accounts.';
  END IF;
END $jr_0060_koppeling_accounts$;

-- ---------------------------------------------------------------------------
-- 0061_ai_vindbaarheid
-- ---------------------------------------------------------------------------

DO $jr_0061_ai_vindbaarheid$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = '6480c50b2506b1bcfe4c5ab4d851176a02f1023ca10dc3a17d1e26e0ac48b62e') THEN
    RAISE NOTICE 'Overgeslagen: 0061_ai_vindbaarheid stond er al.';
  ELSE
    CREATE TYPE "public"."ai_meetwijze" AS ENUM('handmatig', 'automatisch');

    CREATE TYPE "public"."ai_platform" AS ENUM('chatgpt', 'gemini', 'claude', 'google');

    CREATE TABLE "ai_meetsets" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"organization_id" uuid,
    	"naam" text NOT NULL,
    	"merknamen" jsonb DEFAULT '[]'::jsonb NOT NULL,
    	"concurrenten" jsonb DEFAULT '[]'::jsonb NOT NULL,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
    	CONSTRAINT "ai_meetset_naam_not_empty" CHECK (length(trim("ai_meetsets"."naam")) > 0)
    );


    CREATE TABLE "ai_metingen" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"vraag_id" uuid NOT NULL,
    	"periode" date NOT NULL,
    	"platform" "ai_platform" NOT NULL,
    	"meetwijze" "ai_meetwijze" NOT NULL,
    	"herhaling" integer NOT NULL,
    	"antwoord" text NOT NULL,
    	"genoemd" boolean NOT NULL,
    	"plek" integer,
    	"concurrenten" jsonb DEFAULT '[]'::jsonb NOT NULL,
    	"bronnen" jsonb DEFAULT '[]'::jsonb NOT NULL,
    	"gecorrigeerd" boolean DEFAULT false NOT NULL,
    	"door_user_id" uuid,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
    	CONSTRAINT "ai_meting_herhaling_geldig" CHECK ("ai_metingen"."herhaling" BETWEEN 1 AND 3),
    	CONSTRAINT "ai_meting_plek_geldig" CHECK ("ai_metingen"."plek" IS NULL OR "ai_metingen"."plek" >= 1),
    	CONSTRAINT "ai_meting_antwoord_not_empty" CHECK (length(trim("ai_metingen"."antwoord")) > 0),
    	CONSTRAINT "ai_meting_periode_eerste" CHECK (extract(day from "ai_metingen"."periode") = 1)
    );


    CREATE TABLE "ai_vragen" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"set_id" uuid NOT NULL,
    	"tekst" text NOT NULL,
    	"volgorde" integer DEFAULT 0 NOT NULL,
    	"gearchiveerd_op" timestamp with time zone,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	CONSTRAINT "ai_vraag_tekst_not_empty" CHECK (length(trim("ai_vragen"."tekst")) > 0)
    );


    ALTER TABLE "ai_meetsets" ADD CONSTRAINT "ai_meetsets_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "ai_metingen" ADD CONSTRAINT "ai_metingen_vraag_id_ai_vragen_id_fk" FOREIGN KEY ("vraag_id") REFERENCES "public"."ai_vragen"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "ai_metingen" ADD CONSTRAINT "ai_metingen_door_user_id_users_id_fk" FOREIGN KEY ("door_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "ai_vragen" ADD CONSTRAINT "ai_vragen_set_id_ai_meetsets_id_fk" FOREIGN KEY ("set_id") REFERENCES "public"."ai_meetsets"("id") ON DELETE cascade ON UPDATE no action;

    CREATE INDEX "ai_meetsets_org_idx" ON "ai_meetsets" USING btree ("organization_id");

    CREATE UNIQUE INDEX "ai_metingen_uniek_idx" ON "ai_metingen" USING btree ("vraag_id","periode","platform","meetwijze","herhaling");

    CREATE INDEX "ai_metingen_periode_idx" ON "ai_metingen" USING btree ("periode");

    CREATE INDEX "ai_vragen_set_idx" ON "ai_vragen" USING btree ("set_id");

    ALTER TABLE "ai_meetsets" ENABLE ROW LEVEL SECURITY;

    ALTER TABLE "ai_vragen" ENABLE ROW LEVEL SECURITY;

    ALTER TABLE "ai_metingen" ENABLE ROW LEVEL SECURITY;

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('6480c50b2506b1bcfe4c5ab4d851176a02f1023ca10dc3a17d1e26e0ac48b62e', 1795597300328);
    RAISE NOTICE 'Toegepast: 0061_ai_vindbaarheid.';
  END IF;
END $jr_0061_ai_vindbaarheid$;

-- ---------------------------------------------------------------------------
-- 0062_marketing_website
-- ---------------------------------------------------------------------------

DO $jr_0062_marketing_website$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = 'b54177690a842ef3b19b2996d4b83b2b9111ed65769e6d8ba9c7862c0919653b') THEN
    RAISE NOTICE 'Overgeslagen: 0062_marketing_website stond er al.';
  ELSE
    CREATE TYPE "public"."mkt_activation" AS ENUM('always', 'optional', 'off', 'undecided');

    CREATE TYPE "public"."mkt_applicability" AS ENUM('planned', 'not_relevant', 'deferred');

    CREATE TYPE "public"."mkt_block_mode" AS ENUM('override', 'inherit', 'hidden');

    CREATE TYPE "public"."mkt_content_kind" AS ENUM('page', 'case', 'review', 'faq', 'insight');

    CREATE TYPE "public"."mkt_engine_group" AS ENUM('direction', 'core_driver', 'fuel', 'booster', 'optimiser', 'intelligence', 'infrastructure');

    CREATE TYPE "public"."mkt_lifecycle" AS ENUM('active', 'archived');

    CREATE TYPE "public"."mkt_permission" AS ENUM('unknown', 'granted', 'denied');

    CREATE TYPE "public"."mkt_publication" AS ENUM('unpublished', 'published', 'withdrawn');

    CREATE TYPE "public"."mkt_revision_kind" AS ENUM('concept', 'review', 'approved', 'published', 'archived');

    CREATE TYPE "public"."mkt_subject_type" AS ENUM('service', 'package', 'objective', 'engine', 'general_page');

    CREATE TYPE "public"."mkt_workflow" AS ENUM('draft', 'in_review', 'approved', 'archived');

    CREATE TABLE "marketing_assets" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"type" text DEFAULT 'image' NOT NULL,
    	"storage_reference" text NOT NULL,
    	"alt_text" text,
    	"rights_status" "mkt_permission" DEFAULT 'unknown' NOT NULL,
    	"description" text,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	CONSTRAINT "marketing_asset_reference_not_empty" CHECK (length(trim("marketing_assets"."storage_reference")) > 0)
    );


    CREATE TABLE "marketing_client_industries" (
    	"client_id" uuid NOT NULL,
    	"industry_id" uuid NOT NULL,
    	CONSTRAINT "marketing_client_industries_pk" PRIMARY KEY("client_id","industry_id")
    );


    CREATE TABLE "marketing_clients" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"name" text NOT NULL,
    	"public_description" text,
    	"logo_asset_id" uuid,
    	"organization_id" uuid,
    	"public_permission_status" "mkt_permission" DEFAULT 'unknown' NOT NULL,
    	"demo" boolean DEFAULT false NOT NULL,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	CONSTRAINT "marketing_client_name_not_empty" CHECK (length(trim("marketing_clients"."name")) > 0)
    );


    CREATE TABLE "marketing_content_asset_links" (
    	"content_item_id" uuid NOT NULL,
    	"asset_id" uuid NOT NULL,
    	"role" text DEFAULT 'beeld' NOT NULL,
    	"sort_order" integer DEFAULT 0 NOT NULL,
    	CONSTRAINT "marketing_content_asset_links_pk" PRIMARY KEY("content_item_id","asset_id")
    );


    CREATE TABLE "marketing_content_blocks" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"content_item_id" uuid NOT NULL,
    	"field_key" text NOT NULL,
    	"value" text,
    	"mode" "mkt_block_mode" DEFAULT 'override' NOT NULL,
    	"updated_by" uuid,
    	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
    );


    CREATE TABLE "marketing_content_client_links" (
    	"content_item_id" uuid NOT NULL,
    	"client_id" uuid NOT NULL,
    	CONSTRAINT "marketing_content_client_links_pk" PRIMARY KEY("content_item_id","client_id")
    );


    CREATE TABLE "marketing_content_comments" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"content_item_id" uuid NOT NULL,
    	"field_key" text,
    	"body" text NOT NULL,
    	"author_id" uuid,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	CONSTRAINT "marketing_comment_body_not_empty" CHECK (length(trim("marketing_content_comments"."body")) > 0)
    );


    CREATE TABLE "marketing_content_industry_links" (
    	"content_item_id" uuid NOT NULL,
    	"industry_id" uuid NOT NULL,
    	CONSTRAINT "marketing_content_industry_links_pk" PRIMARY KEY("content_item_id","industry_id")
    );


    CREATE TABLE "marketing_content_items" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"subject_id" uuid,
    	"industry_id" uuid,
    	"content_kind" "mkt_content_kind" NOT NULL,
    	"title" text NOT NULL,
    	"slug" text,
    	"owner_id" uuid,
    	"workflow_status" "mkt_workflow" DEFAULT 'draft' NOT NULL,
    	"publication_status" "mkt_publication" DEFAULT 'unpublished' NOT NULL,
    	"needs_review" boolean DEFAULT false NOT NULL,
    	"target_url" text,
    	"wordpress_external_id" text,
    	"published_at" timestamp with time zone,
    	"approved_revision_id" uuid,
    	"published_revision_id" uuid,
    	"demo" boolean DEFAULT false NOT NULL,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
    	CONSTRAINT "marketing_content_title_not_empty" CHECK (length(trim("marketing_content_items"."title")) > 0),
    	CONSTRAINT "marketing_content_page_context" CHECK ("marketing_content_items"."content_kind" <> 'page' OR "marketing_content_items"."subject_id" IS NOT NULL OR "marketing_content_items"."industry_id" IS NOT NULL),
    	CONSTRAINT "marketing_content_evidence_no_context" CHECK ("marketing_content_items"."content_kind" = 'page' OR ("marketing_content_items"."subject_id" IS NULL AND "marketing_content_items"."industry_id" IS NULL)),
    	CONSTRAINT "marketing_content_published_approved" CHECK ("marketing_content_items"."publication_status" <> 'published' OR "marketing_content_items"."published_revision_id" IS NOT NULL)
    );


    CREATE TABLE "marketing_content_revisions" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"content_item_id" uuid NOT NULL,
    	"kind" "mkt_revision_kind" NOT NULL,
    	"snapshot" jsonb NOT NULL,
    	"author_id" uuid,
    	"change_note" text,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL
    );


    CREATE TABLE "marketing_content_subject_links" (
    	"content_item_id" uuid NOT NULL,
    	"subject_id" uuid NOT NULL,
    	"relation_type" text DEFAULT 'relevant' NOT NULL,
    	CONSTRAINT "marketing_content_subject_links_pk" PRIMARY KEY("content_item_id","subject_id")
    );


    CREATE TABLE "marketing_coverage" (
    	"subject_id" uuid NOT NULL,
    	"industry_id" uuid NOT NULL,
    	"applicability" "mkt_applicability" NOT NULL,
    	"priority" integer DEFAULT 0 NOT NULL,
    	"notes" text,
    	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
    	CONSTRAINT "marketing_coverage_pk" PRIMARY KEY("subject_id","industry_id")
    );


    CREATE TABLE "marketing_engine_components" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"group" "mkt_engine_group" NOT NULL,
    	"name" text NOT NULL,
    	"description" text,
    	"sort_order" integer DEFAULT 0 NOT NULL,
    	"active" boolean DEFAULT true NOT NULL,
    	"demo" boolean DEFAULT false NOT NULL,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	CONSTRAINT "marketing_engine_component_name_not_empty" CHECK (length(trim("marketing_engine_components"."name")) > 0)
    );


    CREATE TABLE "marketing_industries" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"name" text NOT NULL,
    	"slug" text NOT NULL,
    	"description" text,
    	"priority" integer DEFAULT 0 NOT NULL,
    	"active" boolean DEFAULT true NOT NULL,
    	"demo" boolean DEFAULT false NOT NULL,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
    	CONSTRAINT "marketing_industry_name_not_empty" CHECK (length(trim("marketing_industries"."name")) > 0),
    	CONSTRAINT "marketing_industry_slug_format" CHECK ("marketing_industries"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$')
    );


    CREATE TABLE "marketing_package_components" (
    	"package_subject_id" uuid NOT NULL,
    	"component_id" uuid NOT NULL,
    	"activation" "mkt_activation" DEFAULT 'undecided' NOT NULL,
    	"notes" text,
    	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
    	CONSTRAINT "marketing_package_components_pk" PRIMARY KEY("package_subject_id","component_id")
    );


    CREATE TABLE "marketing_subjects" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"type" "mkt_subject_type" NOT NULL,
    	"name" text NOT NULL,
    	"slug" text NOT NULL,
    	"description" text,
    	"lifecycle_status" "mkt_lifecycle" DEFAULT 'active' NOT NULL,
    	"sort_order" integer DEFAULT 0 NOT NULL,
    	"demo" boolean DEFAULT false NOT NULL,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
    	CONSTRAINT "marketing_subject_name_not_empty" CHECK (length(trim("marketing_subjects"."name")) > 0),
    	CONSTRAINT "marketing_subject_slug_format" CHECK ("marketing_subjects"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$')
    );


    ALTER TABLE "marketing_client_industries" ADD CONSTRAINT "marketing_client_industries_client_id_marketing_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."marketing_clients"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "marketing_client_industries" ADD CONSTRAINT "marketing_client_industries_industry_id_marketing_industries_id_fk" FOREIGN KEY ("industry_id") REFERENCES "public"."marketing_industries"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "marketing_clients" ADD CONSTRAINT "marketing_clients_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "marketing_content_asset_links" ADD CONSTRAINT "marketing_content_asset_links_content_item_id_marketing_content_items_id_fk" FOREIGN KEY ("content_item_id") REFERENCES "public"."marketing_content_items"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "marketing_content_asset_links" ADD CONSTRAINT "marketing_content_asset_links_asset_id_marketing_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."marketing_assets"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "marketing_content_blocks" ADD CONSTRAINT "marketing_content_blocks_content_item_id_marketing_content_items_id_fk" FOREIGN KEY ("content_item_id") REFERENCES "public"."marketing_content_items"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "marketing_content_blocks" ADD CONSTRAINT "marketing_content_blocks_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "marketing_content_client_links" ADD CONSTRAINT "marketing_content_client_links_content_item_id_marketing_content_items_id_fk" FOREIGN KEY ("content_item_id") REFERENCES "public"."marketing_content_items"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "marketing_content_client_links" ADD CONSTRAINT "marketing_content_client_links_client_id_marketing_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."marketing_clients"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "marketing_content_comments" ADD CONSTRAINT "marketing_content_comments_content_item_id_marketing_content_items_id_fk" FOREIGN KEY ("content_item_id") REFERENCES "public"."marketing_content_items"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "marketing_content_comments" ADD CONSTRAINT "marketing_content_comments_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "marketing_content_industry_links" ADD CONSTRAINT "marketing_content_industry_links_content_item_id_marketing_content_items_id_fk" FOREIGN KEY ("content_item_id") REFERENCES "public"."marketing_content_items"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "marketing_content_industry_links" ADD CONSTRAINT "marketing_content_industry_links_industry_id_marketing_industries_id_fk" FOREIGN KEY ("industry_id") REFERENCES "public"."marketing_industries"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "marketing_content_items" ADD CONSTRAINT "marketing_content_items_subject_id_marketing_subjects_id_fk" FOREIGN KEY ("subject_id") REFERENCES "public"."marketing_subjects"("id") ON DELETE restrict ON UPDATE no action;

    ALTER TABLE "marketing_content_items" ADD CONSTRAINT "marketing_content_items_industry_id_marketing_industries_id_fk" FOREIGN KEY ("industry_id") REFERENCES "public"."marketing_industries"("id") ON DELETE restrict ON UPDATE no action;

    ALTER TABLE "marketing_content_items" ADD CONSTRAINT "marketing_content_items_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "marketing_content_revisions" ADD CONSTRAINT "marketing_content_revisions_content_item_id_marketing_content_items_id_fk" FOREIGN KEY ("content_item_id") REFERENCES "public"."marketing_content_items"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "marketing_content_revisions" ADD CONSTRAINT "marketing_content_revisions_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "marketing_content_subject_links" ADD CONSTRAINT "marketing_content_subject_links_content_item_id_marketing_content_items_id_fk" FOREIGN KEY ("content_item_id") REFERENCES "public"."marketing_content_items"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "marketing_content_subject_links" ADD CONSTRAINT "marketing_content_subject_links_subject_id_marketing_subjects_id_fk" FOREIGN KEY ("subject_id") REFERENCES "public"."marketing_subjects"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "marketing_coverage" ADD CONSTRAINT "marketing_coverage_subject_id_marketing_subjects_id_fk" FOREIGN KEY ("subject_id") REFERENCES "public"."marketing_subjects"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "marketing_coverage" ADD CONSTRAINT "marketing_coverage_industry_id_marketing_industries_id_fk" FOREIGN KEY ("industry_id") REFERENCES "public"."marketing_industries"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "marketing_package_components" ADD CONSTRAINT "marketing_package_components_package_subject_id_marketing_subjects_id_fk" FOREIGN KEY ("package_subject_id") REFERENCES "public"."marketing_subjects"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "marketing_package_components" ADD CONSTRAINT "marketing_package_components_component_id_marketing_engine_components_id_fk" FOREIGN KEY ("component_id") REFERENCES "public"."marketing_engine_components"("id") ON DELETE cascade ON UPDATE no action;

    CREATE UNIQUE INDEX "marketing_content_blocks_field_idx" ON "marketing_content_blocks" USING btree ("content_item_id","field_key");

    CREATE INDEX "marketing_content_comments_item_idx" ON "marketing_content_comments" USING btree ("content_item_id");

    CREATE INDEX "marketing_content_items_updated_idx" ON "marketing_content_items" USING btree ("updated_at");

    CREATE UNIQUE INDEX "marketing_content_general_page_idx" ON "marketing_content_items" USING btree ("subject_id") WHERE "marketing_content_items"."content_kind" = 'page' AND "marketing_content_items"."industry_id" IS NULL AND "marketing_content_items"."subject_id" IS NOT NULL AND "marketing_content_items"."workflow_status" <> 'archived';

    CREATE UNIQUE INDEX "marketing_content_variant_page_idx" ON "marketing_content_items" USING btree ("subject_id","industry_id") WHERE "marketing_content_items"."content_kind" = 'page' AND "marketing_content_items"."industry_id" IS NOT NULL AND "marketing_content_items"."subject_id" IS NOT NULL AND "marketing_content_items"."workflow_status" <> 'archived';

    CREATE UNIQUE INDEX "marketing_content_hub_page_idx" ON "marketing_content_items" USING btree ("industry_id") WHERE "marketing_content_items"."content_kind" = 'page' AND "marketing_content_items"."subject_id" IS NULL AND "marketing_content_items"."industry_id" IS NOT NULL AND "marketing_content_items"."workflow_status" <> 'archived';

    CREATE INDEX "marketing_content_revisions_item_idx" ON "marketing_content_revisions" USING btree ("content_item_id","created_at");

    CREATE UNIQUE INDEX "marketing_industries_slug_idx" ON "marketing_industries" USING btree ("slug");

    CREATE UNIQUE INDEX "marketing_subjects_type_slug_idx" ON "marketing_subjects" USING btree ("type","slug");

    ALTER TABLE "marketing_subjects" ENABLE ROW LEVEL SECURITY;

    ALTER TABLE "marketing_industries" ENABLE ROW LEVEL SECURITY;

    ALTER TABLE "marketing_engine_components" ENABLE ROW LEVEL SECURITY;

    ALTER TABLE "marketing_package_components" ENABLE ROW LEVEL SECURITY;

    ALTER TABLE "marketing_clients" ENABLE ROW LEVEL SECURITY;

    ALTER TABLE "marketing_client_industries" ENABLE ROW LEVEL SECURITY;

    ALTER TABLE "marketing_content_items" ENABLE ROW LEVEL SECURITY;

    ALTER TABLE "marketing_content_blocks" ENABLE ROW LEVEL SECURITY;

    ALTER TABLE "marketing_content_subject_links" ENABLE ROW LEVEL SECURITY;

    ALTER TABLE "marketing_content_industry_links" ENABLE ROW LEVEL SECURITY;

    ALTER TABLE "marketing_content_client_links" ENABLE ROW LEVEL SECURITY;

    ALTER TABLE "marketing_assets" ENABLE ROW LEVEL SECURITY;

    ALTER TABLE "marketing_content_asset_links" ENABLE ROW LEVEL SECURITY;

    ALTER TABLE "marketing_content_revisions" ENABLE ROW LEVEL SECURITY;

    ALTER TABLE "marketing_content_comments" ENABLE ROW LEVEL SECURITY;

    ALTER TABLE "marketing_coverage" ENABLE ROW LEVEL SECURITY;

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('b54177690a842ef3b19b2996d4b83b2b9111ed65769e6d8ba9c7862c0919653b', 1795613725265);
    RAISE NOTICE 'Toegepast: 0062_marketing_website.';
  END IF;
END $jr_0062_marketing_website$;

-- ---------------------------------------------------------------------------
-- 0063_moneybird_facturatie
-- ---------------------------------------------------------------------------

DO $jr_0063_moneybird_facturatie$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = '81be33dc9b70bbedfa581213238ef1565108436633adca87025c54aa462a8636') THEN
    RAISE NOTICE 'Overgeslagen: 0063_moneybird_facturatie stond er al.';
  ELSE
    ALTER TYPE "public"."entry_source" ADD VALUE 'abonnement';

    ALTER TABLE "subscriptions" ADD COLUMN "moneybird_state" text;

    ALTER TABLE "subscriptions" ADD COLUMN "moneybird_recurring_id" text;

    ALTER TABLE "subscriptions" ADD COLUMN "moneybird_contact_id" text;

    ALTER TABLE "subscriptions" ADD COLUMN "moneybird_eerste_factuur" date;

    ALTER TABLE "subscriptions" ADD COLUMN "moneybird_sync_fout" text;

    CREATE UNIQUE INDEX "subscriptions_moneybird_recurring_idx" ON "subscriptions" USING btree ("moneybird_recurring_id");

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('81be33dc9b70bbedfa581213238ef1565108436633adca87025c54aa462a8636', 1795701231523);
    RAISE NOTICE 'Toegepast: 0063_moneybird_facturatie.';
  END IF;
END $jr_0063_moneybird_facturatie$;

-- ---------------------------------------------------------------------------
-- 0064_moneybird_retainer_indeling
-- ---------------------------------------------------------------------------

DO $jr_0064_moneybird_retainer_indeling$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = '60d3ac317cb13777b4aacd9b44496703c3ac2553a2c047b3c8c5192d0c9085c8') THEN
    RAISE NOTICE 'Overgeslagen: 0064_moneybird_retainer_indeling stond er al.';
  ELSE
    ALTER TABLE "organizations" ADD COLUMN "moneybird_retainer_factuur_ids" text[] DEFAULT ARRAY[]::text[] NOT NULL;

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('60d3ac317cb13777b4aacd9b44496703c3ac2553a2c047b3c8c5192d0c9085c8', 1795706585144);
    RAISE NOTICE 'Toegepast: 0064_moneybird_retainer_indeling.';
  END IF;
END $jr_0064_moneybird_retainer_indeling$;

-- ---------------------------------------------------------------------------
-- 0065_contacten_meerdere_bedrijven
-- ---------------------------------------------------------------------------

DO $jr_0065_contacten_meerdere_bedrijven$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = '02a18fadde1e65ce28a678547ed5403f889aeec823d2e4266bff7c0071fb10ba') THEN
    RAISE NOTICE 'Overgeslagen: 0065_contacten_meerdere_bedrijven stond er al.';
  ELSE
    -- Idempotent geschreven. Branch- en previewbuilds draaiden db:migrate tegen
    -- de productiedatabase, waardoor deze tabel daar al kon staan (onder een
    -- eerder migratienummer). Dezelfde reden voor het vangnet onderaan: een
    -- migratie met een oudere tijdstempel dan de laatst uitgevoerde wordt door
    -- drizzle overgeslagen, dus de Moneybird-wijzigingen uit 0063 en 0064 worden
    -- hier nogmaals, veilig, aangebracht.
    CREATE TABLE IF NOT EXISTS "contact_organizations" (
    	"contact_id" uuid NOT NULL,
    	"organization_id" uuid NOT NULL,
    	"role" text,
    	"ended_on" timestamp with time zone,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
    	CONSTRAINT "contact_organizations_pk" PRIMARY KEY("contact_id","organization_id")
    );


    ALTER TABLE "contact_organizations" ADD COLUMN IF NOT EXISTS "ended_on" timestamp with time zone;


    DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'contact_organizations_contact_id_contacts_id_fk') THEN
        ALTER TABLE "contact_organizations" ADD CONSTRAINT "contact_organizations_contact_id_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE cascade ON UPDATE no action;
      END IF;
    END $$;


    DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'contact_organizations_organization_id_organizations_id_fk') THEN
        ALTER TABLE "contact_organizations" ADD CONSTRAINT "contact_organizations_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;
      END IF;
    END $$;


    CREATE INDEX IF NOT EXISTS "contact_organizations_org_idx" ON "contact_organizations" USING btree ("organization_id");


    ALTER TABLE "contact_organizations" ENABLE ROW LEVEL SECURITY;


    ALTER TYPE "public"."entry_source" ADD VALUE IF NOT EXISTS 'abonnement';


    ALTER TABLE "subscriptions" ADD COLUMN IF NOT EXISTS "moneybird_state" text;


    ALTER TABLE "subscriptions" ADD COLUMN IF NOT EXISTS "moneybird_recurring_id" text;


    ALTER TABLE "subscriptions" ADD COLUMN IF NOT EXISTS "moneybird_contact_id" text;


    ALTER TABLE "subscriptions" ADD COLUMN IF NOT EXISTS "moneybird_eerste_factuur" date;


    ALTER TABLE "subscriptions" ADD COLUMN IF NOT EXISTS "moneybird_sync_fout" text;


    CREATE UNIQUE INDEX IF NOT EXISTS "subscriptions_moneybird_recurring_idx" ON "subscriptions" USING btree ("moneybird_recurring_id");


    ALTER TABLE "organizations" ADD COLUMN IF NOT EXISTS "moneybird_retainer_factuur_ids" text[] DEFAULT ARRAY[]::text[] NOT NULL;

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('02a18fadde1e65ce28a678547ed5403f889aeec823d2e4266bff7c0071fb10ba', 1795706871497);
    RAISE NOTICE 'Toegepast: 0065_contacten_meerdere_bedrijven.';
  END IF;
END $jr_0065_contacten_meerdere_bedrijven$;

-- ---------------------------------------------------------------------------
-- 0066_wallet_retainer_bronnen
-- ---------------------------------------------------------------------------

DO $jr_0066_wallet_retainer_bronnen$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = 'b43c520fca25f387d0525f7deec1a9256cbc47aef69b0e70137c38c0a8040e1a') THEN
    RAISE NOTICE 'Overgeslagen: 0066_wallet_retainer_bronnen stond er al.';
  ELSE
    ALTER TABLE "organizations" ADD COLUMN "wallet_facturen_vanaf" date;

    ALTER TABLE "organizations" ADD COLUMN "wallet_clickup_list_id" text;

    CREATE UNIQUE INDEX "organizations_wallet_clickup_list_idx" ON "organizations" USING btree ("wallet_clickup_list_id");

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('b43c520fca25f387d0525f7deec1a9256cbc47aef69b0e70137c38c0a8040e1a', 1795708573458);
    RAISE NOTICE 'Toegepast: 0066_wallet_retainer_bronnen.';
  END IF;
END $jr_0066_wallet_retainer_bronnen$;

-- ---------------------------------------------------------------------------
-- 0067_website_nalezen
-- ---------------------------------------------------------------------------

DO $jr_0067_website_nalezen$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = '76e9fb1e4d9720d918f5634311d0bd67ae6c0868f72418df7f535f355f16d49c') THEN
    RAISE NOTICE 'Overgeslagen: 0067_website_nalezen stond er al.';
  ELSE
    CREATE TYPE "public"."website_review_status" AS ENUM('te_lezen', 'gelezen', 'aanpassen', 'akkoord');

    CREATE TABLE "website_page_events" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"page_id" uuid NOT NULL,
    	"status" "website_review_status" NOT NULL,
    	"notes" text,
    	"user_id" uuid,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL
    );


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


    ALTER TABLE "website_page_events" ADD CONSTRAINT "website_page_events_page_id_website_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."website_pages"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "website_page_events" ADD CONSTRAINT "website_page_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "website_pages" ADD CONSTRAINT "website_pages_approved_by_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;

    CREATE INDEX "website_page_events_page_idx" ON "website_page_events" USING btree ("page_id","created_at");

    CREATE UNIQUE INDEX "website_pages_path_idx" ON "website_pages" USING btree ("path");

    ALTER TABLE "website_pages" ENABLE ROW LEVEL SECURITY;

    ALTER TABLE "website_page_events" ENABLE ROW LEVEL SECURITY;

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('76e9fb1e4d9720d918f5634311d0bd67ae6c0868f72418df7f535f355f16d49c', 1796119628225);
    RAISE NOTICE 'Toegepast: 0067_website_nalezen.';
  END IF;
END $jr_0067_website_nalezen$;

-- ---------------------------------------------------------------------------
-- 0068_website_kwaliteit
-- ---------------------------------------------------------------------------

DO $jr_0068_website_kwaliteit$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = '8cf81522a357fdd156845fee176ecf5b0e68574a9849c9477447ea2c883cfb4f') THEN
    RAISE NOTICE 'Overgeslagen: 0068_website_kwaliteit stond er al.';
  ELSE
    CREATE TABLE "website_page_quality" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"page_id" uuid NOT NULL,
    	"score" integer NOT NULL,
    	"data" jsonb NOT NULL,
    	"measured_at" timestamp with time zone DEFAULT now() NOT NULL,
    	CONSTRAINT "website_page_quality_score_range" CHECK ("website_page_quality"."score" BETWEEN 0 AND 100)
    );


    CREATE TABLE "website_page_spelling" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"page_id" uuid NOT NULL,
    	"matches" jsonb NOT NULL,
    	"count" integer NOT NULL,
    	"checked_at" timestamp with time zone DEFAULT now() NOT NULL,
    	"checked_by" uuid,
    	CONSTRAINT "website_page_spelling_count_not_negative" CHECK ("website_page_spelling"."count" >= 0)
    );


    ALTER TABLE "website_page_quality" ADD CONSTRAINT "website_page_quality_page_id_website_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."website_pages"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "website_page_spelling" ADD CONSTRAINT "website_page_spelling_page_id_website_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."website_pages"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "website_page_spelling" ADD CONSTRAINT "website_page_spelling_checked_by_users_id_fk" FOREIGN KEY ("checked_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;

    CREATE UNIQUE INDEX "website_page_quality_page_idx" ON "website_page_quality" USING btree ("page_id","measured_at");

    CREATE INDEX "website_page_spelling_page_idx" ON "website_page_spelling" USING btree ("page_id","checked_at");

    ALTER TABLE "website_page_quality" ENABLE ROW LEVEL SECURITY;

    ALTER TABLE "website_page_spelling" ENABLE ROW LEVEL SECURITY;

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('8cf81522a357fdd156845fee176ecf5b0e68574a9849c9477447ea2c883cfb4f', 1796122535893);
    RAISE NOTICE 'Toegepast: 0068_website_kwaliteit.';
  END IF;
END $jr_0068_website_kwaliteit$;

-- ---------------------------------------------------------------------------
-- 0069_website_aanvragen
-- ---------------------------------------------------------------------------

DO $jr_0069_website_aanvragen$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = 'f1df43ec64cefca625b93e5896c2634a4c2bb081cc313664476ea933cbf1ddfe') THEN
    RAISE NOTICE 'Overgeslagen: 0069_website_aanvragen stond er al.';
  ELSE
    CREATE TYPE "public"."website_aanvraag_soort" AS ENUM('past_het', 'intelligence');

    CREATE TYPE "public"."website_aanvraag_status" AS ENUM('nieuw', 'in_behandeling', 'afgehandeld', 'geen_match');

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


    ALTER TABLE "website_page_events" ADD COLUMN "practice_text" text;

    ALTER TABLE "website_pages" ADD COLUMN "practice_text" text;

    ALTER TABLE "website_pages" ADD COLUMN "practice_by" uuid;

    ALTER TABLE "website_pages" ADD COLUMN "practice_updated_at" timestamp with time zone;

    ALTER TABLE "website_aanvragen" ADD CONSTRAINT "website_aanvragen_deal_id_deals_id_fk" FOREIGN KEY ("deal_id") REFERENCES "public"."deals"("id") ON DELETE set null ON UPDATE no action;

    CREATE INDEX "website_aanvragen_created_idx" ON "website_aanvragen" USING btree ("created_at");

    CREATE INDEX "website_aanvragen_email_idx" ON "website_aanvragen" USING btree ("email","soort","created_at");

    ALTER TABLE "website_pages" ADD CONSTRAINT "website_pages_practice_by_users_id_fk" FOREIGN KEY ("practice_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "website_aanvragen" ENABLE ROW LEVEL SECURITY;

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('f1df43ec64cefca625b93e5896c2634a4c2bb081cc313664476ea933cbf1ddfe', 1796133650834);
    RAISE NOTICE 'Toegepast: 0069_website_aanvragen.';
  END IF;
END $jr_0069_website_aanvragen$;

-- ---------------------------------------------------------------------------
-- 0070_website_melding
-- ---------------------------------------------------------------------------

DO $jr_0070_website_melding$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = '474f7632164f96df69b03ba32a49a0cc1d2cff3aacf63fcaca3728ab5421d54e') THEN
    RAISE NOTICE 'Overgeslagen: 0070_website_melding stond er al.';
  ELSE
    CREATE TYPE "public"."website_melding_kleur" AS ENUM('blauw', 'rood', 'oranje', 'paars', 'groen', 'zwart');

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


    ALTER TABLE "website_meldingen" ADD CONSTRAINT "website_meldingen_soort_id_website_melding_soorten_id_fk" FOREIGN KEY ("soort_id") REFERENCES "public"."website_melding_soorten"("id") ON DELETE restrict ON UPDATE no action;

    ALTER TABLE "website_meldingen" ADD CONSTRAINT "website_meldingen_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "website_meldingen" ADD CONSTRAINT "website_meldingen_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;

    CREATE UNIQUE INDEX "website_melding_soorten_sleutel_idx" ON "website_melding_soorten" USING btree ("sleutel");

    CREATE UNIQUE INDEX "website_meldingen_een_aan_idx" ON "website_meldingen" USING btree ("aan") WHERE "website_meldingen"."aan";

    CREATE INDEX "website_meldingen_soort_idx" ON "website_meldingen" USING btree ("soort_id");

    ALTER TABLE "website_melding_soorten" ENABLE ROW LEVEL SECURITY;

    ALTER TABLE "website_meldingen" ENABLE ROW LEVEL SECURITY;

    INSERT INTO "website_melding_soorten" ("sleutel", "naam", "label", "kleur", "max_tekens") VALUES
    	('commercieel', 'Commercieel', 'Nieuw', 'blauw', 45),
    	('alert', 'Alert', 'Let op', 'rood', 45),
    	('melding', 'Melding', NULL, 'zwart', 120)
    ON CONFLICT ("sleutel") DO NOTHING;

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('474f7632164f96df69b03ba32a49a0cc1d2cff3aacf63fcaca3728ab5421d54e', 1796162262452);
    RAISE NOTICE 'Toegepast: 0070_website_melding.';
  END IF;
END $jr_0070_website_melding$;

-- ---------------------------------------------------------------------------
-- 0071_intelligence_aanmelding
-- ---------------------------------------------------------------------------

DO $jr_0071_intelligence_aanmelding$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = '1503d0dbc5953c51f6307add8316408417bb69895e686b27fe2b9b0622067b61') THEN
    RAISE NOTICE 'Overgeslagen: 0071_intelligence_aanmelding stond er al.';
  ELSE
    CREATE TYPE "public"."intelligence_status" AS ENUM('aangevraagd', 'actief', 'gestopt');

    CREATE TABLE "portaal_uitnodigingen" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"email" text NOT NULL,
    	"organization_id" uuid NOT NULL,
    	"aanvraag_id" uuid,
    	"door_user_id" uuid,
    	"created_at" timestamp with time zone DEFAULT now() NOT NULL
    );


    ALTER TABLE "organizations" ADD COLUMN "intelligence_status" "intelligence_status";

    ALTER TABLE "organizations" ADD COLUMN "intelligence_sinds" timestamp with time zone;

    ALTER TABLE "website_aanvragen" ADD COLUMN "organization_id" uuid;

    ALTER TABLE "portaal_uitnodigingen" ADD CONSTRAINT "portaal_uitnodigingen_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "portaal_uitnodigingen" ADD CONSTRAINT "portaal_uitnodigingen_aanvraag_id_website_aanvragen_id_fk" FOREIGN KEY ("aanvraag_id") REFERENCES "public"."website_aanvragen"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "portaal_uitnodigingen" ADD CONSTRAINT "portaal_uitnodigingen_door_user_id_users_id_fk" FOREIGN KEY ("door_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;

    CREATE INDEX "portaal_uitnodigingen_email_idx" ON "portaal_uitnodigingen" USING btree ("email","created_at");

    CREATE INDEX "portaal_uitnodigingen_org_idx" ON "portaal_uitnodigingen" USING btree ("organization_id");

    ALTER TABLE "website_aanvragen" ADD CONSTRAINT "website_aanvragen_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE set null ON UPDATE no action;

    CREATE INDEX "website_aanvragen_org_idx" ON "website_aanvragen" USING btree ("organization_id");

    ALTER TABLE "organizations" ADD CONSTRAINT "organization_intelligence_compleet" CHECK (("organizations"."intelligence_status" IS NULL) = ("organizations"."intelligence_sinds" IS NULL));

    ALTER TABLE "portaal_uitnodigingen" ENABLE ROW LEVEL SECURITY;

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('1503d0dbc5953c51f6307add8316408417bb69895e686b27fe2b9b0622067b61', 1796163431682);
    RAISE NOTICE 'Toegepast: 0071_intelligence_aanmelding.';
  END IF;
END $jr_0071_intelligence_aanmelding$;

-- ---------------------------------------------------------------------------
-- 0072_samenvoegen
-- ---------------------------------------------------------------------------

DO $jr_0072_samenvoegen$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = '11393e06064e5c434ac6079d0bea1b6163994861f96381d011498b83496e5344') THEN
    RAISE NOTICE 'Overgeslagen: 0072_samenvoegen stond er al.';
  ELSE
    ALTER TABLE "contacts" ADD COLUMN "samengevoegd_in" uuid;

    ALTER TABLE "organizations" ADD COLUMN "samengevoegd_in" uuid;

    ALTER TABLE "users" ADD COLUMN "samengevoegd_in" uuid;

    ALTER TABLE "contacts" ADD CONSTRAINT "contacts_samengevoegd_in_contacts_id_fk" FOREIGN KEY ("samengevoegd_in") REFERENCES "public"."contacts"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "organizations" ADD CONSTRAINT "organizations_samengevoegd_in_organizations_id_fk" FOREIGN KEY ("samengevoegd_in") REFERENCES "public"."organizations"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "users" ADD CONSTRAINT "users_samengevoegd_in_users_id_fk" FOREIGN KEY ("samengevoegd_in") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "contacts" ADD CONSTRAINT "contact_niet_in_zichzelf" CHECK ("contacts"."samengevoegd_in" IS NULL OR "contacts"."samengevoegd_in" <> "contacts"."id");

    ALTER TABLE "organizations" ADD CONSTRAINT "organization_niet_in_zichzelf" CHECK ("organizations"."samengevoegd_in" IS NULL OR "organizations"."samengevoegd_in" <> "organizations"."id");

    ALTER TABLE "users" ADD CONSTRAINT "user_niet_in_zichzelf" CHECK ("users"."samengevoegd_in" IS NULL OR "users"."samengevoegd_in" <> "users"."id");

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('11393e06064e5c434ac6079d0bea1b6163994861f96381d011498b83496e5344', 1796165647380);
    RAISE NOTICE 'Toegepast: 0072_samenvoegen.';
  END IF;
END $jr_0072_samenvoegen$;

-- ---------------------------------------------------------------------------
-- 0073_aanvraag_podcast
-- ---------------------------------------------------------------------------

DO $jr_0073_aanvraag_podcast$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = '96c19ab5890b40835d9ca3b23a74419d0f7c88b91c6a34bc08abe20b56a9cf56') THEN
    RAISE NOTICE 'Overgeslagen: 0073_aanvraag_podcast stond er al.';
  ELSE
    ALTER TYPE "public"."website_aanvraag_soort" ADD VALUE 'podcast';

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('96c19ab5890b40835d9ca3b23a74419d0f7c88b91c6a34bc08abe20b56a9cf56', 1796166568791);
    RAISE NOTICE 'Toegepast: 0073_aanvraag_podcast.';
  END IF;
END $jr_0073_aanvraag_podcast$;

-- ---------------------------------------------------------------------------
-- 0074_vacatures_overnemen
-- ---------------------------------------------------------------------------

DO $jr_0074_vacatures_overnemen$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = '0ff03daf2106cda02a5c5d0ac8661c42f03ccd840d60f57a24da1ae0e1d03e49') THEN
    RAISE NOTICE 'Overgeslagen: 0074_vacatures_overnemen stond er al.';
  ELSE
    -- Vacatures overnemen van de oude site (jamesrobinson.nl/vacatures) en de
    -- testsite (jamesrobinson.binnenkort.online/vacatures), zodat ze via de
    -- openbare API op de nieuwe website komen.
    --
    -- Alleen toevoegen, nooit overschrijven: een vacature wordt overgeslagen als
    -- er al een vacature met dezelfde titel bestaat (zonder hoofdletters, getrimd).
    -- Geen UPDATE en geen DELETE. Draai je dit opnieuw, dan gebeurt er niets.
    --
    -- Het salaris staat als tekst in de omschrijving: de vacature kent alleen
    -- schaal en tredes uit het salarishuis, en die zijn hier niet bekend.
    -- Uren in honderdsten van een uur, zoals overal in het portaal: 4000 is 40 uur.
    -- De omschrijving is opgebouwd uit een rij regels, zodat er geen
    -- regeleinden in een tekst staan die het bundelscript zou laten inspringen.

    -- E-mailmarketeer (https://jamesrobinson.nl/vacatures/e-mailmarketeer/)
    INSERT INTO "vacancies" ("title", "kind", "status", "positions", "hours_week_quarters", "description", "opened_on")
    SELECT $v$E-mailmarketeer$v$, 'dienstverband'::"vacancy_kind", 'open'::"vacancy_status", 1, 4000, array_to_string(ARRAY[
      $v$Senioriteit: Junior$v$,
      $v$Dienstverband: Fulltime$v$,
      $v$Looptijd: 7 maanden*$v$,
      $v$Salaris: € 2.700 tot € 3.150 bruto per maand$v$,
      $v$* Wij hebben altijd de intentie om zo snel mogelijk naar een vast dienstverband over te gaan.$v$,
      $v$$v$,
      $v$Over de rol$v$,
      $v$$v$,
      $v$E-mail is voor de meeste bedrijven het marketingkanaal met de hoogste rendement op investering, en tegelijk het kanaal dat structureel onderbenut wordt. Dat geldt ook voor onze opdrachtgevers. Voor het veranderen daarvan zoeken we een E-mailmarketeer.$v$,
      $v$$v$,
      $v$Eerlijk gezegd: e-mail is bij ons een groeigebied. We hebben de tools, we hebben de opdrachtgevers, we hebben het potentieel. Wat we missen is iemand die er een vak van heeft gemaakt en de discipline brengt om er structureel resultaten mee te boeken. Dat ben jij.$v$,
      $v$$v$,
      $v$Als E-mailmarketeer ben je specialist in onze Studio. Je werkt op basis van briefings van onze content marketeer voor de inhoud en de campagnekalender. De technische uitvoering, de flows, de segmentatie, de timing, de deliverability en de resultaten zijn jouw werk.$v$,
      $v$$v$,
      $v$Je bent niet aan één opdrachtgever toegewezen. Tijdens je werkweek werk je voor meerdere merken in verschillende branches, elk met een eigen doelgroep en e-mailbehoefte.$v$,
      $v$$v$,
      $v$Deze rol is (in overleg) mogelijk voor 24, 32 of 40 uur per week.$v$,
      $v$$v$,
      $v$Wat je gaat doen$v$,
      $v$$v$,
      $v$E-mailcampagnes opzetten en uitvoeren.$v$,
      $v$Nieuwsbrieven, productlanceringen, seizoenscampagnes, doelgroepgerichte mailings. Op basis van de briefing van de content marketeer maak je het in de juiste tool, in de juiste tone, met de juiste call-to-action.$v$,
      $v$$v$,
      $v$Automations en flows bouwen.$v$,
      $v$Welcome flows, leadnurturing, abandoned cart, post-purchase, re-engagement. Per opdrachtgever bepaal je welke flows verschil maken en bouw je die uit.$v$,
      $v$$v$,
      $v$Lijsten en segmentatie beheren.$v$,
      $v$Schone data, slimme segmentatie, gerichte aanspreekpunten. De effectiviteit van e-mail staat of valt met wat je weet over wie je aanspreekt.$v$,
      $v$$v$,
      $v$Deliverability bewaken.$v$,
      $v$Bezorging, openrate, blacklists, DKIM, SPF, DMARC. Een prachtige campagne die in de spam belandt is geen campagne. Jij voorkomt dat.$v$,
      $v$$v$,
      $v$A/B testen en bijsturen.$v$,
      $v$Onderwerpregels, verzendmomenten, layouts, CTA's. Hypotheses testen, leren, doorvoeren. Maandelijkse rapportage richting de marketing manager met het verhaal achter de cijfers.$v$,
      $v$$v$,
      $v$Commercieel meedenken in de eerste 90 dagen.$v$,
      $v$Samen met onze marketing managers ga je aan tafel bij bestaande opdrachtgevers om e-mailkansen te identificeren en om te zetten in werk. Jij brengt vakkennis, de marketing manager brengt de relatie. Samen halen jullie kansen op tafel die nu blijven liggen.$v$,
      $v$$v$,
      $v$AI als versterker, versneller en verbeteraar.$v$,
      $v$Sneller varianten testen, scherper schrijven, betere segmentatie. Geen kruk, wel een verlengstuk van je hoofd.$v$,
      $v$$v$,
      $v$Wat we niet van je vragen$v$,
      $v$$v$,
      $v$Brede contentstrategie of contentkalenders maken.$v$,
      $v$Dat doet de content marketeer.$v$,
      $v$$v$,
      $v$Posts en captions schrijven voor social media.$v$,
      $v$Dat doet de content marketeer.$v$,
      $v$$v$,
      $v$SEO of betaalde campagnes opzetten.$v$,
      $v$Dat doen de specialisten.$v$,
      $v$$v$,
      $v$Koude acquisitie of nieuwe opdrachtgevers binnenhalen.$v$,
      $v$Wij vragen je om te helpen verkopen aan bestaande opdrachtgevers, niet om verkoper te worden.$v$,
      $v$$v$,
      $v$Opdrachtgevergesprekken voeren over scope, planning of budget.$v$,
      $v$Dat doet de marketing manager.$v$,
      $v$$v$,
      $v$Wat we van je verwachten$v$,
      $v$$v$,
      $v$Vakmanschap.$v$,
      $v$E-mailmarketing is een eigen discipline met eigen wetten. Jij beheerst die wetten en blijft ze bijhouden.$v$,
      $v$$v$,
      $v$Autonomie binnen het kader.$v$,
      $v$Je werkt met heldere briefings. Binnen dat kader pak je door, vraag je gericht door als iets onduidelijk is, en lever je op.$v$,
      $v$$v$,
      $v$Commerciële antenne.$v$,
      $v$Je vindt het leuk om aan tafel te zitten bij opdrachtgevers, kansen te zien en die hardop te benoemen. Niet als verkoper, wel als vakman die het verschil snapt tussen wat er is en wat er kan zijn.$v$,
      $v$$v$,
      $v$Kwaliteit.$v$,
      $v$We werken niet voor opdrachtgevers die middelmaat accepteren, en wij accepteren het van onszelf ook niet. Eerste keer goed, niet derde keer goed.$v$,
      $v$$v$,
      $v$Eigenaarschap.$v$,
      $v$Als iets fout gaat, los je het op. Niet omdat het moet, maar omdat het werk van jou is.$v$,
      $v$$v$,
      $v$Schakelvermogen.$v$,
      $v$Op een werkdag werk je voor meerdere merken in verschillende branches zonder dat strategieën door elkaar lopen.$v$,
      $v$$v$,
      $v$Wie we zoeken$v$,
      $v$$v$,
      $v$Minimaal 1 jaar ervaring in e-mailmarketing (bureau, in-house of als freelancer)$v$,
      $v$HBO werk- en denkniveau$v$,
      $v$Aantoonbare cases waarin je openrates, conversies of e-mailomzet hebt verbeterd$v$,
      $v$Vloeiend met e-mailtools: MailerLite, ActiveCampaign, Klaviyo, HubSpot of vergelijkbaar (MailerLite-expertise is een plus, wij zijn certified MailerLite-partner)$v$,
      $v$Begrip van deliverability, lijstmanagement, segmentatie en automation logica$v$,
      $v$Schrijfvaardig: jouw e-mails worden geopend én gelezen$v$,
      $v$Werkt vloeiend met AI-tools voor e-mailmarketing$v$,
      $v$Nederlands op moedertaalniveau, sterk Engels is een plus$v$,
      $v$Voelt je op je gemak aan tafel bij opdrachtgevers en kunt vakkennis vertalen naar mensentaal$v$,
      $v$Gedijt in een dynamische omgeving en weet daar zelf rust en focus in te brengen$v$,
      $v$$v$,
      $v$Wat we bieden$v$,
      $v$$v$,
      $v$Salaris tussen €2.700 en €3.150 bruto per maand (40u),$v$,
      $v$afhankelijk van kennis, ervaring en zelfstandigheid$v$,
      $v$$v$,
      $v$Pensioen met 10% werkgeversbijdrage$v$,
      $v$bovenop het brutoloon$v$,
      $v$$v$,
      $v$25 vakantiedagen per jaar (op basis van 40u),$v$,
      $v$plus erkende feestdagen$v$,
      $v$$v$,
      $v$Opleidingsbudget$v$,
      $v$voor cursussen, conferenties en boeken naar keuze$v$,
      $v$$v$,
      $v$Een werkomgeving waar specialisme de standaard is,$v$,
      $v$niet de uitzondering$v$,
      $v$$v$,
      $v$Korte lijnen.$v$,
      $v$Geen onnodige meetings, geen processen om de processen$v$,
      $v$$v$,
      $v$Een vakgebied dat je mag opbouwen.$v$,
      $v$Geen overgenomen routine, wel een gebied waar jij richting geeft$v$,
      $v$$v$,
      $v$Doorgroeimogelijkheden$v$,
      $v$$v$,
      $v$Voor deze rol zien we twee groeipaden, afhankelijk van waar jouw ambities liggen.$v$,
      $v$$v$,
      $v$Specialisme verdiepen.$v$,
      $v$Doorgroeien tot Senior E-mail & Marketing Automation Specialist, met regie over de hele e-mail- en automation-tak van James Robinson.$v$,
      $v$$v$,
      $v$Doorstromen naar marketing manager.$v$,
      $v$De stap naar regie over opdrachtgevers en bredere strategie. Met de commerciële antenne die deze rol al van je vraagt, is dit een natuurlijke vervolgstap.$v$
    ], E'\n'), now()
    WHERE NOT EXISTS (
      SELECT 1 FROM "vacancies" WHERE lower(trim("title")) = lower(trim($v$E-mailmarketeer$v$))
    );


    -- Marketing Manager (https://jamesrobinson.nl/vacatures/marketing-manager/)
    INSERT INTO "vacancies" ("title", "kind", "status", "positions", "hours_week_quarters", "description", "opened_on")
    SELECT $v$Marketing Manager$v$, 'dienstverband'::"vacancy_kind", 'open'::"vacancy_status", 1, NULL, array_to_string(ARRAY[
      $v$Senioriteit: Senior, medior$v$,
      $v$Dienstverband: Fulltime$v$,
      $v$Salaris: € 3.000 tot € 4.500 bruto per maand$v$,
      $v$$v$,
      $v$Over de rol$v$,
      $v$$v$,
      $v$Onze opdrachtgevers zoeken geen leverancier die marketingtaken uitvoert. Ze zoeken iemand die begrijpt waar ze naartoe willen, de juiste keuzes maakt en zorgt dat marketing daadwerkelijk iets oplevert.$v$,
      $v$$v$,
      $v$Daarom zoeken we een Marketing Manager.$v$,
      $v$$v$,
      $v$Als Marketing Manager ben je het vaste aanspreekpunt voor je eigen groep opdrachtgevers. Je zit aan tafel bij DGA’s, MT’s en marketingverantwoordelijken, denkt mee over hun ambities en vertaalt die naar een marketingaanpak die werkt.$v$,
      $v$$v$,
      $v$En belangrijk: je bent niet alleen strateeg.$v$,
      $v$$v$,
      $v$Je kent het marketingvak en vindt het leuk om er middenin te zitten. Je schrijft mee aan content, denkt na over SEO, werkt aan positionering, bedenkt e-mailcampagnes en duikt in cijfers als dat nodig is. Waar specialistische kennis nodig is, haal je de juiste collega erbij.$v$,
      $v$$v$,
      $v$Jij houdt het overzicht, bewaakt het budget en stuurt op resultaat.$v$,
      $v$$v$,
      $v$Van het eerste strategische gesprek tot de maandelijkse rapportage: jouw opdrachtgever is jouw verantwoordelijkheid.$v$,
      $v$$v$,
      $v$Wat je gaat doen$v$,
      $v$$v$,
      $v$Strategie bepalen.$v$,
      $v$Je voert strategische gesprekken met opdrachtgevers, vraagt door en brengt de echte vraag achter een marketingvraagstuk boven tafel. Vanuit daar bouw je een aanpak die aansluit bij hun doelen.$v$,
      $v$$v$,
      $v$Opdrachtgevers begeleiden.$v$,
      $v$Je bent hun vaste aanspreekpunt. Je legt uit, adviseert, stuurt bij en zorgt dat ze weten waar we staan en wat de volgende stap is.$v$,
      $v$$v$,
      $v$Zelf de inhoud induiken.$v$,
      $v$Je pakt op wat je zelf kunt. Content schrijven, SEO-strategieën uitwerken, e-mailcampagnes bedenken, positionering aanscherpen of een marketingplan concreet maken.$v$,
      $v$$v$,
      $v$Specialisten aansturen.$v$,
      $v$Voor design, development, performance, SEO, e-mail, social, fotografie en video kun je rekenen op specialisten binnen en buiten ons team. Jij bepaalt wie wanneer nodig is en zorgt voor een scherpe briefing.$v$,
      $v$$v$,
      $v$Sturen op resultaat.$v$,
      $v$Je werkt met duidelijke doelstellingen en KPI's. Iedere maand kijk je niet alleen naar de cijfers, maar vooral naar het verhaal erachter: wat zien we, wat betekent dat en wat gaan we anders doen?$v$,
      $v$$v$,
      $v$Budgetten beheren.$v$,
      $v$Je bent verantwoordelijk voor het marketingbudget van je opdrachtgevers en maakt bewuste keuzes over waar we tijd en geld inzetten.$v$,
      $v$$v$,
      $v$Kwaliteit bewaken.$v$,
      $v$Wat er namens jouw opdrachtgever naar buiten gaat, moet goed zijn. Eerste keer goed, niet derde keer goed.$v$,
      $v$$v$,
      $v$Commercieel meedenken.$v$,
      $v$Je bent geen verkoper, maar ziet wel kansen. Als extra marketinginzet waarde toevoegt voor je opdrachtgever, durf je dat gesprek aan te gaan.$v$,
      $v$$v$,
      $v$AI inzetten.$v$,
      $v$Voor onderzoek, analyse, strategie, content en uitvoering. Je gebruikt AI om sneller en beter te werken, niet om het denkwerk uit te besteden.$v$,
      $v$$v$,
      $v$Wat we niet van je vragen$v$,
      $v$$v$,
      $v$Je hoeft niet alles zelf te doen.$v$,
      $v$$v$,
      $v$Onze designer doet het design. Onze webdeveloper bouwt websites. Onze performance marketeer optimaliseert campagnes. Onze externe fotografen en videografen zorgen voor beeld.$v$,
      $v$$v$,
      $v$Jouw rol is juist om te bepalen wat er nodig is, wie je daarvoor inschakelt en hoe alles samenkomt.$v$,
      $v$$v$,
      $v$Ook hoef je geen koude acquisitie te doen. Je krijgt een eigen groep opdrachtgevers en bouwt die relaties verder uit.$v$,
      $v$$v$,
      $v$En we verwachten niet dat je agenda iedere minuut volgepland staat. We kiezen bewust voor een behapbare portefeuille, zodat je tijd hebt om goed werk te leveren.$v$,
      $v$$v$,
      $v$Wat we van je verwachten$v$,
      $v$$v$,
      $v$Resultaat boven inspanning.$v$,
      $v$Marketing is geen kostenpost, maar een groeiversneller. Uiteindelijk gaat het om wat het oplevert.$v$,
      $v$$v$,
      $v$Samen beter worden.$v$,
      $v$De beste resultaten ontstaan wanneer verschillende disciplines samenwerken. Jij hoeft niet alles zelf te kunnen, maar je moet wel weten wanneer je iemand anders nodig hebt.$v$,
      $v$$v$,
      $v$Lange relaties boven losse projecten.$v$,
      $v$We willen een marketingpartner zijn, geen leverancier. We bouwen merken en relaties voor de lange termijn.$v$,
      $v$$v$,
      $v$Eigenaarschap boven afhankelijkheid.$v$,
      $v$Initiatief nemen, problemen oplossen en verantwoordelijkheid dragen. Niet omdat het moet, maar omdat het werk daar beter van wordt.$v$,
      $v$$v$,
      $v$Open boven gesloten.$v$,
      $v$Korte lijnen, directe communicatie en ruimte voor feedback. Ook als die feedback kritisch is.$v$,
      $v$$v$,
      $v$Mens boven medewerker.$v$,
      $v$We zien je niet als productiemiddel, maar als persoon met een eigen leven, ambities en grenzen.$v$,
      $v$$v$,
      $v$Wie we zoeken$v$,
      $v$$v$,
      $v$Minimaal 5 jaar relevante ervaring in marketing, communicatie of bureauwerk$v$,
      $v$Ervaring met eigen opdrachtgevers en verantwoordelijkheid voor hun marketing$v$,
      $v$HBO- of WO werk- en denkniveau$v$,
      $v$Aantoonbare ervaring met zowel strategie als uitvoering$v$,
      $v$Brede kennis van moderne marketingdisciplines$v$,
      $v$Sterke communicatieve en presentatievaardigheden in het Nederlands$v$,
      $v$Ervaring met AI-tools voor strategie, analyse en uitvoering$v$,
      $v$Je voelt je comfortabel aan tafel bij zowel ondernemers als marketingprofessionals$v$,
      $v$Je gedijt in een dynamische omgeving en weet daarin zelf rust en focus te brengen$v$,
      $v$$v$,
      $v$Wat we bieden$v$,
      $v$$v$,
      $v$€3.500 – €5.500 bruto per maand, afhankelijk van ervaring en zelfstandigheid$v$,
      $v$10% werkgeversbijdrage aan je pensioen$v$,
      $v$25 vakantiedagen per jaar bij een fulltime dienstverband$v$,
      $v$Een opleidingsbudget voor cursussen, conferenties en boeken$v$,
      $v$Een eigen groep opdrachtgevers in een behapbare omvang$v$,
      $v$Veel autonomie over de inzet van marketingbudgetten$v$,
      $v$Een team van specialisten op het gebied van design, SEO, e-mail, social, performance en development$v$,
      $v$Een vaste externe schil van fotografen en videografen$v$,
      $v$Korte lijnen en weinig onnodige meetings$v$,
      $v$Een directe rol in de verdere groei van James Robinson$v$,
      $v$Een plek waar je ruimte krijgt om jezelf verder te ontwikkelen$v$,
      $v$$v$,
      $v$Doorgroeimogelijkheden$v$,
      $v$$v$,
      $v$Voor deze rol zien we meerdere groeipaden.$v$,
      $v$$v$,
      $v$Specialisme verdiepen.$v$,
      $v$Doorgroeien tot Senior Marketing Manager of Account Director, met grotere opdrachtgevers, complexere vraagstukken en meer strategische verantwoordelijkheid binnen James Robinson.$v$,
      $v$$v$,
      $v$Anderen aansturen.$v$,
      $v$Op termijn kun je andere Marketing Managers begeleiden en mentoren en bijdragen aan de kwaliteitsstandaard van het hele bureau.$v$,
      $v$$v$,
      $v$De richting bepaal je zelf.$v$,
      $v$Bij James Robinson draait doorgroei niet om hoe lang je ergens werkt. Je verdient hem door wat je laat zien.$v$
    ], E'\n'), now()
    WHERE NOT EXISTS (
      SELECT 1 FROM "vacancies" WHERE lower(trim("title")) = lower(trim($v$Marketing Manager$v$))
    );


    -- Content Strateeg (https://jamesrobinson.nl/vacatures/content-strateeg/)
    INSERT INTO "vacancies" ("title", "kind", "status", "positions", "hours_week_quarters", "description", "opened_on")
    SELECT $v$Content Strateeg$v$, 'dienstverband'::"vacancy_kind", 'open'::"vacancy_status", 1, 4000, array_to_string(ARRAY[
      $v$Senioriteit: Medior$v$,
      $v$Dienstverband: Fulltime$v$,
      $v$Looptijd: 7 maanden*$v$,
      $v$Salaris: € 3.000 tot € 3.600 bruto per maand$v$,
      $v$* Wij hebben altijd de intentie om zo snel mogelijk naar een vast dienstverband over te gaan.$v$,
      $v$$v$,
      $v$Over de rol$v$,
      $v$$v$,
      $v$Onze opdrachtgevers verdienen content die niet alleen aanwezig is, maar werkt. De juiste boodschap, op het juiste moment, voor de juiste persoon. Voor het bouwen daarvan zoeken we een Content Strateeg.$v$,
      $v$$v$,
      $v$Als Content Strateeg ben je het scharnier tussen onze marketing managers en onze Studio. Je bent niet het aanspreekpunt voor opdrachtgevers. Onze marketing managers zijn dat. Zij vertalen de soms abstracte vragen of doelen van een opdrachtgever naar concrete en expliciete uitgangspunten. Aan jou de taak om die tot in perfectie uit te voeren en alle uitvoering daaromheen te coördineren.$v$,
      $v$$v$,
      $v$Je bent niet aan één opdrachtgever toegewezen, je bent als specialist beschikbaar voor het hele portfolio. Tijdens je werkweek schakel je tussen meerdere merken, elk met een eigen tone of voice.$v$,
      $v$$v$,
      $v$Wat je gaat doen$v$,
      $v$$v$,
      $v$Contentstrategie en -kalenders.$v$,
      $v$Voor elke opdrachtgever bouw je een rolling contentkalender, minimaal een maand vooruit. Onderwerpen, kanalen, timing, CTA's. Doordachte inzet richting de doelen van de opdrachtgever.$v$,
      $v$$v$,
      $v$Copywriting.$v$,
      $v$Posts, captions, blogs, e-mailcopy, landingspagina's. Korte teksten met scherpe hooks, lange teksten met substantie. Altijd in de stem van de opdrachtgever, nooit in die van James Robinson.$v$,
      $v$$v$,
      $v$Briefings naar de Studio.$v$,
      $v$Onze social media marketeer maakt op jouw briefing de visuals en posts. Onze SEO-marketeer schrijft op jouw topiclijst. Onze e-mailmarketeer bouwt op jouw flowdocs. Hoe scherper jij brieft, hoe beter het werk dat eruit komt.$v$,
      $v$$v$,
      $v$Tone of voice bewaken.$v$,
      $v$Elke opdrachtgever heeft een eigen merk, doelgroep en taal. Jij kent het verschil en zorgt dat het in elk woord doorklinkt.$v$,
      $v$$v$,
      $v$AI als versterker, versneller en verbeteraar.$v$,
      $v$Sneller schrijven, scherper plannen, betere varianten maken. Geen kruk, wel een verlengstuk van je hoofd.$v$,
      $v$$v$,
      $v$Wat we niet van je vragen$v$,
      $v$$v$,
      $v$Opdrachtgevergesprekken voeren over scope, planning of budget.$v$,
      $v$Dat doet de marketing manager.$v$,
      $v$$v$,
      $v$Visuals maken, design opmaken of video monteren.$v$,
      $v$Dat doet de Studio.$v$,
      $v$$v$,
      $v$SEO-analyses, ads optimaliseren of e-mailflows bouwen.$v$,
      $v$Dat doen de specialisten.$v$,
      $v$$v$,
      $v$Wat we van je verwachten$v$,
      $v$$v$,
      $v$Autonomie.$v$,
      $v$Je wacht niet op input. Je vraagt erom waar nodig en pakt door zodra je hem hebt. Wij organiseren ons zo dat je niet hoeft te zoeken naar wat er moet gebeuren.$v$,
      $v$$v$,
      $v$Kwaliteit.$v$,
      $v$We werken niet voor opdrachtgevers die middelmaat accepteren, en wij accepteren het van onszelf ook niet. Eerste keer goed, niet derde keer goed.$v$,
      $v$$v$,
      $v$Eigenaarschap.$v$,
      $v$Als iets fout gaat, los je het op. Niet omdat het moet, maar omdat het werk van jou is.$v$,
      $v$$v$,
      $v$Schakelvermogen.$v$,
      $v$Op een werkdag schakel je tussen meerdere merken zonder dat ze op elkaar gaan lijken.$v$,
      $v$$v$,
      $v$Wie we zoeken$v$,
      $v$$v$,
      $v$Minimaal 3 jaar ervaring in content marketing of copywriting (bureau, in-house of als freelancer)$v$,
      $v$HBO werk- en denkniveau$v$,
      $v$Aantoonbaar portfolio met werk waar je trots op bent$v$,
      $v$Nederlands op moedertaalniveau, sterk Engels is een plus$v$,
      $v$Werkt vloeiend met AI-tools (ChatGPT, Claude of vergelijkbaar)$v$,
      $v$Plant vooruit, deadlines zijn geen verrassing$v$,
      $v$Gedijt in een dynamische omgeving en weet daar zelf rust en focus in te brengen$v$,
      $v$$v$,
      $v$Wat we bieden$v$,
      $v$$v$,
      $v$Salaris tussen €3.000 en €3.600 bruto per maand ( obv. 40u),$v$,
      $v$afhankelijk van kennis, ervaring en zelfstandigheid$v$,
      $v$$v$,
      $v$Pensioen met 10% werkgeversbijdrage$v$,
      $v$bovenop het brutoloon$v$,
      $v$$v$,
      $v$25 vakantiedagen per jaar$v$,
      $v$(op basis van 40u), plus erkende feestdagen$v$,
      $v$$v$,
      $v$Opleidingsbudget$v$,
      $v$voor cursussen, conferenties en boeken naar keuze$v$,
      $v$$v$,
      $v$Een werkomgeving waar specialisme de standaard is,$v$,
      $v$niet de uitzondering$v$,
      $v$$v$,
      $v$Korte lijnen.$v$,
      $v$Geen onnodige meetings, geen processen om de processen$v$,
      $v$$v$,
      $v$Opdrachtgevers met ambitie.$v$,
      $v$Mensen die niet kiezen voor het gemiddelde, maar voor wat hen verder brengt. Dat zit in elke briefing die je krijgt.$v$,
      $v$$v$,
      $v$Doorgroeimogelijkheden$v$,
      $v$$v$,
      $v$Voor deze rol zien we twee groeipaden, afhankelijk van waar jouw ambities liggen.$v$,
      $v$$v$,
      $v$Specialisme verdiepen.$v$,
      $v$Doorgroeien tot Senior Content Lead, met meer strategische invloed op alle content binnen James Robinson.$v$,
      $v$$v$,
      $v$Doorstromen naar marketing manager.$v$,
      $v$De stap naar regie over opdrachtgevers, strategie en team. Inhoudelijk heb je de basis, hier voeg je klantcontact en commercieel inzicht aan toe.$v$
    ], E'\n'), now()
    WHERE NOT EXISTS (
      SELECT 1 FROM "vacancies" WHERE lower(trim("title")) = lower(trim($v$Content Strateeg$v$))
    );


    -- SEO Marketeer (https://jamesrobinson.nl/vacatures/seo-marketeer/)
    INSERT INTO "vacancies" ("title", "kind", "status", "positions", "hours_week_quarters", "description", "opened_on")
    SELECT $v$SEO Marketeer$v$, 'dienstverband'::"vacancy_kind", 'open'::"vacancy_status", 1, 4000, array_to_string(ARRAY[
      $v$Senioriteit: Junior$v$,
      $v$Dienstverband: Fulltime$v$,
      $v$Looptijd: 7 maanden*$v$,
      $v$Salaris: € 2.700 tot € 3.150 bruto per maand$v$,
      $v$* Wij hebben altijd de intentie om zo snel mogelijk naar een vast dienstverband over te gaan.$v$,
      $v$$v$,
      $v$Over de rol$v$,
      $v$$v$,
      $v$Op het moment dat een potentiële klant zoekt, wil de opdrachtgever bovenaan staan. Niet door geluk. Door werk dat klopt. Voor het structureel laten kloppen van dat werk zoeken we een SEO Marketeer.$v$,
      $v$$v$,
      $v$Als SEO Marketeer ben je specialist in onze Studio. Je werkt op basis van briefings van onze content marketeer: welke onderwerpen, welke doelgroep, welke positionering. Aan jou de taak om dat te vertalen naar concrete SEO-acties: keywords kiezen die ertoe doen, content schrijven die zowel zoekmachine als mens overtuigt, paginas optimaliseren tot in de meta, linkbuilding waar het effect heeft, en rankings monitoren tot je weet wat werkt en wat niet.$v$,
      $v$$v$,
      $v$Je bent niet aan één opdrachtgever toegewezen. Tijdens je werkweek werk je voor meerdere merken in verschillende branches, elk met een eigen doelgroep en een eigen zoeklandschap.$v$,
      $v$$v$,
      $v$Deze rol is (in overleg) mogelijk voor 24, 32 of 40 uur per week.$v$,
      $v$$v$,
      $v$Wat je gaat doen$v$,
      $v$$v$,
      $v$Keyword research per opdrachtgever.$v$,
      $v$Welke zoekopdrachten doen mensen die jouw opdrachtgever zoeken? Welke kansen liggen er, welke zijn een gevecht niet waard? Jij bouwt het keyword landschap waar de strategie op rust.$v$,
      $v$$v$,
      $v$SEO-content schrijven.$v$,
      $v$Blogs, landingspagina's, longreads. Content die mensen willen lezen en zoekmachines willen indexeren. In de stem van de opdrachtgever, op basis van de topics die je samen met de content marketeer hebt bepaald.$v$,
      $v$$v$,
      $v$On-page en technische optimalisatie.$v$,
      $v$Meta titles en descriptions, koppenstructuur, structured data, interne links, page speed, crawlbaarheid, mobile usability. Alles wat een pagina laat presteren of struikelen.$v$,
      $v$$v$,
      $v$Linkbuilding.$v$,
      $v$Strategisch en uitvoerend. Welke links versterken het profiel, welke schaden het, hoe bouw je een natuurlijk linkprofiel binnen de mogelijkheden van de opdrachtgever.$v$,
      $v$$v$,
      $v$Rankings monitoren en bijsturen.$v$,
      $v$Wat werkt, wat niet, en waarom. Maandelijkse rapportage richting de marketing manager, met een verhaal achter de cijfers.$v$,
      $v$$v$,
      $v$Local SEO.$v$,
      $v$Voor veel van onze opdrachtgevers is lokale vindbaarheid bepalend. Google Business Profile, lokale citaties, reviews, lokale content.$v$,
      $v$$v$,
      $v$AI als versterker, versneller en verbeteraar.$v$,
      $v$Sneller keyword research, scherper content schrijven, betere analyses. Geen kruk, wel een verlengstuk van je hoofd.$v$,
      $v$$v$,
      $v$Wat we niet van je vragen$v$,
      $v$$v$,
      $v$Brede contentstrategie of contentkalenders maken.$v$,
      $v$Dat doet de content marketeer.$v$,
      $v$$v$,
      $v$Posts en captions schrijven voor social media.$v$,
      $v$Dat doet de social media marketeer.$v$,
      $v$$v$,
      $v$Performance ads opzetten of optimaliseren.$v$,
      $v$Dat doet de performance ads marketeer.$v$,
      $v$$v$,
      $v$Web development of grootschalige website-aanpassingen.$v$,
      $v$Dat doet de web developer.$v$,
      $v$$v$,
      $v$Opdrachtgevergesprekken voeren over scope, planning of budget.$v$,
      $v$Dat doet de marketing manager.$v$,
      $v$$v$,
      $v$Wat we van je verwachten$v$,
      $v$$v$,
      $v$Vakmanschap.$v$,
      $v$SEO is een eigen vak met eigen wetten. Jij beheerst die wetten en blijft ze bijhouden.$v$,
      $v$$v$,
      $v$Autonomie binnen het kader.$v$,
      $v$Je werkt met heldere briefings. Binnen dat kader pak je door, vraag je gericht door als iets onduidelijk is, en lever je op.$v$,
      $v$$v$,
      $v$Kwaliteit.$v$,
      $v$We werken niet voor opdrachtgevers die middelmaat accepteren, en wij accepteren het van onszelf ook niet. Eerste keer goed, niet derde keer goed.$v$,
      $v$$v$,
      $v$Eigenaarschap.$v$,
      $v$Als iets fout gaat, los je het op. Niet omdat het moet, maar omdat het werk van jou is.$v$,
      $v$$v$,
      $v$Schakelvermogen.$v$,
      $v$Op een werkdag werk je voor meerdere merken in verschillende branches zonder dat de strategieën door elkaar lopen.$v$,
      $v$$v$,
      $v$Wie we zoeken$v$,
      $v$$v$,
      $v$Minimaal 1 jaar ervaring in SEO (bureau, in-house of als freelancer)$v$,
      $v$HBO werk- en denkniveau$v$,
      $v$Aantoonbare cases waarin je rankings, organische traffic of conversies hebt verbeterd$v$,
      $v$Vloeiend met SEO-tools: Ahrefs, Google Search Console, Google Analytics, Screaming Frog of vergelijkbaar$v$,
      $v$Begrip van technische SEO: HTML-basis, structured data, page speed, crawlbaarheid$v$,
      $v$Schrijfvaardig: jij maakt SEO-content die mensen willen lezen en niet alleen zoekmachines plezieren$v$,
      $v$Werkt vloeiend met AI-tools voor SEO en contentproductie$v$,
      $v$Nederlands op moedertaalniveau, sterk Engels is een plus$v$,
      $v$Gedijt in een dynamische omgeving en weet daar zelf rust en focus in te brengen$v$,
      $v$$v$,
      $v$Wat we bieden$v$,
      $v$$v$,
      $v$Salaris tussen €2.700 en €3.150 bruto per maand (40u),$v$,
      $v$afhankelijk van ervaring en zelfstandigheid$v$,
      $v$$v$,
      $v$Pensioen met 10% werkgeversbijdrage$v$,
      $v$bovenop het brutoloon$v$,
      $v$$v$,
      $v$25 vakantiedagen per jaar (op basis van 40u),$v$,
      $v$plus erkende feestdagen$v$,
      $v$$v$,
      $v$Opleidingsbudget$v$,
      $v$voor cursussen, conferenties en boeken naar keuze$v$,
      $v$$v$,
      $v$Een werkomgeving waar specialisme de standaard is,$v$,
      $v$niet de uitzondering$v$,
      $v$$v$,
      $v$Korte lijnen.$v$,
      $v$Geen onnodige meetings, geen processen om de processen$v$,
      $v$$v$,
      $v$Opdrachtgevers met ambitie.$v$,
      $v$Mensen die niet kiezen voor het gemiddelde, maar voor wat hen verder brengt. Dat zit in elke briefing die je krijgt.$v$,
      $v$$v$,
      $v$Doorgroeimogelijkheden$v$,
      $v$$v$,
      $v$Voor deze rol zien we twee groeipaden, afhankelijk van waar jouw ambities liggen.$v$,
      $v$$v$,
      $v$Specialisme verdiepen.$v$,
      $v$Doorgroeien tot Senior SEO Specialist, met regie over de SEO-strategie van het hele portfolio.$v$,
      $v$$v$,
      $v$Doorstromen naar marketing manager.$v$,
      $v$De stap naar regie over opdrachtgevers en bredere marketingstrategie, met SEO als jouw inhoudelijke fundament.$v$
    ], E'\n'), now()
    WHERE NOT EXISTS (
      SELECT 1 FROM "vacancies" WHERE lower(trim("title")) = lower(trim($v$SEO Marketeer$v$))
    );


    -- Zonder tekst op de bron: als concept, zodat er geen lege vacaturepagina live komt.
    -- Office Manager (https://jamesrobinson.binnenkort.online/vacatures/office-manager/)
    INSERT INTO "vacancies" ("title", "kind", "status", "positions", "hours_week_quarters", "description", "opened_on")
    SELECT $v$Office Manager$v$, 'dienstverband'::"vacancy_kind", 'concept'::"vacancy_status", 1, NULL, NULL, NULL
    WHERE NOT EXISTS (
      SELECT 1 FROM "vacancies" WHERE lower(trim("title")) = lower(trim($v$Office Manager$v$))
    );


    -- Google Ads Specialist (https://jamesrobinson.binnenkort.online/vacatures/google-ads-specialist/)
    INSERT INTO "vacancies" ("title", "kind", "status", "positions", "hours_week_quarters", "description", "opened_on")
    SELECT $v$Google Ads Specialist$v$, 'dienstverband'::"vacancy_kind", 'concept'::"vacancy_status", 1, NULL, NULL, NULL
    WHERE NOT EXISTS (
      SELECT 1 FROM "vacancies" WHERE lower(trim("title")) = lower(trim($v$Google Ads Specialist$v$))
    );


    -- Stagiaire (https://jamesrobinson.binnenkort.online/vacatures/stagiaire/)
    INSERT INTO "vacancies" ("title", "kind", "status", "positions", "hours_week_quarters", "description", "opened_on")
    SELECT $v$Stagiaire$v$, 'stage'::"vacancy_kind", 'concept'::"vacancy_status", 1, NULL, NULL, NULL
    WHERE NOT EXISTS (
      SELECT 1 FROM "vacancies" WHERE lower(trim("title")) = lower(trim($v$Stagiaire$v$))
    );

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('0ff03daf2106cda02a5c5d0ac8661c42f03ccd840d60f57a24da1ae0e1d03e49', 1796167556636);
    RAISE NOTICE 'Toegepast: 0074_vacatures_overnemen.';
  END IF;
END $jr_0074_vacatures_overnemen$;

-- ---------------------------------------------------------------------------
-- 0075_contentmodel
-- ---------------------------------------------------------------------------

DO $jr_0075_contentmodel$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = 'deeaf2b06bfa4a68aa335bc284f2e7ff0004e1df169ebe346fecd48abc588594') THEN
    RAISE NOTICE 'Overgeslagen: 0075_contentmodel stond er al.';
  ELSE
    -- Contentmodel, fase 0 (2 december 2026). Alleen toevoegen:
    -- - nieuwe soorten in mkt_content_kind, met dezelfde sleutels als de site;
    -- - een taal per item en per revisie (nl, li, de, en). Bestaande content en
    --   revisies krijgen nl. Een vertaling is een eigen item dat naar zijn nl-bron
    --   wijst en onthoudt op welke nl-revisie hij gebaseerd is;
    -- - het pad op de site per item;
    -- - relaties tussen content (tool bij dienst, case bij branche, ...).
    -- Geen UPDATE, geen DELETE: niets wat er staat verandert.
    CREATE TYPE "public"."mkt_language" AS ENUM('nl', 'li', 'de', 'en');

    ALTER TYPE "public"."mkt_content_kind" ADD VALUE IF NOT EXISTS 'pagina';

    ALTER TYPE "public"."mkt_content_kind" ADD VALUE IF NOT EXISTS 'dienst';

    ALTER TYPE "public"."mkt_content_kind" ADD VALUE IF NOT EXISTS 'microdienst';

    ALTER TYPE "public"."mkt_content_kind" ADD VALUE IF NOT EXISTS 'kennisbank';

    ALTER TYPE "public"."mkt_content_kind" ADD VALUE IF NOT EXISTS 'branche';

    ALTER TYPE "public"."mkt_content_kind" ADD VALUE IF NOT EXISTS 'tool';

    ALTER TYPE "public"."mkt_content_kind" ADD VALUE IF NOT EXISTS 'klant';

    ALTER TYPE "public"."mkt_content_kind" ADD VALUE IF NOT EXISTS 'teamlid';

    ALTER TYPE "public"."mkt_content_kind" ADD VALUE IF NOT EXISTS 'event';

    ALTER TYPE "public"."mkt_content_kind" ADD VALUE IF NOT EXISTS 'accreditatie';

    ALTER TYPE "public"."mkt_content_kind" ADD VALUE IF NOT EXISTS 'partner';

    ALTER TYPE "public"."mkt_content_kind" ADD VALUE IF NOT EXISTS 'nieuws';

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


    ALTER TABLE "marketing_content_items" ADD COLUMN "language" "mkt_language" DEFAULT 'nl' NOT NULL;

    ALTER TABLE "marketing_content_items" ADD COLUMN "translation_of_id" uuid;

    ALTER TABLE "marketing_content_items" ADD COLUMN "source_revision_id" uuid;

    ALTER TABLE "marketing_content_items" ADD COLUMN "path" text;

    ALTER TABLE "marketing_content_revisions" ADD COLUMN "language" "mkt_language" DEFAULT 'nl' NOT NULL;

    ALTER TABLE "marketing_content_revisions" ADD COLUMN "source_revision_id" uuid;

    ALTER TABLE "marketing_content_relations" ADD CONSTRAINT "marketing_content_relations_content_item_id_marketing_content_items_id_fk" FOREIGN KEY ("content_item_id") REFERENCES "public"."marketing_content_items"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "marketing_content_relations" ADD CONSTRAINT "marketing_content_relations_target_item_id_marketing_content_items_id_fk" FOREIGN KEY ("target_item_id") REFERENCES "public"."marketing_content_items"("id") ON DELETE set null ON UPDATE no action;

    CREATE UNIQUE INDEX "marketing_content_relations_idx" ON "marketing_content_relations" USING btree ("content_item_id","relation","target_ref");

    CREATE INDEX "marketing_content_relations_target_idx" ON "marketing_content_relations" USING btree ("target_item_id");

    ALTER TABLE "marketing_content_items" ADD CONSTRAINT "marketing_content_items_translation_of_id_marketing_content_items_id_fk" FOREIGN KEY ("translation_of_id") REFERENCES "public"."marketing_content_items"("id") ON DELETE restrict ON UPDATE no action;

    CREATE INDEX "marketing_content_items_path_idx" ON "marketing_content_items" USING btree ("path");

    CREATE UNIQUE INDEX "marketing_content_translation_idx" ON "marketing_content_items" USING btree ("translation_of_id","language") WHERE "marketing_content_items"."translation_of_id" IS NOT NULL AND "marketing_content_items"."workflow_status" <> 'archived';

    CREATE UNIQUE INDEX "marketing_content_kind_slug_idx" ON "marketing_content_items" USING btree ("content_kind","slug") WHERE "marketing_content_items"."language" = 'nl' AND "marketing_content_items"."path" IS NOT NULL AND "marketing_content_items"."workflow_status" <> 'archived';

    ALTER TABLE "marketing_content_items" ADD CONSTRAINT "marketing_content_language_source" CHECK (("marketing_content_items"."language" = 'nl') = ("marketing_content_items"."translation_of_id" IS NULL));

    ALTER TABLE "marketing_content_items" ADD CONSTRAINT "marketing_content_path_format" CHECK ("marketing_content_items"."path" IS NULL OR "marketing_content_items"."path" ~ '^/[^[:space:]]*$');

    ALTER TABLE "marketing_content_items" ADD CONSTRAINT "marketing_content_path_slug" CHECK ("marketing_content_items"."path" IS NULL OR "marketing_content_items"."slug" IS NOT NULL);

    ALTER TABLE "marketing_content_relations" ENABLE ROW LEVEL SECURITY;

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('deeaf2b06bfa4a68aa335bc284f2e7ff0004e1df169ebe346fecd48abc588594', 1796169310728);
    RAISE NOTICE 'Toegepast: 0075_contentmodel.';
  END IF;
END $jr_0075_contentmodel$;

-- ---------------------------------------------------------------------------
-- 0076_sync_uit_chat
-- ---------------------------------------------------------------------------

DO $jr_0076_sync_uit_chat$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = 'f2caa33acfd93a1d4c88558f81fac7282ef6ac7364823c86848ef59e42b11250') THEN
    RAISE NOTICE 'Overgeslagen: 0076_sync_uit_chat stond er al.';
  ELSE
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


    ALTER TABLE "marketing_content_items" ADD COLUMN "chat_revision_id" uuid;

    ALTER TABLE "marketing_content_items" ADD COLUMN "chat_pending_since" timestamp with time zone;

    ALTER TABLE "marketing_content_items" ADD COLUMN "sync_hash" text;

    ALTER TABLE "marketing_content_items" ADD COLUMN "synced_at" timestamp with time zone;

    ALTER TABLE "marketing_content_revisions" ADD COLUMN "origin" text DEFAULT 'mens' NOT NULL;

    CREATE INDEX "website_sync_runs_started_idx" ON "website_sync_runs" USING btree ("started_at");

    ALTER TABLE "marketing_content_revisions" ADD CONSTRAINT "marketing_content_revision_origin" CHECK ("marketing_content_revisions"."origin" IN ('mens', 'chat', 'import'));

    UPDATE "marketing_content_revisions" SET "origin" = 'import' WHERE "origin" = 'mens' AND "author_id" IS NOT NULL AND "change_note" = 'Ingelezen uit de bestanden van de website.';

    ALTER TABLE "website_sync_runs" ENABLE ROW LEVEL SECURITY;

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('f2caa33acfd93a1d4c88558f81fac7282ef6ac7364823c86848ef59e42b11250', 1796214577856);
    RAISE NOTICE 'Toegepast: 0076_sync_uit_chat.';
  END IF;
END $jr_0076_sync_uit_chat$;

-- ---------------------------------------------------------------------------
-- 0077_aanvraag_productsheet
-- ---------------------------------------------------------------------------

DO $jr_0077_aanvraag_productsheet$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = '0ba4c7f371afcac8640b09827b5b35f6e8ff1bd1254065ad24ea131b5a043969') THEN
    RAISE NOTICE 'Overgeslagen: 0077_aanvraag_productsheet stond er al.';
  ELSE
    ALTER TYPE "public"."website_aanvraag_soort" ADD VALUE 'productsheet';

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('0ba4c7f371afcac8640b09827b5b35f6e8ff1bd1254065ad24ea131b5a043969', 1796216319980);
    RAISE NOTICE 'Toegepast: 0077_aanvraag_productsheet.';
  END IF;
END $jr_0077_aanvraag_productsheet$;

-- ---------------------------------------------------------------------------
-- 0078_dienst_catalogus
-- ---------------------------------------------------------------------------

DO $jr_0078_dienst_catalogus$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = 'fdb426ef3c04bca1274b7de2803bdda5f7ecb67be3e3505f62103fb7075fb532') THEN
    RAISE NOTICE 'Overgeslagen: 0078_dienst_catalogus stond er al.';
  ELSE
    ALTER TABLE "services" ADD COLUMN "counts_toward_status" boolean DEFAULT true NOT NULL;

    ALTER TABLE "services" ADD COLUMN "status_discount" boolean DEFAULT true NOT NULL;

    ALTER TABLE "services" ADD COLUMN "from_price_cents" integer;

    ALTER TABLE "services" ADD COLUMN "moneybird_ledger_id" text;

    ALTER TABLE "services" ADD CONSTRAINT "service_from_price_positive" CHECK ("services"."from_price_cents" IS NULL OR "services"."from_price_cents" > 0);

    -- De producten van de voorstelgenerator in de catalogus, met de prijs die in de generator stond.
    -- Bestaat een code al, dan blijft wat er staat: die prijs is dan bewust gekozen.
    INSERT INTO "services" ("code", "name", "category", "department", "unit", "unit_price_cents") VALUES
      ('SU-BASIS', 'Basis set-up', 'Set-up', 'Marketing', 'project', 150000),
      ('SU-COOKIE', 'Cookietoestemming', 'Set-up', 'Marketing', 'project', 10000),
      ('SU-LP', 'Landingspagina bouwen', 'Set-up', 'Marketing', 'project', 50000),
      ('SU-SPEED', 'Snelheid herstellen', 'Set-up', 'Marketing', 'project', 75000),
      ('SU-REDIR', 'Redirects rechtzetten', 'Set-up', 'Marketing', 'project', 50000),
      ('SU-MAILAUTH', 'E-mailauthenticatie', 'Set-up', 'Marketing', 'project', 25000),
      ('SU-META', 'Set-up Meta Ads', 'Set-up', 'Marketing', 'project', 60000),
      ('SU-TIKTOK', 'Set-up TikTok Ads', 'Set-up', 'Marketing', 'project', 50000),
      ('SU-LINKEDIN', 'Set-up LinkedIn Ads', 'Set-up', 'Marketing', 'project', 50000),
      ('SU-GOOGLE', 'Set-up Google Ads', 'Set-up', 'Marketing', 'project', 100000),
      ('SU-EMAIL', 'Set-up e-mailmarketing', 'Set-up', 'Marketing', 'project', 50000),
      ('SU-CONT-PARTNER', 'Contentplan en briefing voor een contentpartner', 'Set-up', 'Marketing', 'project', 30000),
      ('SU-CALENDLY', 'Calendly koppelen', 'Set-up', 'Marketing', 'project', 25000),
      ('MP-BASIS', 'Marketing Fundamentals', 'Maandpakket', 'Marketing', 'month', 25000),
      ('MP-KANAAL', 'Kanaalbeheer', 'Maandpakket', 'Marketing', 'month', 50000),
      ('MP-CAMPAGNE', 'Extra campagne', 'Maandpakket', 'Marketing', 'month', 25000),
      ('MP-MAILING', 'Mailing per maand', 'Maandpakket', 'Marketing', 'month', 25000),
      ('MP-STAFFEL', 'Staffel advertentiebudget', 'Maandpakket', 'Marketing', 'month', 25000),
      ('LOS-MAILING', 'Campagnemailing', 'Losse opdrachten', 'Marketing', 'piece', 25000),
      ('LOS-CONTENTRONDE', 'Extra contentronde', 'Losse opdrachten', 'Marketing', 'piece', 50000),
      ('LOS-DRAAIDAG', 'Extra contentshoot', 'Losse opdrachten', 'Marketing', 'piece', 150000),
      ('LOS-LP', 'Landingspagina', 'Losse opdrachten', 'Marketing', 'piece', 50000),
      ('LOS-CAMPAGNE', 'Nieuwe campagne opzetten', 'Losse opdrachten', 'Marketing', 'piece', 25000)
    ON CONFLICT ("code") DO NOTHING;

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('fdb426ef3c04bca1274b7de2803bdda5f7ecb67be3e3505f62103fb7075fb532', 1796358587155);
    RAISE NOTICE 'Toegepast: 0078_dienst_catalogus.';
  END IF;
END $jr_0078_dienst_catalogus$;

-- ---------------------------------------------------------------------------
-- 0079_klantniveau
-- ---------------------------------------------------------------------------

DO $jr_0079_klantniveau$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = '2b390e608ec093d68cf789988dad95ffd08b437f14dc83c4345d099d6cc5c45a') THEN
    RAISE NOTICE 'Overgeslagen: 0079_klantniveau stond er al.';
  ELSE
    CREATE TYPE "public"."klant_niveau" AS ENUM('black_label', 'brons', 'zilver', 'goud', 'blue');

    CREATE TYPE "public"."prijsafspraak_soort" AS ENUM('vaste_korting', 'vast_uurtarief');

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


    ALTER TABLE "organizations" ADD COLUMN "automatische_incasso" boolean DEFAULT false NOT NULL;

    ALTER TABLE "klant_niveaus" ADD CONSTRAINT "klant_niveaus_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "prijsafspraken" ADD CONSTRAINT "prijsafspraken_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "prijsafspraken" ADD CONSTRAINT "prijsafspraken_updated_by_user_id_users_id_fk" FOREIGN KEY ("updated_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;

    CREATE UNIQUE INDEX "klant_niveaus_org_jaar_idx" ON "klant_niveaus" USING btree ("organization_id","jaar");

    -- Net als elke tabel: dicht voor de Supabase-API, alleen de server leest hier.
    ALTER TABLE "klant_niveaus" ENABLE ROW LEVEL SECURITY;

    ALTER TABLE "prijsafspraken" ENABLE ROW LEVEL SECURITY;

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('2b390e608ec093d68cf789988dad95ffd08b437f14dc83c4345d099d6cc5c45a', 1796370798477);
    RAISE NOTICE 'Toegepast: 0079_klantniveau.';
  END IF;
END $jr_0079_klantniveau$;

-- ---------------------------------------------------------------------------
-- 0080_klantniveau_instellingen
-- ---------------------------------------------------------------------------

DO $jr_0080_klantniveau_instellingen$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = 'dcdbddfba6cced6e62870fd7cc356a5f519f76a7ee3fd11722070d3a7942926f') THEN
    RAISE NOTICE 'Overgeslagen: 0080_klantniveau_instellingen stond er al.';
  ELSE
    CREATE TABLE "klant_niveau_instellingen" (
    	"niveau" "klant_niveau" PRIMARY KEY NOT NULL,
    	"naam" text NOT NULL,
    	"vanaf_cents" bigint NOT NULL,
    	"korting_honderdsten" integer NOT NULL,
    	"voordelen" text[] DEFAULT ARRAY[]::text[] NOT NULL,
    	"updated_by_user_id" uuid,
    	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
    	CONSTRAINT "klant_niveau_instelling_naam" CHECK (length(trim("klant_niveau_instellingen"."naam")) > 0),
    	CONSTRAINT "klant_niveau_instelling_vanaf" CHECK ("klant_niveau_instellingen"."vanaf_cents" >= 0),
    	CONSTRAINT "klant_niveau_instelling_korting" CHECK ("klant_niveau_instellingen"."korting_honderdsten" BETWEEN 0 AND 10000)
    );


    CREATE TABLE "klant_omzet" (
    	"organization_id" uuid NOT NULL,
    	"jaar" integer NOT NULL,
    	"omzet_cents" bigint NOT NULL,
    	"bijgewerkt_op" timestamp with time zone DEFAULT now() NOT NULL,
    	CONSTRAINT "klant_omzet_organization_id_jaar_pk" PRIMARY KEY("organization_id","jaar")
    );


    ALTER TABLE "klant_niveaus" ADD COLUMN "handmatig" boolean DEFAULT false NOT NULL;

    ALTER TABLE "klant_niveaus" ADD COLUMN "reden" text;

    ALTER TABLE "klant_niveau_instellingen" ADD CONSTRAINT "klant_niveau_instellingen_updated_by_user_id_users_id_fk" FOREIGN KEY ("updated_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "klant_omzet" ADD CONSTRAINT "klant_omzet_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "klant_niveaus" ADD CONSTRAINT "klant_niveau_handmatig_reden" CHECK (NOT "klant_niveaus"."handmatig" OR length(trim(coalesce("klant_niveaus"."reden", ''))) > 0);

    -- De standaardniveaus (besluit december 2026). Aan te passen in Beheer → Klantniveaus.
    INSERT INTO "klant_niveau_instellingen" ("niveau", "naam", "vanaf_cents", "korting_honderdsten") VALUES
      ('black_label', 'Black Label', 0, 0),
      ('brons', 'Bronze', 1000000, 200),
      ('zilver', 'Silver', 2500000, 500),
      ('goud', 'Gold', 7500000, 800),
      ('blue', 'Blue', 100000000, 1400)
    ON CONFLICT ("niveau") DO NOTHING;

    ALTER TABLE "klant_niveau_instellingen" ENABLE ROW LEVEL SECURITY;

    ALTER TABLE "klant_omzet" ENABLE ROW LEVEL SECURITY;

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('dcdbddfba6cced6e62870fd7cc356a5f519f76a7ee3fd11722070d3a7942926f', 1796372461550);
    RAISE NOTICE 'Toegepast: 0080_klantniveau_instellingen.';
  END IF;
END $jr_0080_klantniveau_instellingen$;

-- ---------------------------------------------------------------------------
-- 0081_klantniveau_groep
-- ---------------------------------------------------------------------------

DO $jr_0081_klantniveau_groep$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = '983210fdde7a0b48bbbdd6d6f8646d278388e37af2de166f3c455cb31bb68e3b') THEN
    RAISE NOTICE 'Overgeslagen: 0081_klantniveau_groep stond er al.';
  ELSE
    ALTER TABLE "organizations" ADD COLUMN "niveau_groep" uuid;

    ALTER TABLE "organizations" ADD CONSTRAINT "organizations_niveau_groep_organizations_id_fk" FOREIGN KEY ("niveau_groep") REFERENCES "public"."organizations"("id") ON DELETE set null ON UPDATE no action;

    CREATE INDEX "organizations_niveau_groep_idx" ON "organizations" USING btree ("niveau_groep");

    ALTER TABLE "organizations" ADD CONSTRAINT "organization_groep_niet_zichzelf" CHECK ("organizations"."niveau_groep" IS NULL OR "organizations"."niveau_groep" <> "organizations"."id");

    -- Voorstel voor de voordelen per niveau (december 2026). Alleen waar nog niets staat; aan te passen in Beheer → Klantniveaus.
    UPDATE "klant_niveau_instellingen" SET "voordelen" = v.voordelen
    FROM (VALUES
      ('black_label'::klant_niveau, ARRAY[
        'Je eigen portaal: budget, planning en resultaten altijd inzichtelijk',
        'Een vaste contactpersoon die je bedrijf kent',
        'Een eigen WhatsApp-groep met het team'
      ]),
      ('brons'::klant_niveau, ARRAY[
        'Alles van Black Label',
        'Elk jaar een evaluatie: wat werkte, wat niet, wat nu',
        'Een tegoed voor drukwerk, hosting of tools, geldig tot 31 december'
      ]),
      ('zilver'::klant_niveau, ARRAY[
        'Alles van Bronze',
        'Twee keer per jaar een strategiesessie',
        'Voorrang in de planning bij spoedwerk',
        'Een groter tegoed voor drukwerk, hosting of tools'
      ]),
      ('goud'::klant_niveau, ARRAY[
        'Alles van Silver',
        'Elk kwartaal een strategiesessie met de eigenaren',
        'Eén workshop per jaar voor je team, op een onderwerp naar keuze',
        'Als eerste nieuwe diensten en tools proberen'
      ]),
      ('blue'::klant_niveau, ARRAY[
        'Alles van Gold',
        'Blue blijf je, ook als je een jaar minder besteedt',
        'Een directe lijn met de eigenaren',
        'Elk jaar een strategiedag, bij jullie of bij ons'
      ])
    ) AS v(niveau, voordelen)
    WHERE "klant_niveau_instellingen"."niveau" = v.niveau
      AND cardinality(coalesce("klant_niveau_instellingen"."voordelen", '{}')) = 0;


    -- De namen in het Engels (besluit december 2026), zoals op de factuur: Gold-Partner. Alleen waar de oude standaardnaam nog staat.
    UPDATE "klant_niveau_instellingen" SET "naam" = CASE "naam" WHEN 'Brons' THEN 'Bronze' WHEN 'Zilver' THEN 'Silver' WHEN 'Goud' THEN 'Gold' END
    WHERE "naam" IN ('Brons', 'Zilver', 'Goud');

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('983210fdde7a0b48bbbdd6d6f8646d278388e37af2de166f3c455cb31bb68e3b', 1796374438560);
    RAISE NOTICE 'Toegepast: 0081_klantniveau_groep.';
  END IF;
END $jr_0081_klantniveau_groep$;

-- ---------------------------------------------------------------------------
-- 0082_partnervoordeel
-- ---------------------------------------------------------------------------

DO $jr_0082_partnervoordeel$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = '54bf1ee35d6c3d620adb3a6fdf3c81f9b80cd162402190892f25479da31976d9') THEN
    RAISE NOTICE 'Overgeslagen: 0082_partnervoordeel stond er al.';
  ELSE
    CREATE TABLE "incasso_wijzigingen" (
    	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    	"organization_id" uuid NOT NULL,
    	"aan" boolean NOT NULL,
    	"op" timestamp with time zone DEFAULT now() NOT NULL
    );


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


    ALTER TABLE "incasso_wijzigingen" ADD CONSTRAINT "incasso_wijzigingen_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "taak_kortingen" ADD CONSTRAINT "taak_kortingen_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;

    CREATE INDEX "incasso_wijzigingen_organization_idx" ON "incasso_wijzigingen" USING btree ("organization_id","op");

    CREATE INDEX "taak_kortingen_organization_idx" ON "taak_kortingen" USING btree ("organization_id","afgerond_op");

    CREATE INDEX "taak_kortingen_afgerond_idx" ON "taak_kortingen" USING btree ("afgerond_op");

    ALTER TABLE "taak_kortingen" ENABLE ROW LEVEL SECURITY;

    ALTER TABLE "incasso_wijzigingen" ENABLE ROW LEVEL SECURITY;

    -- Wie nu al automatische incasso heeft, heeft dat vanaf nu: van eerder weten we niets.
    INSERT INTO "incasso_wijzigingen" ("organization_id", "aan") SELECT "id", true FROM "organizations" WHERE "automatische_incasso";

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('54bf1ee35d6c3d620adb3a6fdf3c81f9b80cd162402190892f25479da31976d9', 1796380772685);
    RAISE NOTICE 'Toegepast: 0082_partnervoordeel.';
  END IF;
END $jr_0082_partnervoordeel$;

-- ---------------------------------------------------------------------------
-- 0083_retainer_saldo
-- ---------------------------------------------------------------------------

DO $jr_0083_retainer_saldo$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = '73c7f0184a3b87cb08afd9ca655d25889b458c8288221e89d1d8861cdca45001') THEN
    RAISE NOTICE 'Overgeslagen: 0083_retainer_saldo stond er al.';
  ELSE
    ALTER TABLE "organizations" ADD COLUMN "retainer_saldo_cents" bigint;

    ALTER TABLE "organizations" ADD COLUMN "retainer_saldo_op" timestamp with time zone;

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('73c7f0184a3b87cb08afd9ca655d25889b458c8288221e89d1d8861cdca45001', 1796381644669);
    RAISE NOTICE 'Toegepast: 0083_retainer_saldo.';
  END IF;
END $jr_0083_retainer_saldo$;

-- ---------------------------------------------------------------------------
-- 0084_moneybird_koppelingen
-- ---------------------------------------------------------------------------

DO $jr_0084_moneybird_koppelingen$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = '2437fa4f731294ba8230e155cfde351e4fd1fd5dd3c6c113370335a82fb3a20b') THEN
    RAISE NOTICE 'Overgeslagen: 0084_moneybird_koppelingen stond er al.';
  ELSE
    CREATE TYPE "public"."moneybird_koppeling_wijze" AS ENUM('automatisch', 'handmatig');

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


    ALTER TABLE "moneybird_koppelingen" ADD CONSTRAINT "moneybird_koppelingen_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "moneybird_koppelingen" ADD CONSTRAINT "moneybird_koppelingen_voorstel_organization_id_organizations_id_fk" FOREIGN KEY ("voorstel_organization_id") REFERENCES "public"."organizations"("id") ON DELETE set null ON UPDATE no action;

    CREATE INDEX "moneybird_koppelingen_organization_idx" ON "moneybird_koppelingen" USING btree ("organization_id");

    ALTER TABLE "moneybird_koppelingen" ENABLE ROW LEVEL SECURITY;

    -- De koppelingen die er al waren, met de hand gelegd. De factuurnaam komt bij de eerste sync uit Moneybird.
    INSERT INTO "moneybird_koppelingen" ("moneybird_contact_id", "organization_id", "wijze", "gekoppeld_op", "factuurnaam", "klantnummer")
    SELECT "moneybird_contact_id", "id", 'handmatig', now(), "name", "customer_number"
    FROM "organizations"
    WHERE "moneybird_contact_id" IS NOT NULL
    ON CONFLICT DO NOTHING;

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('2437fa4f731294ba8230e155cfde351e4fd1fd5dd3c6c113370335a82fb3a20b', 1796389369637);
    RAISE NOTICE 'Toegepast: 0084_moneybird_koppelingen.';
  END IF;
END $jr_0084_moneybird_koppelingen$;

-- ---------------------------------------------------------------------------
-- 0085_omzet_correcties
-- ---------------------------------------------------------------------------

DO $jr_0085_omzet_correcties$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = '21ebc8e1b516e28669770f339ca155de6052d55206e458fed93744660c896fc1') THEN
    RAISE NOTICE 'Overgeslagen: 0085_omzet_correcties stond er al.';
  ELSE
    CREATE TABLE "omzet_correcties" (
    	"organization_id" uuid NOT NULL,
    	"jaar" integer NOT NULL,
    	"bedrag_cents" bigint NOT NULL,
    	"reden" text NOT NULL,
    	"door" uuid,
    	"bijgewerkt_op" timestamp with time zone DEFAULT now() NOT NULL,
    	CONSTRAINT "omzet_correcties_organization_id_jaar_pk" PRIMARY KEY("organization_id","jaar"),
    	CONSTRAINT "omzet_correctie_positief" CHECK ("omzet_correcties"."bedrag_cents" > 0),
    	CONSTRAINT "omzet_correctie_reden" CHECK (length(trim("omzet_correcties"."reden")) > 0)
    );


    ALTER TABLE "omzet_correcties" ADD CONSTRAINT "omzet_correcties_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;

    ALTER TABLE "omzet_correcties" ADD CONSTRAINT "omzet_correcties_door_users_id_fk" FOREIGN KEY ("door") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;

    ALTER TABLE "omzet_correcties" ENABLE ROW LEVEL SECURITY;

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('21ebc8e1b516e28669770f339ca155de6052d55206e458fed93744660c896fc1', 1796395737194);
    RAISE NOTICE 'Toegepast: 0085_omzet_correcties.';
  END IF;
END $jr_0085_omzet_correcties$;

-- ---------------------------------------------------------------------------
-- 0086_eigenaar
-- ---------------------------------------------------------------------------

DO $jr_0086_eigenaar$
BEGIN
  IF EXISTS (SELECT 1 FROM "drizzle"."__drizzle_migrations" WHERE hash = '195d6770b75213e5a4a12545f941d1535a53d2c132ac1d516e475a71746c2002') THEN
    RAISE NOTICE 'Overgeslagen: 0086_eigenaar stond er al.';
  ELSE
    ALTER TABLE "contacts" ADD COLUMN "is_eigenaar" boolean DEFAULT false NOT NULL;

    -- Wie nu al "eigenaar", "owner" of "DGA" in zijn functie heeft staan, krijgt het vinkje meteen.
    UPDATE "contacts" SET "is_eigenaar" = true WHERE "job_title" ~* '(eigena|owner|\mdga\M|grootaandeelhouder)';

    INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at")
    VALUES ('195d6770b75213e5a4a12545f941d1535a53d2c132ac1d516e475a71746c2002', 1796396742124);
    RAISE NOTICE 'Toegepast: 0086_eigenaar.';
  END IF;
END $jr_0086_eigenaar$;

