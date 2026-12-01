-- Tenancy for expenses, suppliers and supplier bills (hard rule 1, D-68, D-64).
SELECT app.adopt_tables();
--> statement-breakpoint
SELECT app.regrant_browser_reads();
--> statement-breakpoint
ALTER TABLE expenses ADD CONSTRAINT expenses_category_fk FOREIGN KEY (org_id, category_id) REFERENCES expense_categories (org_id, id);
ALTER TABLE expenses ADD CONSTRAINT expenses_recurring_fk FOREIGN KEY (org_id, recurring_id) REFERENCES recurring_expenses (org_id, id);
ALTER TABLE recurring_expenses ADD CONSTRAINT recurring_expenses_category_fk FOREIGN KEY (org_id, category_id) REFERENCES expense_categories (org_id, id);
ALTER TABLE stock_items ADD CONSTRAINT stock_items_supplier_fk FOREIGN KEY (org_id, supplier_id) REFERENCES suppliers (org_id, id);
ALTER TABLE stock_purchases ADD CONSTRAINT stock_purchases_supplier_fk FOREIGN KEY (org_id, supplier_id) REFERENCES suppliers (org_id, id);
ALTER TABLE supplier_payments ADD CONSTRAINT supplier_payments_supplier_fk FOREIGN KEY (org_id, supplier_id) REFERENCES suppliers (org_id, id);
ALTER TABLE stock_moves ADD CONSTRAINT stock_moves_purchase_fk FOREIGN KEY (org_id, purchase_id) REFERENCES stock_purchases (org_id, id);
--> statement-breakpoint
-- The back office (D-68): owners, admins and branch managers of restaurants that exist already get the new permission.
UPDATE org_roles SET permissions = array_append(permissions, 'finance.manage')
WHERE key IN ('org_owner', 'org_admin', 'branch_manager') AND NOT ('finance.manage' = ANY (permissions));
