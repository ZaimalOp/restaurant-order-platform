CREATE TABLE "safety_checklists" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"slot" text NOT NULL,
	"items" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "safety_checklists_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "safety_checklists_slot_check" CHECK ("safety_checklists"."slot" in ('opening', 'closing'))
);
--> statement-breakpoint
CREATE TABLE "safety_checks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"slot" text NOT NULL,
	"work_date" date NOT NULL,
	"results" jsonb NOT NULL,
	"problems" integer NOT NULL,
	"done_by" uuid,
	"done_by_name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "safety_checks_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "safety_checks_slot_check" CHECK ("safety_checks"."slot" in ('opening', 'closing'))
);
--> statement-breakpoint
CREATE TABLE "safety_units" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "safety_units_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "safety_units_kind_check" CHECK ("safety_units"."kind" in ('fridge', 'freezer', 'hot'))
);
--> statement-breakpoint
CREATE TABLE "temperature_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"unit_id" uuid NOT NULL,
	"tenths" integer NOT NULL,
	"ok" boolean NOT NULL,
	"work_date" date NOT NULL,
	"note" text,
	"by_id" uuid,
	"by_name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "temperature_logs_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "temperature_logs_range_check" CHECK ("temperature_logs"."tenths" between -500 and 1500)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "safety_checklists_slot_key" ON "safety_checklists" USING btree ("org_id","branch_id","slot");--> statement-breakpoint
CREATE UNIQUE INDEX "safety_checks_day_key" ON "safety_checks" USING btree ("org_id","branch_id","slot","work_date");--> statement-breakpoint
CREATE INDEX "safety_checks_branch_day_idx" ON "safety_checks" USING btree ("org_id","branch_id","work_date");--> statement-breakpoint
CREATE INDEX "safety_units_branch_idx" ON "safety_units" USING btree ("org_id","branch_id");--> statement-breakpoint
CREATE INDEX "temperature_logs_branch_day_idx" ON "temperature_logs" USING btree ("org_id","branch_id","work_date");