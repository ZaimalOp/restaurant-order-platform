CREATE TABLE "loyalty_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"member_id" uuid NOT NULL,
	"type" text NOT NULL,
	"stamps" integer NOT NULL,
	"bill_id" uuid,
	"actor_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "loyalty_events_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "loyalty_events_type_check" CHECK ("loyalty_events"."type" in ('stamp', 'reward', 'reward_undone'))
);
--> statement-breakpoint
CREATE TABLE "loyalty_links" (
	"org_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"member_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "loyalty_links_branch_id_session_id_pk" PRIMARY KEY("branch_id","session_id")
);
--> statement-breakpoint
CREATE TABLE "loyalty_members" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"phone_hash" text NOT NULL,
	"phone_last4" text NOT NULL,
	"name" text,
	"stamps" integer DEFAULT 0 NOT NULL,
	"visits" integer DEFAULT 0 NOT NULL,
	"rewards_used" integer DEFAULT 0 NOT NULL,
	"last_visit_at" timestamp with time zone,
	"consent_at" timestamp with time zone NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "loyalty_members_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "loyalty_members_stamps_check" CHECK ("loyalty_members"."stamps" >= 0)
);
--> statement-breakpoint
ALTER TABLE "bill_adjustments" ADD COLUMN "source" text DEFAULT 'staff' NOT NULL;--> statement-breakpoint
CREATE INDEX "loyalty_events_member_idx" ON "loyalty_events" USING btree ("org_id","member_id","created_at");--> statement-breakpoint
CREATE INDEX "loyalty_events_branch_idx" ON "loyalty_events" USING btree ("org_id","branch_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "loyalty_events_one_stamp_key" ON "loyalty_events" USING btree ("org_id","bill_id") WHERE "loyalty_events"."type" = 'stamp';--> statement-breakpoint
CREATE INDEX "loyalty_links_member_idx" ON "loyalty_links" USING btree ("org_id","member_id");--> statement-breakpoint
CREATE UNIQUE INDEX "loyalty_members_phone_key" ON "loyalty_members" USING btree ("org_id","phone_hash");--> statement-breakpoint
ALTER TABLE "bill_adjustments" ADD CONSTRAINT "bill_adjustments_source_check" CHECK ("bill_adjustments"."source" in ('staff', 'loyalty'));