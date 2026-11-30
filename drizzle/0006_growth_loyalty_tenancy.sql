-- Tenancy for the stamp-card tables (hard rule 1, D-59).
SELECT app.adopt_tables();
--> statement-breakpoint
ALTER TABLE loyalty_links ADD CONSTRAINT loyalty_links_session_fk FOREIGN KEY (branch_id, session_id) REFERENCES table_sessions (branch_id, id);
ALTER TABLE loyalty_links ADD CONSTRAINT loyalty_links_member_fk FOREIGN KEY (org_id, member_id) REFERENCES loyalty_members (org_id, id);
ALTER TABLE loyalty_events ADD CONSTRAINT loyalty_events_member_fk FOREIGN KEY (org_id, member_id) REFERENCES loyalty_members (org_id, id);
ALTER TABLE loyalty_events ADD CONSTRAINT loyalty_events_bill_fk FOREIGN KEY (org_id, bill_id) REFERENCES bills (org_id, id);
