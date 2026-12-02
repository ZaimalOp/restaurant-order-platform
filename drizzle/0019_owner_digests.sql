CREATE TABLE "owner_digests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"business_date" date NOT NULL,
	"alerts" integer DEFAULT 0 NOT NULL,
	"pushed" integer DEFAULT 0 NOT NULL,
	"emailed" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "owner_digests_org_id_key" UNIQUE("org_id","id")
);
--> statement-breakpoint
CREATE UNIQUE INDEX "owner_digests_day_key" ON "owner_digests" USING btree ("org_id","branch_id","business_date");