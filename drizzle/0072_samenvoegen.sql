ALTER TABLE "contacts" ADD COLUMN "samengevoegd_in" uuid;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "samengevoegd_in" uuid;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "samengevoegd_in" uuid;--> statement-breakpoint
ALTER TABLE "contacts" ADD CONSTRAINT "contacts_samengevoegd_in_contacts_id_fk" FOREIGN KEY ("samengevoegd_in") REFERENCES "public"."contacts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organizations" ADD CONSTRAINT "organizations_samengevoegd_in_organizations_id_fk" FOREIGN KEY ("samengevoegd_in") REFERENCES "public"."organizations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_samengevoegd_in_users_id_fk" FOREIGN KEY ("samengevoegd_in") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contacts" ADD CONSTRAINT "contact_niet_in_zichzelf" CHECK ("contacts"."samengevoegd_in" IS NULL OR "contacts"."samengevoegd_in" <> "contacts"."id");--> statement-breakpoint
ALTER TABLE "organizations" ADD CONSTRAINT "organization_niet_in_zichzelf" CHECK ("organizations"."samengevoegd_in" IS NULL OR "organizations"."samengevoegd_in" <> "organizations"."id");--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "user_niet_in_zichzelf" CHECK ("users"."samengevoegd_in" IS NULL OR "users"."samengevoegd_in" <> "users"."id");