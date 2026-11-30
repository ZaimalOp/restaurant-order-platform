-- Tenancy for extras' recipes and single-item stock returns (hard rule 1, D-65, D-64).
SELECT app.adopt_tables();
--> statement-breakpoint
SELECT app.regrant_browser_reads();
--> statement-breakpoint
ALTER TABLE option_recipe_lines ADD CONSTRAINT option_recipe_lines_option_fk FOREIGN KEY (org_id, modifier_option_id) REFERENCES modifier_options (org_id, id);
ALTER TABLE option_recipe_lines ADD CONSTRAINT option_recipe_lines_item_fk FOREIGN KEY (org_id, stock_item_id) REFERENCES stock_items (org_id, id);
ALTER TABLE stock_moves ADD CONSTRAINT stock_moves_order_item_fk FOREIGN KEY (org_id, order_item_id) REFERENCES order_items (org_id, id);
