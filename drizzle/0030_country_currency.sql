ALTER TABLE "organizations" ADD COLUMN "country" char(2) DEFAULT 'PK' NOT NULL;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "currency" char(3) DEFAULT 'PKR' NOT NULL;--> statement-breakpoint
ALTER TABLE "plans" ADD COLUMN "prices" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "subscription_payments" ADD COLUMN "currency" char(3) DEFAULT 'PKR' NOT NULL;