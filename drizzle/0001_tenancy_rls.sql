-- Tenancy: composite foreign keys, RLS, helper functions, append-only audit, realtime publication.
-- Custom SQL that Drizzle Kit cannot express. Masterplan §3.2, §7.1, hard rule 1.

CREATE SCHEMA IF NOT EXISTS app;
--> statement-breakpoint

-- ── Access helpers ────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION app.has_org_access(p_org uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.memberships m
    WHERE m.org_id = p_org AND m.user_id = (SELECT auth.uid()) AND m.status = 'active');
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app.has_branch_access(p_branch uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.branches b
    JOIN public.memberships m ON m.org_id = b.org_id AND (m.branch_id IS NULL OR m.branch_id = b.id)
    WHERE b.id = p_branch AND m.user_id = (SELECT auth.uid()) AND m.status = 'active');
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app.has_permission(p_branch uuid, p_permission text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.branches b
    JOIN public.memberships m ON m.org_id = b.org_id AND (m.branch_id IS NULL OR m.branch_id = b.id)
    JOIN public.org_roles r ON r.org_id = m.org_id AND r.key = m.role_key
    WHERE b.id = p_branch AND m.user_id = (SELECT auth.uid()) AND m.status = 'active'
      AND p_permission = ANY (r.permissions));
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app.touch_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at := now(); RETURN NEW; END $$;
--> statement-breakpoint

-- ── Adopt: what every table in `public` gets. Call it again for tables added later. ──
CREATE OR REPLACE FUNCTION app.adopt_tables() RETURNS void LANGUAGE plpgsql AS $$
DECLARE t record;
BEGIN
  FOR t IN SELECT c.oid, c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
           WHERE n.nspname = 'public' AND c.relkind = 'r' LOOP
    -- RLS on, and no access at all for browser roles unless a policy below grants it (D-17).
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.relname);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t.relname);

    -- Tenant root: deleting an org removes its rows and nobody else's.
    IF t.relname NOT IN ('organizations', 'audit_logs')
       AND EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = t.oid AND attname = 'org_id' AND NOT attisdropped)
       AND NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = t.oid AND conname = t.relname || '_org_fk') THEN
      EXECUTE format('ALTER TABLE public.%I ADD CONSTRAINT %I FOREIGN KEY (org_id) REFERENCES public.organizations (id) ON DELETE CASCADE', t.relname, t.relname || '_org_fk');
    END IF;

    -- Branch must belong to the same org.
    IF t.relname NOT IN ('branches', 'audit_logs')
       AND EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = t.oid AND attname = 'org_id' AND NOT attisdropped)
       AND EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = t.oid AND attname = 'branch_id' AND NOT attisdropped)
       AND NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = t.oid AND conname = t.relname || '_branch_fk') THEN
      EXECUTE format('ALTER TABLE public.%I ADD CONSTRAINT %I FOREIGN KEY (org_id, branch_id) REFERENCES public.branches (org_id, id)', t.relname, t.relname || '_branch_fk');
    END IF;

    IF EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = t.oid AND attname = 'updated_at' AND NOT attisdropped) THEN
      EXECUTE format('DROP TRIGGER IF EXISTS touch_updated_at ON public.%I', t.relname);
      EXECUTE format('CREATE TRIGGER touch_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at()', t.relname);
    END IF;
  END LOOP;
END $$;
--> statement-breakpoint
SELECT app.adopt_tables();
--> statement-breakpoint

-- ── Composite tenant foreign keys ─────────────────────────────────────────────
-- Every one carries org_id (or branch_id), so the database itself rejects a row that
-- points at another restaurant's or another branch's data.
ALTER TABLE outbox_handler_runs ADD CONSTRAINT outbox_handler_runs_event_fk FOREIGN KEY (event_id) REFERENCES outbox_events (id) ON DELETE CASCADE;
ALTER TABLE org_subscriptions ADD CONSTRAINT org_subscriptions_plan_fk FOREIGN KEY (plan_id) REFERENCES plans (id);
ALTER TABLE branches ADD CONSTRAINT branches_menu_version_fk FOREIGN KEY (id, current_menu_version_id) REFERENCES menu_versions (branch_id, id);
ALTER TABLE memberships ADD CONSTRAINT memberships_role_fk FOREIGN KEY (org_id, role_key) REFERENCES org_roles (org_id, key);

