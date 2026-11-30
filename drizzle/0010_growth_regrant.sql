-- app.adopt_tables() revokes browser access on every table, so calling it again for new tables (migrations
-- 0004, 0006, 0009) also took away the few reads staff screens need for live updates. Give them back. Any later
-- migration that calls app.adopt_tables() must call app.regrant_browser_reads() right after it (D-17, D-64).
GRANT SELECT ON realtime_signals, organizations, branches, memberships, profiles TO authenticated;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app.regrant_browser_reads() RETURNS void LANGUAGE sql AS $$
  GRANT SELECT ON public.realtime_signals, public.organizations, public.branches, public.memberships, public.profiles TO authenticated;
$$;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.regrant_browser_reads() FROM PUBLIC;
