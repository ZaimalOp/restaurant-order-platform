DROP INDEX "table_sessions_one_open_per_table";--> statement-breakpoint
ALTER TABLE "tables" ADD COLUMN "kind" text DEFAULT 'dine_in' NOT NULL;--> statement-breakpoint
ALTER TABLE "table_sessions" ADD COLUMN "kind" text DEFAULT 'dine_in' NOT NULL;--> statement-breakpoint
ALTER TABLE "table_sessions" ADD COLUMN "pickup_name" text;--> statement-breakpoint
ALTER TABLE "table_sessions" ADD COLUMN "pickup_at" timestamp with time zone;--> statement-breakpoint
CREATE UNIQUE INDEX "table_sessions_one_open_per_table" ON "table_sessions" USING btree ("table_id") WHERE "table_sessions"."status" not in ('CLOSED','CANCELLED') and "table_sessions"."kind" = 'dine_in';--> statement-breakpoint
ALTER TABLE "tables" ADD CONSTRAINT "tables_kind_check" CHECK ("tables"."kind" in ('dine_in', 'takeaway'));--> statement-breakpoint
ALTER TABLE "table_sessions" ADD CONSTRAINT "table_sessions_kind_check" CHECK ("table_sessions"."kind" in ('dine_in', 'takeaway'));