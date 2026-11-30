CREATE TABLE "option_recipe_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"modifier_option_id" uuid NOT NULL,
	"stock_item_id" uuid NOT NULL,
	"quantity" integer NOT NULL,
	CONSTRAINT "option_recipe_lines_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "option_recipe_lines_quantity_check" CHECK ("option_recipe_lines"."quantity" > 0)
);
--> statement-breakpoint
ALTER TABLE "stock_moves" DROP CONSTRAINT "stock_moves_kind_check";--> statement-breakpoint
ALTER TABLE "stock_moves" ADD COLUMN "order_item_id" uuid;--> statement-breakpoint
CREATE INDEX "option_recipe_lines_option_idx" ON "option_recipe_lines" USING btree ("org_id","modifier_option_id");--> statement-breakpoint
CREATE UNIQUE INDEX "stock_moves_item_once_key" ON "stock_moves" USING btree ("org_id","order_item_id","stock_item_id") WHERE "stock_moves"."kind" = 'item_undo';--> statement-breakpoint
ALTER TABLE "stock_moves" ADD CONSTRAINT "stock_moves_kind_check" CHECK ("stock_moves"."kind" in ('sale', 'sale_undo', 'item_undo', 'receive', 'waste', 'count'));