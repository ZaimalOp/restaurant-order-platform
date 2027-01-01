DROP INDEX "table_sessions_one_open_per_table";--> statement-breakpoint
ALTER TABLE "table_sessions" ADD COLUMN "join_code" text;--> statement-breakpoint
CREATE UNIQUE INDEX "table_sessions_one_open_per_table" ON "table_sessions" USING btree ("table_id") WHERE "table_sessions"."status" not in ('PENDING_APPROVAL','CLOSED','CANCELLED') and "table_sessions"."kind" = 'dine_in';--> statement-breakpoint
ALTER TABLE "table_sessions" ADD CONSTRAINT "table_sessions_join_code_check" CHECK ("table_sessions"."join_code" is null or "table_sessions"."join_code" ~ '^[0-9]{4}$');--> statement-breakpoint
-- Tables that are open right now get a code too, so a friend can still join them.
UPDATE "table_sessions" SET "join_code" = lpad(floor(random() * 10000)::int::text, 4, '0') WHERE "kind" = 'dine_in' AND "status" NOT IN ('CLOSED','CANCELLED');
