CREATE TABLE "menu_deal_targets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"deal_id" uuid NOT NULL,
	"item_id" uuid,
	"category_id" uuid,
	CONSTRAINT "menu_deal_targets_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "menu_deal_targets_one_check" CHECK (("menu_deal_targets"."item_id" is null) <> ("menu_deal_targets"."category_id" is null))
);
--> statement-breakpoint
CREATE TABLE "menu_deals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"branch_id" uuid,
	"name_en" text NOT NULL,
	"name_ur" text,
	"rate_bps" integer NOT NULL,
	"days" text[] DEFAULT '{}'::text[] NOT NULL,
	"from_time" text,
	"to_time" text,
	"active" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "menu_deals_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "menu_deals_rate_check" CHECK ("menu_deals"."rate_bps" between 100 and 9000),
	CONSTRAINT "menu_deals_window_check" CHECK (("menu_deals"."from_time" is null) = ("menu_deals"."to_time" is null))
);
--> statement-breakpoint
CREATE TABLE "menu_item_pairings" (
	"org_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"paired_item_id" uuid NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "menu_item_pairings_org_id_item_id_paired_item_id_pk" PRIMARY KEY("org_id","item_id","paired_item_id"),
	CONSTRAINT "menu_item_pairings_self_check" CHECK ("menu_item_pairings"."item_id" <> "menu_item_pairings"."paired_item_id")
);
--> statement-breakpoint
ALTER TABLE "menu_items" ADD COLUMN "compare_at_paisa" bigint;--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "list_unit_paisa" bigint;--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "deal_id" uuid;--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "deal_name_en" text;--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "deal_name_ur" text;--> statement-breakpoint
CREATE INDEX "menu_deal_targets_deal_idx" ON "menu_deal_targets" USING btree ("org_id","deal_id");--> statement-breakpoint
CREATE INDEX "menu_deals_org_idx" ON "menu_deals" USING btree ("org_id","sort_order");--> statement-breakpoint
ALTER TABLE "menu_items" ADD CONSTRAINT "menu_items_compare_at_check" CHECK ("menu_items"."compare_at_paisa" is null or "menu_items"."compare_at_paisa" > 0);