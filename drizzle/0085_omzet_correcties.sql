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
--> statement-breakpoint
ALTER TABLE "omzet_correcties" ADD CONSTRAINT "omzet_correcties_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "omzet_correcties" ADD CONSTRAINT "omzet_correcties_door_users_id_fk" FOREIGN KEY ("door") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "omzet_correcties" ENABLE ROW LEVEL SECURITY;