ALTER TABLE menu_items ADD CONSTRAINT menu_items_category_fk FOREIGN KEY (org_id, category_id) REFERENCES menu_categories (org_id, id);
ALTER TABLE menu_item_variants ADD CONSTRAINT menu_item_variants_item_fk FOREIGN KEY (org_id, item_id) REFERENCES menu_items (org_id, id);
ALTER TABLE modifier_options ADD CONSTRAINT modifier_options_group_fk FOREIGN KEY (org_id, group_id) REFERENCES modifier_groups (org_id, id);
ALTER TABLE item_modifier_groups ADD CONSTRAINT item_modifier_groups_item_fk FOREIGN KEY (org_id, item_id) REFERENCES menu_items (org_id, id);
ALTER TABLE item_modifier_groups ADD CONSTRAINT item_modifier_groups_group_fk FOREIGN KEY (org_id, group_id) REFERENCES modifier_groups (org_id, id);
ALTER TABLE branch_item_overrides ADD CONSTRAINT branch_item_overrides_item_fk FOREIGN KEY (org_id, item_id) REFERENCES menu_items (org_id, id);
ALTER TABLE item_availability ADD CONSTRAINT item_availability_item_fk FOREIGN KEY (org_id, item_id) REFERENCES menu_items (org_id, id);
ALTER TABLE station_routes ADD CONSTRAINT station_routes_category_fk FOREIGN KEY (org_id, category_id) REFERENCES menu_categories (org_id, id);
ALTER TABLE station_routes ADD CONSTRAINT station_routes_item_fk FOREIGN KEY (org_id, item_id) REFERENCES menu_items (org_id, id);
ALTER TABLE station_routes ADD CONSTRAINT station_routes_station_fk FOREIGN KEY (branch_id, station_id) REFERENCES kitchen_stations (branch_id, id);

ALTER TABLE tables ADD CONSTRAINT tables_area_fk FOREIGN KEY (branch_id, area_id) REFERENCES dining_areas (branch_id, id);
ALTER TABLE table_qr_tokens ADD CONSTRAINT table_qr_tokens_table_fk FOREIGN KEY (branch_id, table_id) REFERENCES tables (branch_id, id);

ALTER TABLE table_sessions ADD CONSTRAINT table_sessions_table_fk FOREIGN KEY (branch_id, table_id) REFERENCES tables (branch_id, id);
ALTER TABLE session_guests ADD CONSTRAINT session_guests_session_fk FOREIGN KEY (org_id, session_id) REFERENCES table_sessions (org_id, id);
ALTER TABLE session_events ADD CONSTRAINT session_events_session_fk FOREIGN KEY (org_id, session_id) REFERENCES table_sessions (org_id, id);
ALTER TABLE guest_feedback ADD CONSTRAINT guest_feedback_session_fk FOREIGN KEY (branch_id, session_id) REFERENCES table_sessions (branch_id, id);

ALTER TABLE orders ADD CONSTRAINT orders_session_fk FOREIGN KEY (branch_id, session_id) REFERENCES table_sessions (branch_id, id);
ALTER TABLE orders ADD CONSTRAINT orders_table_fk FOREIGN KEY (branch_id, table_id) REFERENCES tables (branch_id, id);
ALTER TABLE orders ADD CONSTRAINT orders_menu_version_fk FOREIGN KEY (branch_id, menu_version_id) REFERENCES menu_versions (branch_id, id);
ALTER TABLE orders ADD CONSTRAINT orders_guest_fk FOREIGN KEY (org_id, placed_by_guest_id) REFERENCES session_guests (org_id, id);
ALTER TABLE order_items ADD CONSTRAINT order_items_order_fk FOREIGN KEY (org_id, order_id) REFERENCES orders (org_id, id);
ALTER TABLE order_items ADD CONSTRAINT order_items_menu_item_fk FOREIGN KEY (org_id, menu_item_id) REFERENCES menu_items (org_id, id);
ALTER TABLE order_items ADD CONSTRAINT order_items_station_fk FOREIGN KEY (org_id, station_id) REFERENCES kitchen_stations (org_id, id);
ALTER TABLE order_item_modifiers ADD CONSTRAINT order_item_modifiers_item_fk FOREIGN KEY (org_id, order_item_id) REFERENCES order_items (org_id, id);
ALTER TABLE order_item_modifiers ADD CONSTRAINT order_item_modifiers_option_fk FOREIGN KEY (org_id, modifier_option_id) REFERENCES modifier_options (org_id, id);
ALTER TABLE order_events ADD CONSTRAINT order_events_order_fk FOREIGN KEY (org_id, order_id) REFERENCES orders (org_id, id);

