-- Tenancy for the deal and pairing tables (hard rule 1, D-58): RLS and org/branch keys through
-- app.adopt_tables(), then composite foreign keys so a row can never point at another restaurant's menu.
SELECT app.adopt_tables();
--> statement-breakpoint
ALTER TABLE menu_item_pairings ADD CONSTRAINT menu_item_pairings_item_fk FOREIGN KEY (org_id, item_id) REFERENCES menu_items (org_id, id);
ALTER TABLE menu_item_pairings ADD CONSTRAINT menu_item_pairings_paired_fk FOREIGN KEY (org_id, paired_item_id) REFERENCES menu_items (org_id, id);
ALTER TABLE menu_deal_targets ADD CONSTRAINT menu_deal_targets_deal_fk FOREIGN KEY (org_id, deal_id) REFERENCES menu_deals (org_id, id);
ALTER TABLE menu_deal_targets ADD CONSTRAINT menu_deal_targets_item_fk FOREIGN KEY (org_id, item_id) REFERENCES menu_items (org_id, id);
ALTER TABLE menu_deal_targets ADD CONSTRAINT menu_deal_targets_category_fk FOREIGN KEY (org_id, category_id) REFERENCES menu_categories (org_id, id);
ALTER TABLE order_items ADD CONSTRAINT order_items_deal_fk FOREIGN KEY (org_id, deal_id) REFERENCES menu_deals (org_id, id);
