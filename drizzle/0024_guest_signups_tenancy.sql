-- Tenancy for sign-up offers (hard rule 1, D-79).
SELECT app.adopt_tables();
--> statement-breakpoint
SELECT app.regrant_browser_reads();
--> statement-breakpoint
ALTER TABLE guest_signups ADD CONSTRAINT guest_signups_bill_fk FOREIGN KEY (org_id, redeemed_bill_id) REFERENCES bills (org_id, id);
ALTER TABLE guest_signups ADD CONSTRAINT guest_signups_redeemed_branch_fk FOREIGN KEY (org_id, redeemed_branch_id) REFERENCES branches (org_id, id);