ALTER TABLE kitchen_tickets ADD CONSTRAINT kitchen_tickets_order_fk FOREIGN KEY (branch_id, order_id) REFERENCES orders (branch_id, id);
ALTER TABLE kitchen_tickets ADD CONSTRAINT kitchen_tickets_station_fk FOREIGN KEY (branch_id, station_id) REFERENCES kitchen_stations (branch_id, id);
ALTER TABLE kitchen_ticket_items ADD CONSTRAINT kitchen_ticket_items_ticket_fk FOREIGN KEY (org_id, ticket_id) REFERENCES kitchen_tickets (org_id, id);
ALTER TABLE kitchen_ticket_items ADD CONSTRAINT kitchen_ticket_items_item_fk FOREIGN KEY (org_id, order_item_id) REFERENCES order_items (org_id, id);
ALTER TABLE kitchen_events ADD CONSTRAINT kitchen_events_ticket_fk FOREIGN KEY (org_id, ticket_id) REFERENCES kitchen_tickets (org_id, id);

ALTER TABLE staff_sections ADD CONSTRAINT staff_sections_area_fk FOREIGN KEY (branch_id, area_id) REFERENCES dining_areas (branch_id, id);
ALTER TABLE service_requests ADD CONSTRAINT service_requests_session_fk FOREIGN KEY (branch_id, session_id) REFERENCES table_sessions (branch_id, id);
ALTER TABLE service_requests ADD CONSTRAINT service_requests_table_fk FOREIGN KEY (branch_id, table_id) REFERENCES tables (branch_id, id);
ALTER TABLE staff_tasks ADD CONSTRAINT staff_tasks_table_fk FOREIGN KEY (branch_id, table_id) REFERENCES tables (branch_id, id);
ALTER TABLE staff_task_events ADD CONSTRAINT staff_task_events_task_fk FOREIGN KEY (org_id, task_id) REFERENCES staff_tasks (org_id, id);

ALTER TABLE bills ADD CONSTRAINT bills_session_fk FOREIGN KEY (branch_id, session_id) REFERENCES table_sessions (branch_id, id);
ALTER TABLE bills ADD CONSTRAINT bills_tax_profile_fk FOREIGN KEY (org_id, tax_profile_id) REFERENCES tax_profiles (org_id, id);
ALTER TABLE bill_lines ADD CONSTRAINT bill_lines_bill_fk FOREIGN KEY (org_id, bill_id) REFERENCES bills (org_id, id);
ALTER TABLE bill_lines ADD CONSTRAINT bill_lines_order_fk FOREIGN KEY (org_id, order_id) REFERENCES orders (org_id, id);
ALTER TABLE bill_lines ADD CONSTRAINT bill_lines_item_fk FOREIGN KEY (org_id, order_item_id) REFERENCES order_items (org_id, id);
ALTER TABLE bill_adjustments ADD CONSTRAINT bill_adjustments_bill_fk FOREIGN KEY (org_id, bill_id) REFERENCES bills (org_id, id);
ALTER TABLE bill_events ADD CONSTRAINT bill_events_bill_fk FOREIGN KEY (org_id, bill_id) REFERENCES bills (org_id, id);

ALTER TABLE payment_attempts ADD CONSTRAINT payment_attempts_bill_fk FOREIGN KEY (org_id, bill_id) REFERENCES bills (org_id, id);
ALTER TABLE payment_attempts ADD CONSTRAINT payment_attempts_method_fk FOREIGN KEY (org_id, method_config_id) REFERENCES payment_method_configs (org_id, id);
ALTER TABLE payment_events ADD CONSTRAINT payment_events_attempt_fk FOREIGN KEY (org_id, attempt_id) REFERENCES payment_attempts (org_id, id);
ALTER TABLE refunds ADD CONSTRAINT refunds_bill_fk FOREIGN KEY (org_id, bill_id) REFERENCES bills (org_id, id);
ALTER TABLE refunds ADD CONSTRAINT refunds_attempt_fk FOREIGN KEY (org_id, payment_attempt_id) REFERENCES payment_attempts (org_id, id);

