ALTER TABLE "plans" ADD COLUMN "branch_fee_paisa" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "plans" ADD COLUMN "included_branches" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "plans" ADD COLUMN "setup_per_branch" boolean DEFAULT false NOT NULL;