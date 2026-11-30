-- Tenancy for the stock tables (hard rule 1, D-62).
SELECT app.adopt_tables();
--> statement-breakpoint
ALTER TABLE stock_levels ADD CONSTRAINT stock_levels_item_fk FOREIGN KEY (org_id, stock_item_id) REFERENCES stock_items (org_id, id);
ALTER TABLE recipe_lines ADD CONSTRAINT recipe_lines_item_fk FOREIGN KEY (org_id, stock_item_id) REFERENCES stock_items (org_id, id);
ALTER TABLE recipe_lines ADD CONSTRAINT recipe_lines_menu_item_fk FOREIGN KEY (org_id, menu_item_id) REFERENCES menu_items (org_id, id);
ALTER TABLE recipe_lines ADD CONSTRAINT recipe_lines_variant_fk FOREIGN KEY (org_id, variant_id) REFERENCES menu_item_variants (org_id, id);
ALTER TABLE stock_moves ADD CONSTRAINT stock_moves_item_fk FOREIGN KEY (org_id, stock_item_id) REFERENCES stock_items (org_id, id);
ALTER TABLE stock_moves ADD CONSTRAINT stock_moves_order_fk FOREIGN KEY (org_id, order_id) REFERENCES orders (org_id, id);