ALTER TABLE ai_conversations ADD CONSTRAINT ai_conversations_session_fk FOREIGN KEY (branch_id, session_id) REFERENCES table_sessions (branch_id, id);
ALTER TABLE ai_messages ADD CONSTRAINT ai_messages_conversation_fk FOREIGN KEY (org_id, conversation_id) REFERENCES ai_conversations (org_id, id);
ALTER TABLE ai_answer_cache ADD CONSTRAINT ai_answer_cache_version_fk FOREIGN KEY (branch_id, menu_version_id) REFERENCES menu_versions (branch_id, id);
ALTER TABLE ai_feedback ADD CONSTRAINT ai_feedback_message_fk FOREIGN KEY (org_id, message_id) REFERENCES ai_messages (org_id, id);
ALTER TABLE item_daily_metrics ADD CONSTRAINT item_daily_metrics_item_fk FOREIGN KEY (org_id, item_id) REFERENCES menu_items (org_id, id);
--> statement-breakpoint

-- ── The only rows a browser session may read directly ─────────────────────────
GRANT USAGE ON SCHEMA app TO authenticated;
GRANT EXECUTE ON FUNCTION app.has_org_access(uuid), app.has_branch_access(uuid), app.has_permission(uuid, text) TO authenticated;
REVOKE EXECUTE ON FUNCTION app.adopt_tables() FROM PUBLIC;
GRANT SELECT ON realtime_signals, organizations, branches, memberships, profiles TO authenticated;
CREATE POLICY realtime_signals_read ON realtime_signals FOR SELECT TO authenticated USING (app.has_branch_access(branch_id));
CREATE POLICY organizations_read ON organizations FOR SELECT TO authenticated USING (app.has_org_access(id));
CREATE POLICY branches_read ON branches FOR SELECT TO authenticated USING (app.has_branch_access(id));
CREATE POLICY memberships_read_own ON memberships FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
CREATE POLICY profiles_read_own ON profiles FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
--> statement-breakpoint

-- ── Realtime ──────────────────────────────────────────────────────────────────
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename = 'realtime_signals') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.realtime_signals;
  END IF;
END $$;
--> statement-breakpoint

-- ── Append-only audit and demo safety (hard rule 11, D-21) ────────────────────
CREATE OR REPLACE FUNCTION app.audit_is_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND OLD.org_id IS NOT NULL
     AND coalesce(current_setting('app.allow_wipe', true), '') = OLD.org_id::text THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'audit_logs is append-only';
END $$;
--> statement-breakpoint
CREATE TRIGGER audit_append_only BEFORE UPDATE OR DELETE ON audit_logs FOR EACH ROW EXECUTE FUNCTION app.audit_is_append_only();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app.is_demo_is_fixed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.is_demo IS DISTINCT FROM OLD.is_demo THEN RAISE EXCEPTION 'is_demo cannot be changed after creation'; END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER is_demo_fixed BEFORE UPDATE ON organizations FOR EACH ROW EXECUTE FUNCTION app.is_demo_is_fixed();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app.wipe_demo_org(p_org uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.organizations WHERE id = p_org AND is_demo) THEN
    RAISE EXCEPTION 'REFUSED: % is not a demo restaurant', p_org;
  END IF;
  PERFORM set_config('app.allow_wipe', p_org::text, true);
  DELETE FROM public.audit_logs WHERE org_id = p_org;
  UPDATE public.branches SET current_menu_version_id = NULL WHERE org_id = p_org;
  DELETE FROM public.organizations WHERE id = p_org;
  PERFORM set_config('app.allow_wipe', '', true);
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app.delete_cancelled_org(p_org uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.organizations WHERE id = p_org AND status = 'cancelled') THEN
    RAISE EXCEPTION 'REFUSED: % is not cancelled', p_org;
  END IF;
  PERFORM set_config('app.allow_wipe', p_org::text, true);
  DELETE FROM public.audit_logs WHERE org_id = p_org;
  UPDATE public.branches SET current_menu_version_id = NULL WHERE org_id = p_org;
  DELETE FROM public.organizations WHERE id = p_org;
  PERFORM set_config('app.allow_wipe', '', true);
END $$;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.wipe_demo_org(uuid), app.delete_cancelled_org(uuid) FROM PUBLIC;
