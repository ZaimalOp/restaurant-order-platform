CREATE TABLE "guest_signups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"name" text NOT NULL,
	"phone" text NOT NULL,
	"email" text NOT NULL,
	"birthday" date NOT NULL,
	"consent_at" timestamp with time zone NOT NULL,
	"code" text NOT NULL,
	"title_en" text NOT NULL,
	"title_ur" text,
	"reward_paisa" bigint NOT NULL,
	"min_bill_paisa" bigint NOT NULL,
	"valid_from" date NOT NULL,
	"valid_to" date NOT NULL,
	"redeemed_at" timestamp with time zone,
	"redeemed_bill_id" uuid,
	"redeemed_branch_id" uuid,
	"device_hash" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "guest_signups_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "guest_signups_dates_check" CHECK ("guest_signups"."valid_to" >= "guest_signups"."valid_from"),
	CONSTRAINT "guest_signups_reward_check" CHECK ("guest_signups"."reward_paisa" > 0 and "guest_signups"."min_bill_paisa" >= 0)
);
--> statement-breakpoint
ALTER TABLE "bill_adjustments" DROP CONSTRAINT "bill_adjustments_source_check";--> statement-breakpoint
CREATE UNIQUE INDEX "guest_signups_phone_key" ON "guest_signups" USING btree ("org_id","phone");--> statement-breakpoint
CREATE UNIQUE INDEX "guest_signups_code_key" ON "guest_signups" USING btree ("org_id","code");--> statement-breakpoint
CREATE INDEX "guest_signups_branch_idx" ON "guest_signups" USING btree ("org_id","branch_id","created_at");--> statement-breakpoint
ALTER TABLE "bill_adjustments" ADD CONSTRAINT "bill_adjustments_source_check" CHECK ("bill_adjustments"."source" in ('staff', 'loyalty', 'offer'));