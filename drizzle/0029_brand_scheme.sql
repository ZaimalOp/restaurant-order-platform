ALTER TABLE "organizations" ALTER COLUMN "brand_color" SET DEFAULT '#1766d6';--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "accent_color" text DEFAULT '#ffb224' NOT NULL;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "surface" text DEFAULT 'light' NOT NULL;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "staff_theme" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "organizations" ADD CONSTRAINT "organizations_surface_check" CHECK ("organizations"."surface" in ('light', 'warm', 'cool', 'dark'));