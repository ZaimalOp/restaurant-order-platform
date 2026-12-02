-- Password-reset links (D-70): no browser role may read them (row-level security on, no grants), D-64.
SELECT app.adopt_tables();
--> statement-breakpoint
SELECT app.regrant_browser_reads();
