CREATE TABLE "recipe_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"menu_item_id" uuid NOT NULL,
	"variant_id" uuid,
	"stock_item_id" uuid NOT NULL,
	"quantity" integer NOT NULL,
	CONSTRAINT "recipe_lines_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "recipe_lines_quantity_check" CHECK ("recipe_lines"."quantity" > 0)
);
--> statement-breakpoint
CREATE TABLE "stock_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"name_en" text NOT NULL,
	"name_ur" text,
	"unit" text NOT NULL,
	"cost_per_1000_paisa" bigint DEFAULT 0 NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stock_items_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "stock_items_unit_check" CHECK ("stock_items"."unit" in ('g', 'ml', 'pc')),
	CONSTRAINT "stock_items_cost_check" CHECK ("stock_items"."cost_per_1000_paisa" >= 0)
);
--> statement-breakpoint
CREATE TABLE "stock_levels" (
	"org_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"stock_item_id" uuid NOT NULL,
	"on_hand" integer DEFAULT 0 NOT NULL,
	"low_at" integer DEFAULT 0 NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stock_levels_branch_id_stock_item_id_pk" PRIMARY KEY("branch_id","stock_item_id")
);
--> statement-breakpoint
CREATE TABLE "stock_moves" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"stock_item_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"quantity" integer NOT NULL,
	"cost_paisa" bigint DEFAULT 0 NOT NULL,
	"order_id" uuid,
	"note" text,
	"actor_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stock_moves_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "stock_moves_kind_check" CHECK ("stock_moves"."kind" in ('sale', 'sale_undo', 'receive', 'waste', 'count'))
);
--> statement-breakpoint
CREATE INDEX "recipe_lines_item_idx" ON "recipe_lines" USING btree ("org_id","menu_item_id");--> statement-breakpoint
CREATE INDEX "stock_items_org_idx" ON "stock_items" USING btree ("org_id","name_en");--> statement-breakpoint
CREATE INDEX "stock_levels_org_idx" ON "stock_levels" USING btree ("org_id","branch_id");--> statement-breakpoint
CREATE INDEX "stock_moves_branch_idx" ON "stock_moves" USING btree ("org_id","branch_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "stock_moves_order_once_key" ON "stock_moves" USING btree ("org_id","order_id","stock_item_id","kind") WHERE "stock_moves"."kind" in ('sale', 'sale_undo');