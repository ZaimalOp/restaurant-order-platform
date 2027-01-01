DROP INDEX "stock_moves_purchase_idx";--> statement-breakpoint
CREATE INDEX "bill_lines_order_idx" ON "bill_lines" USING btree ("org_id","order_id");--> statement-breakpoint
CREATE INDEX "bill_lines_order_item_idx" ON "bill_lines" USING btree ("org_id","order_item_id");--> statement-breakpoint
CREATE INDEX "stock_moves_order_idx" ON "stock_moves" USING btree ("org_id","order_id") WHERE "stock_moves"."order_id" is not null;--> statement-breakpoint
CREATE INDEX "stock_moves_order_item_idx" ON "stock_moves" USING btree ("org_id","order_item_id") WHERE "stock_moves"."order_item_id" is not null;--> statement-breakpoint
CREATE INDEX "stock_moves_purchase_idx" ON "stock_moves" USING btree ("org_id","purchase_id") WHERE "stock_moves"."purchase_id" is not null;