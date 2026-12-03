-- Tenancy for food safety checklists and temperature logs (hard rule 1, D-78).
SELECT app.adopt_tables();
--> statement-breakpoint
SELECT app.regrant_browser_reads();
--> statement-breakpoint
ALTER TABLE temperature_logs ADD CONSTRAINT temperature_logs_unit_fk FOREIGN KEY (org_id, unit_id) REFERENCES safety_units (org_id, id);
