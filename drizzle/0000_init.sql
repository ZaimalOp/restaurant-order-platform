CREATE TABLE "audit_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid,
	"branch_id" uuid,
	"actor_type" text NOT NULL,
	"actor_id" text,
	"actor_name" text,
	"action" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" text,
	"before" jsonb,
	"after" jsonb,
	"reason" text,
	"ip_hash" text,
	"user_agent" text,
	"support_session_id" uuid,
	"via_demo" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "audit_logs_actor_check" CHECK ("audit_logs"."actor_type" in ('staff', 'guest', 'platform', 'system'))
);
--> statement-breakpoint
CREATE TABLE "outbox_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"branch_id" uuid,
	"type" text NOT NULL,
	"payload" jsonb NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"locked_at" timestamp with time zone,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "outbox_events_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "outbox_events_status_check" CHECK ("outbox_events"."status" in ('pending', 'processing', 'done', 'failed', 'dead'))
);
--> statement-breakpoint
CREATE TABLE "outbox_handler_runs" (
	"event_id" uuid NOT NULL,
	"handler_name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "outbox_handler_runs_event_id_handler_name_pk" PRIMARY KEY("event_id","handler_name")
);
--> statement-breakpoint
CREATE TABLE "rate_limit_counters" (
	"key" text NOT NULL,
	"window_start" timestamp with time zone NOT NULL,
	"count" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "rate_limit_counters_key_window_start_pk" PRIMARY KEY("key","window_start")
);
--> statement-breakpoint
CREATE TABLE "realtime_signals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"topic" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "realtime_signals_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "realtime_signals_topic_check" CHECK ("realtime_signals"."topic" in ('orders', 'kitchen', 'service', 'bills', 'payments', 'tables', 'menu', 'config'))
);
--> statement-breakpoint
CREATE TABLE "ai_answer_cache" (
	"org_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"menu_version_id" uuid NOT NULL,
	"locale" text NOT NULL,
	"question_hash" text NOT NULL,
	"answer" jsonb NOT NULL,
	"hits" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_answer_cache_org_id_branch_id_menu_version_id_locale_question_hash_pk" PRIMARY KEY("org_id","branch_id","menu_version_id","locale","question_hash")
);
--> statement-breakpoint
CREATE TABLE "ai_conversations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"session_id" uuid,
	"guest_id" uuid,
	"device_hash" text NOT NULL,
	"locale" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "ai_conversations_org_id_key" UNIQUE("org_id","id")
);
--> statement-breakpoint
CREATE TABLE "ai_faq_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"branch_id" uuid,
	"question_en" text NOT NULL,
	"answer_en" text NOT NULL,
	"question_ur" text,
	"answer_ur" text,
	"tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_faq_entries_org_id_key" UNIQUE("org_id","id")
);
--> statement-breakpoint
CREATE TABLE "ai_feedback" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"message_id" uuid NOT NULL,
	"rating" text NOT NULL,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_feedback_org_id_key" UNIQUE("org_id","id")
);
--> statement-breakpoint
CREATE TABLE "ai_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"conversation_id" uuid NOT NULL,
	"role" text NOT NULL,
	"content" text NOT NULL,
	"tool_calls" jsonb,
	"tokens_in" integer DEFAULT 0 NOT NULL,
	"tokens_out" integer DEFAULT 0 NOT NULL,
	"tier" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_messages_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "ai_messages_role_check" CHECK ("ai_messages"."role" in ('user', 'assistant'))
);
--> statement-breakpoint
CREATE TABLE "ai_usage_daily" (
	"org_id" uuid NOT NULL,
	"date" date NOT NULL,
	"messages" integer DEFAULT 0 NOT NULL,
	"tokens_in" integer DEFAULT 0 NOT NULL,
	"tokens_out" integer DEFAULT 0 NOT NULL,
	"cost_estimate_micros" bigint DEFAULT 0 NOT NULL,
	CONSTRAINT "ai_usage_daily_org_id_date_pk" PRIMARY KEY("org_id","date")
);
--> statement-breakpoint
CREATE TABLE "menu_import_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"status" text DEFAULT 'uploaded' NOT NULL,
	"source_paths" text[] DEFAULT '{}'::text[] NOT NULL,
	"extracted" jsonb,
	"error" text,
	"applied_at" timestamp with time zone,
	"created_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "menu_import_jobs_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "menu_import_jobs_status_check" CHECK ("menu_import_jobs"."status" in ('uploaded', 'extracting', 'review', 'applied', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "branch_daily_metrics" (
	"org_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"business_date" date NOT NULL,
	"orders" integer DEFAULT 0 NOT NULL,
	"qr_orders" integer DEFAULT 0 NOT NULL,
	"staff_orders" integer DEFAULT 0 NOT NULL,
	"gross_paisa" bigint DEFAULT 0 NOT NULL,
	"discount_paisa" bigint DEFAULT 0 NOT NULL,
	"tax_paisa" bigint DEFAULT 0 NOT NULL,
	"net_paisa" bigint DEFAULT 0 NOT NULL,
	"aov_paisa" bigint,
	"aov_qr_paisa" bigint,
	"aov_staff_paisa" bigint,
	"cancellations" integer DEFAULT 0 NOT NULL,
	"timings" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"hourly" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"methods" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"computed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "branch_daily_metrics_branch_id_business_date_pk" PRIMARY KEY("branch_id","business_date")
);
--> statement-breakpoint
CREATE TABLE "item_daily_metrics" (
	"org_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"business_date" date NOT NULL,
	"item_id" uuid NOT NULL,
	"quantity" integer DEFAULT 0 NOT NULL,
	"revenue_paisa" bigint DEFAULT 0 NOT NULL,
	CONSTRAINT "item_daily_metrics_branch_id_business_date_item_id_pk" PRIMARY KEY("branch_id","business_date","item_id")
);
--> statement-breakpoint
CREATE TABLE "bill_adjustments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"bill_id" uuid NOT NULL,
	"type" text NOT NULL,
	"value" bigint NOT NULL,
	"amount_paisa" bigint DEFAULT 0 NOT NULL,
	"reason" text NOT NULL,
	"applied_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bill_adjustments_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "bill_adjustments_type_check" CHECK ("bill_adjustments"."type" in ('discount_percent', 'discount_amount', 'service_charge', 'comp')),
	CONSTRAINT "bill_adjustments_value_check" CHECK ("bill_adjustments"."value" >= 0)
);
--> statement-breakpoint
CREATE TABLE "bill_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"bill_id" uuid NOT NULL,
	"from_status" text,
	"to_status" text NOT NULL,
	"actor_id" uuid,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bill_events_org_id_key" UNIQUE("org_id","id")
);
--> statement-breakpoint
CREATE TABLE "bill_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"bill_id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"order_item_id" uuid NOT NULL,
	"description_en" text NOT NULL,
	"description_ur" text,
	"quantity" integer NOT NULL,
	"unit_price_paisa" bigint NOT NULL,
	"line_total_paisa" bigint NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "bill_lines_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "bill_lines_item_key" UNIQUE("bill_id","order_item_id")
);
--> statement-breakpoint
CREATE TABLE "bills" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"bill_number" integer NOT NULL,
	"business_date" date NOT NULL,
	"status" text DEFAULT 'DRAFT' NOT NULL,
	"mode" text DEFAULT 'internal' NOT NULL,
	"currency" char(3) DEFAULT 'PKR' NOT NULL,
	"subtotal_paisa" bigint DEFAULT 0 NOT NULL,
	"discount_paisa" bigint DEFAULT 0 NOT NULL,
	"service_charge_paisa" bigint DEFAULT 0 NOT NULL,
	"tax_paisa" bigint DEFAULT 0 NOT NULL,
	"rounding_paisa" bigint DEFAULT 0 NOT NULL,
	"total_paisa" bigint DEFAULT 0 NOT NULL,
	"paid_paisa" bigint DEFAULT 0 NOT NULL,
	"tax_profile_id" uuid,
	"tax_basis_method" text,
	"calc_input" jsonb,
	"external_invoice_ref" text,
	"receipt_token" text NOT NULL,
	"issued_at" timestamp with time zone,
	"issued_by" uuid,
	"paid_at" timestamp with time zone,
	"voided_at" timestamp with time zone,
	"void_reason" text,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bills_receipt_token_unique" UNIQUE("receipt_token"),
	CONSTRAINT "bills_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "bills_number_key" UNIQUE("branch_id","business_date","bill_number"),
	CONSTRAINT "bills_status_check" CHECK ("bills"."status" in ('DRAFT', 'ISSUED', 'PARTIALLY_PAID', 'PAID', 'VOIDED')),
	CONSTRAINT "bills_mode_check" CHECK ("bills"."mode" in ('internal', 'companion')),
	CONSTRAINT "bills_amounts_check" CHECK ("bills"."total_paisa" >= 0 and "bills"."paid_paisa" >= 0 and "bills"."discount_paisa" >= 0)
);
--> statement-breakpoint
CREATE TABLE "branch_settings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"config" jsonb NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"is_current" boolean DEFAULT false NOT NULL,
	CONSTRAINT "branch_settings_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "branch_settings_version_key" UNIQUE("branch_id","version")
);
--> statement-breakpoint
CREATE TABLE "org_settings" (
	"org_id" uuid PRIMARY KEY NOT NULL,
	"config" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payment_method_configs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"method_type" text NOT NULL,
	"label_en" text NOT NULL,
	"label_ur" text,
	"details" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"provider_key" text,
	"enabled" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_method_configs_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "payment_method_configs_type_check" CHECK ("payment_method_configs"."method_type" in ('cash', 'card_counter', 'static_qr', 'provider'))
);
--> statement-breakpoint
CREATE TABLE "tax_profiles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"name" text NOT NULL,
	"rules" jsonb NOT NULL,
	"effective_from" timestamp with time zone DEFAULT now() NOT NULL,
	"effective_to" timestamp with time zone,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tax_profiles_org_id_key" UNIQUE("org_id","id")
);
--> statement-breakpoint
CREATE TABLE "dining_areas" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"name_en" text NOT NULL,
	"name_ur" text,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "dining_areas_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "dining_areas_branch_id_key" UNIQUE("branch_id","id")
);
--> statement-breakpoint
CREATE TABLE "table_qr_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"table_id" uuid NOT NULL,
	"token" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "table_qr_tokens_token_unique" UNIQUE("token"),
	CONSTRAINT "table_qr_tokens_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "table_qr_tokens_status_check" CHECK ("table_qr_tokens"."status" in ('active', 'revoked'))
);
--> statement-breakpoint
CREATE TABLE "tables" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"area_id" uuid NOT NULL,
	"label" text NOT NULL,
	"seats" integer DEFAULT 4 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"qr_ordering_paused" boolean DEFAULT false NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tables_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "tables_branch_id_key" UNIQUE("branch_id","id")
);
--> statement-breakpoint
CREATE TABLE "memberships" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"org_id" uuid NOT NULL,
	"branch_id" uuid,
	"role_key" text NOT NULL,
	"username" text,
	"status" text DEFAULT 'active' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "memberships_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "memberships_status_check" CHECK ("memberships"."status" in ('active', 'disabled'))
);
--> statement-breakpoint
CREATE TABLE "org_roles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"key" text NOT NULL,
	"name" text NOT NULL,
	"permissions" text[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "org_roles_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "org_roles_org_key" UNIQUE("org_id","key")
);
--> statement-breakpoint
CREATE TABLE "profiles" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"display_name" text NOT NULL,
	"phone" text,
	"locale" text DEFAULT 'en' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "staff_pins" (
	"user_id" uuid NOT NULL,
	"org_id" uuid NOT NULL,
	"pin_hash" text NOT NULL,
	"failed_attempts" integer DEFAULT 0 NOT NULL,
	"locked_until" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "staff_pins_org_id_user_id_pk" PRIMARY KEY("org_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "support_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"platform_user_id" uuid NOT NULL,
	"org_id" uuid NOT NULL,
	"reason" text NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone,
	CONSTRAINT "support_sessions_org_id_key" UNIQUE("org_id","id")
);
--> statement-breakpoint
CREATE TABLE "kitchen_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"ticket_id" uuid NOT NULL,
	"from_status" text,
	"to_status" text NOT NULL,
	"actor_id" uuid,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "kitchen_events_org_id_key" UNIQUE("org_id","id")
);
--> statement-breakpoint
CREATE TABLE "kitchen_ticket_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"ticket_id" uuid NOT NULL,
	"order_item_id" uuid NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	CONSTRAINT "kitchen_ticket_items_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "kitchen_ticket_items_item_key" UNIQUE("order_item_id"),
	CONSTRAINT "kitchen_ticket_items_status_check" CHECK ("kitchen_ticket_items"."status" in ('pending', 'ready', 'cancelled'))
);
--> statement-breakpoint
CREATE TABLE "kitchen_tickets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"station_id" uuid NOT NULL,
	"status" text DEFAULT 'NEW' NOT NULL,
	"acknowledged_at" timestamp with time zone,
	"started_at" timestamp with time zone,
	"ready_at" timestamp with time zone,
	"handed_off_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"printed_count" integer DEFAULT 0 NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "kitchen_tickets_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "kitchen_tickets_order_station_key" UNIQUE("order_id","station_id"),
	CONSTRAINT "kitchen_tickets_status_check" CHECK ("kitchen_tickets"."status" in ('NEW', 'ACKNOWLEDGED', 'IN_PROGRESS', 'READY', 'HANDED_OFF', 'CANCELLED'))
);
--> statement-breakpoint
CREATE TABLE "branch_item_overrides" (
	"org_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"price_paisa" bigint,
	"variant_prices" jsonb,
	"hidden" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "branch_item_overrides_branch_id_item_id_pk" PRIMARY KEY("branch_id","item_id")
);
--> statement-breakpoint
CREATE TABLE "item_availability" (
	"org_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"is_available" boolean DEFAULT true NOT NULL,
	"unavailable_until" timestamp with time zone,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "item_availability_branch_id_item_id_pk" PRIMARY KEY("branch_id","item_id")
);
--> statement-breakpoint
CREATE TABLE "item_modifier_groups" (
	"org_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"group_id" uuid NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "item_modifier_groups_org_id_item_id_group_id_pk" PRIMARY KEY("org_id","item_id","group_id")
);
--> statement-breakpoint
CREATE TABLE "kitchen_stations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"name" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"print_enabled" boolean DEFAULT false NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "kitchen_stations_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "kitchen_stations_branch_id_key" UNIQUE("branch_id","id")
);
--> statement-breakpoint
CREATE TABLE "menu_categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"branch_id" uuid,
	"name_en" text NOT NULL,
	"name_ur" text,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"schedule" jsonb,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "menu_categories_org_id_key" UNIQUE("org_id","id")
);
--> statement-breakpoint
CREATE TABLE "menu_item_variants" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"name_en" text NOT NULL,
	"name_ur" text,
	"price_paisa" bigint NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"archived_at" timestamp with time zone,
	CONSTRAINT "menu_item_variants_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "menu_item_variants_price_check" CHECK ("menu_item_variants"."price_paisa" >= 0)
);
--> statement-breakpoint
CREATE TABLE "menu_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"branch_id" uuid,
	"category_id" uuid NOT NULL,
	"name_en" text NOT NULL,
	"name_ur" text,
	"description_en" text,
	"description_ur" text,
	"base_price_paisa" bigint NOT NULL,
	"image_path" text,
	"spice_level" smallint,
	"is_vegetarian" boolean,
	"contains_en" text,
	"contains_ur" text,
	"tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"aliases" text[] DEFAULT '{}'::text[] NOT NULL,
	"prep_minutes_estimate" integer,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"urdu_is_draft" boolean DEFAULT false NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "menu_items_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "menu_items_price_check" CHECK ("menu_items"."base_price_paisa" >= 0),
	CONSTRAINT "menu_items_spice_check" CHECK ("menu_items"."spice_level" is null or "menu_items"."spice_level" between 0 and 3)
);
--> statement-breakpoint
CREATE TABLE "menu_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"snapshot" jsonb NOT NULL,
	"published_at" timestamp with time zone DEFAULT now() NOT NULL,
	"published_by" uuid,
	CONSTRAINT "menu_versions_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "menu_versions_branch_id_key" UNIQUE("branch_id","id"),
	CONSTRAINT "menu_versions_version_key" UNIQUE("branch_id","version")
);
--> statement-breakpoint
CREATE TABLE "modifier_groups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"name_en" text NOT NULL,
	"name_ur" text,
	"min_select" integer DEFAULT 0 NOT NULL,
	"max_select" integer DEFAULT 1 NOT NULL,
	"required" boolean DEFAULT false NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "modifier_groups_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "modifier_groups_range_check" CHECK ("modifier_groups"."min_select" >= 0 and "modifier_groups"."max_select" >= 1 and "modifier_groups"."max_select" >= "modifier_groups"."min_select")
);
--> statement-breakpoint
CREATE TABLE "modifier_options" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"group_id" uuid NOT NULL,
	"name_en" text NOT NULL,
	"name_ur" text,
	"price_delta_paisa" bigint DEFAULT 0 NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"archived_at" timestamp with time zone,
	CONSTRAINT "modifier_options_org_id_key" UNIQUE("org_id","id")
);
--> statement-breakpoint
CREATE TABLE "station_routes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"category_id" uuid,
	"item_id" uuid,
	"station_id" uuid NOT NULL,
	CONSTRAINT "station_routes_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "station_routes_target_check" CHECK (("station_routes"."category_id" is null) <> ("station_routes"."item_id" is null))
);
--> statement-breakpoint
CREATE TABLE "notification_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"channel" text NOT NULL,
	"recipient_ref" text NOT NULL,
	"template" text NOT NULL,
	"status" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notification_log_org_id_key" UNIQUE("org_id","id")
);
--> statement-breakpoint
CREATE TABLE "push_subscriptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"endpoint" text NOT NULL,
	"keys" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "push_subscriptions_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "push_subscriptions_endpoint_key" UNIQUE("org_id","endpoint")
);
--> statement-breakpoint
CREATE TABLE "branch_counters" (
	"org_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"business_date" date NOT NULL,
	"last_order_number" integer DEFAULT 0 NOT NULL,
	"last_bill_number" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "branch_counters_branch_id_business_date_pk" PRIMARY KEY("branch_id","business_date")
);
--> statement-breakpoint
CREATE TABLE "order_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"from_status" text,
	"to_status" text NOT NULL,
	"actor_type" text NOT NULL,
	"actor_id" uuid,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "order_events_org_id_key" UNIQUE("org_id","id")
);
--> statement-breakpoint
CREATE TABLE "order_item_modifiers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"order_item_id" uuid NOT NULL,
	"modifier_option_id" uuid NOT NULL,
	"group_name_en" text NOT NULL,
	"option_name_en" text NOT NULL,
	"option_name_ur" text,
	"price_delta_paisa" bigint NOT NULL,
	CONSTRAINT "order_item_modifiers_org_id_key" UNIQUE("org_id","id")
);
--> statement-breakpoint
CREATE TABLE "order_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"menu_item_id" uuid NOT NULL,
	"variant_id" uuid,
	"name_en" text NOT NULL,
	"name_ur" text,
	"variant_name_en" text,
	"variant_name_ur" text,
	"unit_price_paisa" bigint NOT NULL,
	"quantity" integer NOT NULL,
	"note" text,
	"station_id" uuid NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"cancel_reason" text,
	"tax_category" text,
	"sort_order" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "order_items_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "order_items_status_check" CHECK ("order_items"."status" in ('active', 'cancelled')),
	CONSTRAINT "order_items_quantity_check" CHECK ("order_items"."quantity" > 0),
	CONSTRAINT "order_items_price_check" CHECK ("order_items"."unit_price_paisa" >= 0)
);
--> statement-breakpoint
CREATE TABLE "orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"table_id" uuid NOT NULL,
	"order_number" integer NOT NULL,
	"business_date" date NOT NULL,
	"source" text NOT NULL,
	"placed_by_guest_id" uuid,
	"placed_by_user_id" uuid,
	"status" text NOT NULL,
	"menu_version_id" uuid NOT NULL,
	"config_version" integer NOT NULL,
	"idempotency_key" text NOT NULL,
	"items_total_paisa" bigint NOT NULL,
	"guest_note" text,
	"rejection_reason" text,
	"cancel_reason" text,
	"is_wastage" boolean DEFAULT false NOT NULL,
	"is_first" boolean DEFAULT false NOT NULL,
	"submitted_at" timestamp with time zone,
	"accepted_at" timestamp with time zone,
	"preparing_at" timestamp with time zone,
	"ready_at" timestamp with time zone,
	"picked_up_at" timestamp with time zone,
	"served_at" timestamp with time zone,
	"rejected_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "orders_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "orders_branch_id_key" UNIQUE("branch_id","id"),
	CONSTRAINT "orders_session_idempotency_key" UNIQUE("session_id","idempotency_key"),
	CONSTRAINT "orders_number_key" UNIQUE("branch_id","business_date","order_number"),
	CONSTRAINT "orders_status_check" CHECK ("orders"."status" in ('PENDING_APPROVAL', 'SUBMITTED', 'ACCEPTED', 'PREPARING', 'READY', 'PICKED_UP', 'SERVED', 'REJECTED', 'CANCELLED')),
	CONSTRAINT "orders_source_check" CHECK ("orders"."source" in ('guest_qr', 'staff'))
);
--> statement-breakpoint
CREATE TABLE "payment_attempts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"bill_id" uuid NOT NULL,
	"method_type" text NOT NULL,
	"method_config_id" uuid,
	"provider_key" text,
	"amount_paisa" bigint NOT NULL,
	"currency" char(3) DEFAULT 'PKR' NOT NULL,
	"status" text DEFAULT 'CREATED' NOT NULL,
	"guest_claimed_at" timestamp with time zone,
	"guest_reference_text" text,
	"cash_tendered_paisa" bigint,
	"change_paisa" bigint,
	"verified_by" uuid,
	"verified_at" timestamp with time zone,
	"verification_source" text,
	"provider_reference" text,
	"failure_reason" text,
	"idempotency_key" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_attempts_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "payment_attempts_idempotency_key" UNIQUE("bill_id","idempotency_key"),
	CONSTRAINT "payment_attempts_status_check" CHECK ("payment_attempts"."status" in ('CREATED', 'CLAIMED', 'PENDING', 'SUCCEEDED', 'REJECTED', 'FAILED', 'EXPIRED', 'CANCELLED')),
	CONSTRAINT "payment_attempts_method_check" CHECK ("payment_attempts"."method_type" in ('cash', 'card_counter', 'static_qr', 'provider')),
	CONSTRAINT "payment_attempts_amount_check" CHECK ("payment_attempts"."amount_paisa" > 0),
	CONSTRAINT "payment_attempts_verified_check" CHECK ("payment_attempts"."status" <> 'SUCCEEDED' or ("payment_attempts"."verification_source" is not null and "payment_attempts"."verified_at" is not null))
);
--> statement-breakpoint
CREATE TABLE "payment_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"attempt_id" uuid NOT NULL,
	"from_status" text,
	"to_status" text NOT NULL,
	"actor_id" uuid,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_events_org_id_key" UNIQUE("org_id","id")
);
--> statement-breakpoint
CREATE TABLE "payment_webhook_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider_key" text NOT NULL,
	"provider_event_id" text NOT NULL,
	"org_id" uuid,
	"payload" jsonb NOT NULL,
	"signature_valid" boolean NOT NULL,
	"processed_at" timestamp with time zone,
	"result" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_webhook_events_event_key" UNIQUE("provider_key","provider_event_id")
);
--> statement-breakpoint
CREATE TABLE "refunds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"bill_id" uuid NOT NULL,
	"payment_attempt_id" uuid NOT NULL,
	"amount_paisa" bigint NOT NULL,
	"reason" text NOT NULL,
	"status" text DEFAULT 'recorded' NOT NULL,
	"created_by" uuid,
	"provider_reference" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "refunds_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "refunds_status_check" CHECK ("refunds"."status" in ('recorded', 'pending', 'succeeded', 'failed')),
	CONSTRAINT "refunds_amount_check" CHECK ("refunds"."amount_paisa" > 0)
);
--> statement-breakpoint
CREATE TABLE "branches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"address" text,
	"phone" text,
	"timezone" text DEFAULT 'Asia/Karachi' NOT NULL,
	"business_day_starts_at" text DEFAULT '05:00' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"qr_ordering_paused" boolean DEFAULT false NOT NULL,
	"current_menu_version_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "branches_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "branches_org_slug_key" UNIQUE("org_id","slug"),
	CONSTRAINT "branches_status_check" CHECK ("branches"."status" in ('active', 'paused', 'closed'))
);
--> statement-breakpoint
CREATE TABLE "org_subscriptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"plan_id" uuid NOT NULL,
	"status" text DEFAULT 'trial' NOT NULL,
	"overrides" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"current_period_start" timestamp with time zone,
	"current_period_end" timestamp with time zone,
	"notes" text,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "org_subscriptions_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "org_subscriptions_status_check" CHECK ("org_subscriptions"."status" in ('trial', 'active', 'past_due', 'suspended', 'cancelled'))
);
--> statement-breakpoint
CREATE TABLE "organizations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"logo_path" text,
	"brand_color" text DEFAULT '#0b6e6e' NOT NULL,
	"status" text DEFAULT 'trial' NOT NULL,
	"is_demo" boolean DEFAULT false NOT NULL,
	"trial_ends_at" timestamp with time zone,
	"default_locale" text DEFAULT 'en' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "organizations_slug_unique" UNIQUE("slug"),
	CONSTRAINT "organizations_status_check" CHECK ("organizations"."status" in ('trial', 'active', 'past_due', 'suspended', 'cancelled'))
);
--> statement-breakpoint
CREATE TABLE "plans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"entitlements" jsonb NOT NULL,
	"setup_fee_paisa" bigint DEFAULT 0 NOT NULL,
	"monthly_fee_paisa" bigint DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "plans_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "platform_flags" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"scope" text NOT NULL,
	"org_id" uuid,
	"flag_key" text NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"reason" text,
	"set_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "platform_flags_scope_check" CHECK ("platform_flags"."scope" in ('global', 'org'))
);
--> statement-breakpoint
CREATE TABLE "platform_users" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"role" text DEFAULT 'platform_admin' NOT NULL,
	"totp_secret" text,
	"totp_confirmed_at" timestamp with time zone,
	"totp_last_step" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "platform_users_email_unique" UNIQUE("email"),
	CONSTRAINT "platform_users_role_check" CHECK ("platform_users"."role" in ('platform_admin', 'platform_support'))
);
--> statement-breakpoint
CREATE TABLE "subscription_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"amount_paisa" bigint NOT NULL,
	"method" text NOT NULL,
	"reference" text,
	"received_at" timestamp with time zone NOT NULL,
	"recorded_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "subscription_payments_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "subscription_payments_kind_check" CHECK ("subscription_payments"."kind" in ('setup', 'monthly', 'other'))
);
--> statement-breakpoint
CREATE TABLE "service_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"session_id" uuid,
	"table_id" uuid NOT NULL,
	"type" text NOT NULL,
	"note" text,
	"status" text DEFAULT 'open' NOT NULL,
	"created_by_guest_id" uuid,
	"device_hash" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"acknowledged_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "service_requests_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "service_requests_status_check" CHECK ("service_requests"."status" in ('open', 'acknowledged', 'completed', 'cancelled'))
);
--> statement-breakpoint
CREATE TABLE "staff_presence" (
	"org_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"status" text DEFAULT 'off' NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_assigned_at" timestamp with time zone,
	CONSTRAINT "staff_presence_branch_id_user_id_pk" PRIMARY KEY("branch_id","user_id"),
	CONSTRAINT "staff_presence_status_check" CHECK ("staff_presence"."status" in ('on_shift', 'break', 'off'))
);
--> statement-breakpoint
CREATE TABLE "staff_sections" (
	"org_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"area_id" uuid NOT NULL,
	"business_date" date NOT NULL,
	CONSTRAINT "staff_sections_branch_id_business_date_user_id_area_id_pk" PRIMARY KEY("branch_id","business_date","user_id","area_id")
);
--> statement-breakpoint
CREATE TABLE "staff_task_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"task_id" uuid NOT NULL,
	"event" text NOT NULL,
	"actor_id" uuid,
	"detail" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "staff_task_events_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "staff_task_events_event_check" CHECK ("staff_task_events"."event" in ('created', 'assigned', 'accepted', 'started', 'completed', 'cancelled', 'escalated', 'reassigned'))
);
--> statement-breakpoint
CREATE TABLE "staff_tasks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"type" text NOT NULL,
	"ref_type" text NOT NULL,
	"ref_id" uuid NOT NULL,
	"table_id" uuid NOT NULL,
	"priority" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'OPEN' NOT NULL,
	"assigned_to" uuid,
	"assigned_at" timestamp with time zone,
	"accepted_at" timestamp with time zone,
	"started_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"escalation_level" integer DEFAULT 0 NOT NULL,
	"escalated_at" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "staff_tasks_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "staff_tasks_status_check" CHECK ("staff_tasks"."status" in ('OPEN', 'ASSIGNED', 'ACCEPTED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED')),
	CONSTRAINT "staff_tasks_type_check" CHECK ("staff_tasks"."type" in ('serve_order', 'service_request', 'verify_payment', 'approve_visit'))
);
--> statement-breakpoint
CREATE TABLE "guest_feedback" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"rating" smallint NOT NULL,
	"comment" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "guest_feedback_org_id_key" UNIQUE("org_id","id")
);
--> statement-breakpoint
CREATE TABLE "session_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"from_status" text,
	"to_status" text NOT NULL,
	"actor_type" text NOT NULL,
	"actor_id" uuid,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "session_events_org_id_key" UNIQUE("org_id","id")
);
--> statement-breakpoint
CREATE TABLE "session_guests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"device_token_hash" text NOT NULL,
	"locale" text DEFAULT 'en' NOT NULL,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"blocked" boolean DEFAULT false NOT NULL,
	CONSTRAINT "session_guests_org_id_key" UNIQUE("org_id","id")
);
--> statement-breakpoint
CREATE TABLE "table_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"table_id" uuid NOT NULL,
	"status" text NOT NULL,
	"opened_via" text NOT NULL,
	"opened_by_user_id" uuid,
	"approved_by" uuid,
	"approved_at" timestamp with time zone,
	"bill_requested_at" timestamp with time zone,
	"paid_at" timestamp with time zone,
	"closed_at" timestamp with time zone,
	"closed_by" uuid,
	"close_reason" text,
	"config_version" integer NOT NULL,
	"guest_count" integer,
	"notes" text,
	"last_activity_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "table_sessions_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "table_sessions_branch_id_key" UNIQUE("branch_id","id"),
	CONSTRAINT "table_sessions_status_check" CHECK ("table_sessions"."status" in ('PENDING_APPROVAL', 'OPEN', 'BILL_REQUESTED', 'BILL_OPEN', 'PAID', 'CLOSED', 'CANCELLED')),
	CONSTRAINT "table_sessions_opened_via_check" CHECK ("table_sessions"."opened_via" in ('guest', 'staff'))
);
--> statement-breakpoint
CREATE INDEX "audit_logs_org_created_idx" ON "audit_logs" USING btree ("org_id","created_at");--> statement-breakpoint
CREATE INDEX "audit_logs_org_entity_idx" ON "audit_logs" USING btree ("org_id","entity_type","entity_id");--> statement-breakpoint
CREATE INDEX "outbox_events_org_status_idx" ON "outbox_events" USING btree ("org_id","status","next_attempt_at");--> statement-breakpoint
CREATE INDEX "outbox_events_due_idx" ON "outbox_events" USING btree ("status","next_attempt_at");--> statement-breakpoint
CREATE INDEX "rate_limit_window_idx" ON "rate_limit_counters" USING btree ("window_start");--> statement-breakpoint
CREATE INDEX "realtime_signals_branch_idx" ON "realtime_signals" USING btree ("branch_id","created_at");--> statement-breakpoint
CREATE INDEX "ai_conversations_device_idx" ON "ai_conversations" USING btree ("org_id","branch_id","device_hash");--> statement-breakpoint
CREATE INDEX "ai_conversations_expiry_idx" ON "ai_conversations" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "ai_faq_org_idx" ON "ai_faq_entries" USING btree ("org_id","branch_id");--> statement-breakpoint
CREATE INDEX "ai_feedback_message_idx" ON "ai_feedback" USING btree ("org_id","message_id");--> statement-breakpoint
CREATE INDEX "ai_messages_conversation_idx" ON "ai_messages" USING btree ("org_id","conversation_id","created_at");--> statement-breakpoint
CREATE INDEX "menu_import_jobs_branch_idx" ON "menu_import_jobs" USING btree ("org_id","branch_id","created_at");--> statement-breakpoint
CREATE INDEX "branch_daily_metrics_org_idx" ON "branch_daily_metrics" USING btree ("org_id","business_date");--> statement-breakpoint
CREATE INDEX "item_daily_metrics_org_idx" ON "item_daily_metrics" USING btree ("org_id","business_date");--> statement-breakpoint
CREATE INDEX "bill_adjustments_bill_idx" ON "bill_adjustments" USING btree ("org_id","bill_id");--> statement-breakpoint
CREATE INDEX "bill_events_bill_idx" ON "bill_events" USING btree ("org_id","bill_id");--> statement-breakpoint
CREATE INDEX "bill_lines_bill_idx" ON "bill_lines" USING btree ("org_id","bill_id");--> statement-breakpoint
CREATE UNIQUE INDEX "bills_one_live_per_session" ON "bills" USING btree ("session_id") WHERE "bills"."status" <> 'VOIDED';--> statement-breakpoint
CREATE INDEX "bills_branch_status_idx" ON "bills" USING btree ("org_id","branch_id","status");--> statement-breakpoint
CREATE INDEX "bills_branch_date_idx" ON "bills" USING btree ("org_id","branch_id","business_date");--> statement-breakpoint
CREATE UNIQUE INDEX "branch_settings_one_current" ON "branch_settings" USING btree ("branch_id") WHERE "branch_settings"."is_current";--> statement-breakpoint
CREATE INDEX "payment_method_configs_branch_idx" ON "payment_method_configs" USING btree ("org_id","branch_id");--> statement-breakpoint
CREATE INDEX "tax_profiles_branch_idx" ON "tax_profiles" USING btree ("org_id","branch_id");--> statement-breakpoint
CREATE UNIQUE INDEX "table_qr_tokens_one_active" ON "table_qr_tokens" USING btree ("table_id") WHERE "table_qr_tokens"."status" = 'active';--> statement-breakpoint
CREATE INDEX "table_qr_tokens_branch_idx" ON "table_qr_tokens" USING btree ("org_id","branch_id");--> statement-breakpoint
CREATE UNIQUE INDEX "tables_branch_label_key" ON "tables" USING btree ("branch_id",lower("label")) WHERE "tables"."is_active";--> statement-breakpoint
CREATE UNIQUE INDEX "memberships_org_username_key" ON "memberships" USING btree ("org_id",lower("username")) WHERE "memberships"."username" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "memberships_user_scope_key" ON "memberships" USING btree ("org_id","user_id",coalesce("branch_id", '00000000-0000-0000-0000-000000000000'::uuid));--> statement-breakpoint
CREATE INDEX "memberships_user_idx" ON "memberships" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "support_sessions_user_idx" ON "support_sessions" USING btree ("platform_user_id","expires_at");--> statement-breakpoint
CREATE INDEX "kitchen_events_ticket_idx" ON "kitchen_events" USING btree ("org_id","ticket_id");--> statement-breakpoint
CREATE INDEX "kitchen_ticket_items_ticket_idx" ON "kitchen_ticket_items" USING btree ("org_id","ticket_id");--> statement-breakpoint
CREATE INDEX "kitchen_tickets_branch_status_idx" ON "kitchen_tickets" USING btree ("org_id","branch_id","status");--> statement-breakpoint
CREATE INDEX "branch_item_overrides_org_idx" ON "branch_item_overrides" USING btree ("org_id","branch_id");--> statement-breakpoint
CREATE INDEX "item_availability_org_idx" ON "item_availability" USING btree ("org_id","branch_id");--> statement-breakpoint
CREATE UNIQUE INDEX "kitchen_stations_one_default" ON "kitchen_stations" USING btree ("branch_id") WHERE "kitchen_stations"."is_default" and "kitchen_stations"."archived_at" is null;--> statement-breakpoint
CREATE INDEX "menu_categories_org_idx" ON "menu_categories" USING btree ("org_id","sort_order");--> statement-breakpoint
CREATE INDEX "menu_item_variants_item_idx" ON "menu_item_variants" USING btree ("org_id","item_id");--> statement-breakpoint
CREATE INDEX "menu_items_org_category_idx" ON "menu_items" USING btree ("org_id","category_id","sort_order");--> statement-breakpoint
CREATE INDEX "modifier_options_group_idx" ON "modifier_options" USING btree ("org_id","group_id");--> statement-breakpoint
CREATE UNIQUE INDEX "station_routes_category_key" ON "station_routes" USING btree ("branch_id","category_id") WHERE "station_routes"."category_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "station_routes_item_key" ON "station_routes" USING btree ("branch_id","item_id") WHERE "station_routes"."item_id" is not null;--> statement-breakpoint
CREATE INDEX "notification_log_org_idx" ON "notification_log" USING btree ("org_id","created_at");--> statement-breakpoint
CREATE INDEX "push_subscriptions_user_idx" ON "push_subscriptions" USING btree ("org_id","user_id");--> statement-breakpoint
CREATE INDEX "order_events_order_idx" ON "order_events" USING btree ("org_id","order_id");--> statement-breakpoint
CREATE INDEX "order_item_modifiers_item_idx" ON "order_item_modifiers" USING btree ("org_id","order_item_id");--> statement-breakpoint
CREATE INDEX "order_items_order_idx" ON "order_items" USING btree ("org_id","order_id");--> statement-breakpoint
CREATE INDEX "orders_branch_status_idx" ON "orders" USING btree ("org_id","branch_id","status");--> statement-breakpoint
CREATE INDEX "orders_branch_date_idx" ON "orders" USING btree ("org_id","branch_id","business_date");--> statement-breakpoint
CREATE INDEX "orders_session_idx" ON "orders" USING btree ("org_id","session_id");--> statement-breakpoint
CREATE INDEX "payment_attempts_bill_idx" ON "payment_attempts" USING btree ("org_id","bill_id");--> statement-breakpoint
CREATE INDEX "payment_attempts_branch_status_idx" ON "payment_attempts" USING btree ("org_id","branch_id","status");--> statement-breakpoint
CREATE INDEX "payment_attempts_provider_ref_idx" ON "payment_attempts" USING btree ("provider_key","provider_reference");--> statement-breakpoint
CREATE INDEX "payment_events_attempt_idx" ON "payment_events" USING btree ("org_id","attempt_id");--> statement-breakpoint
CREATE INDEX "refunds_bill_idx" ON "refunds" USING btree ("org_id","bill_id");--> statement-breakpoint
CREATE UNIQUE INDEX "org_subscriptions_one_per_org" ON "org_subscriptions" USING btree ("org_id");--> statement-breakpoint
CREATE UNIQUE INDEX "platform_flags_key" ON "platform_flags" USING btree ("scope",coalesce("org_id", '00000000-0000-0000-0000-000000000000'::uuid),"flag_key");--> statement-breakpoint
CREATE INDEX "subscription_payments_org_idx" ON "subscription_payments" USING btree ("org_id","received_at");--> statement-breakpoint
CREATE INDEX "service_requests_branch_idx" ON "service_requests" USING btree ("org_id","branch_id","status");--> statement-breakpoint
CREATE INDEX "service_requests_table_idx" ON "service_requests" USING btree ("org_id","table_id","created_at");--> statement-breakpoint
CREATE INDEX "staff_task_events_task_idx" ON "staff_task_events" USING btree ("org_id","task_id");--> statement-breakpoint
CREATE UNIQUE INDEX "staff_tasks_one_live_per_ref" ON "staff_tasks" USING btree ("type","ref_id") WHERE "staff_tasks"."status" not in ('COMPLETED','CANCELLED');--> statement-breakpoint
CREATE INDEX "staff_tasks_branch_status_idx" ON "staff_tasks" USING btree ("org_id","branch_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "guest_feedback_session_key" ON "guest_feedback" USING btree ("session_id");--> statement-breakpoint
CREATE INDEX "guest_feedback_branch_idx" ON "guest_feedback" USING btree ("org_id","branch_id","created_at");--> statement-breakpoint
CREATE INDEX "session_events_session_idx" ON "session_events" USING btree ("org_id","session_id");--> statement-breakpoint
CREATE UNIQUE INDEX "session_guests_device_key" ON "session_guests" USING btree ("session_id","device_token_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "table_sessions_one_open_per_table" ON "table_sessions" USING btree ("table_id") WHERE "table_sessions"."status" not in ('CLOSED','CANCELLED');--> statement-breakpoint
CREATE INDEX "table_sessions_branch_status_idx" ON "table_sessions" USING btree ("org_id","branch_id","status");