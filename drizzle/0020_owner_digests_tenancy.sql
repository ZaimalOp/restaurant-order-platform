-- Tenancy for the morning summaries log (hard rule 1, D-71, D-64).
SELECT app.adopt_tables();
--> statement-breakpoint
SELECT app.regrant_browser_reads();
