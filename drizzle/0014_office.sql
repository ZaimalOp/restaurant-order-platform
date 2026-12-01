CREATE TABLE "expense_categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"preset_key" text,
	"name_en" text NOT NULL,
	"name_ur" text,
	"budget_paisa" bigint DEFAULT 0 NOT NULL,
	"sort_order" smallint DEFAULT 0 NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "expense_categories_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "expense_categories_budget_check" CHECK ("expense_categories"."budget_paisa" >= 0)
);
--> statement-breakpoint
CREATE TABLE "expenses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"category_id" uuid NOT NULL,
	"amount_paisa" bigint NOT NULL,
	"spent_on" date NOT NULL,
	"pay_way" text NOT NULL,
	"payee" text,
	"note" text,
	"recurring_id" uuid,
	"voided_at" timestamp with time zone,
	"void_reason" text,
	"actor_id" uuid,
	"idempotency_key" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "expenses_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "expenses_pay_way_check" CHECK ("expenses"."pay_way" in ('cash', 'bank', 'card', 'wallet', 'cheque')),
	CONSTRAINT "expenses_amount_check" CHECK ("expenses"."amount_paisa" > 0)
);
--> statement-breakpoint
CREATE TABLE "recurring_expenses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"category_id" uuid NOT NULL,
	"amount_paisa" bigint NOT NULL,
	"day_of_month" integer NOT NULL,
	"pay_way" text NOT NULL,
	"payee" text,
	"note" text,
	"starts_on" date NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recurring_expenses_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "recurring_expenses_pay_way_check" CHECK ("recurring_expenses"."pay_way" in ('cash', 'bank', 'card', 'wallet', 'cheque')),
	CONSTRAINT "recurring_expenses_amount_check" CHECK ("recurring_expenses"."amount_paisa" > 0),
	CONSTRAINT "recurring_expenses_day_check" CHECK ("recurring_expenses"."day_of_month" between 1 and 28)
);
--> statement-breakpoint
CREATE TABLE "stock_purchases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"supplier_id" uuid,
	"bill_no" text,
	"purchased_on" date NOT NULL,
	"total_paisa" bigint NOT NULL,
	"paid_paisa" bigint DEFAULT 0 NOT NULL,
	"pay_way" text,
	"note" text,
	"actor_id" uuid,
	"idempotency_key" text NOT NULL,
	"voided_at" timestamp with time zone,
	"void_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stock_purchases_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "stock_purchases_amounts_check" CHECK ("stock_purchases"."total_paisa" >= 0 and "stock_purchases"."paid_paisa" >= 0 and "stock_purchases"."paid_paisa" <= "stock_purchases"."total_paisa"),
	CONSTRAINT "stock_purchases_pay_way_check" CHECK ("stock_purchases"."pay_way" is null or "stock_purchases"."pay_way" in ('cash', 'bank', 'card', 'wallet', 'cheque')),
	CONSTRAINT "stock_purchases_supplier_paid_check" CHECK ("stock_purchases"."supplier_id" is not null or "stock_purchases"."paid_paisa" = "stock_purchases"."total_paisa")
);
--> statement-breakpoint
CREATE TABLE "supplier_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"supplier_id" uuid NOT NULL,
	"amount_paisa" bigint NOT NULL,
	"paid_on" date NOT NULL,
	"pay_way" text NOT NULL,
	"note" text,
	"actor_id" uuid,
	"idempotency_key" text NOT NULL,
	"voided_at" timestamp with time zone,
	"void_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "supplier_payments_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "supplier_payments_pay_way_check" CHECK ("supplier_payments"."pay_way" in ('cash', 'bank', 'card', 'wallet', 'cheque')),
	CONSTRAINT "supplier_payments_amount_check" CHECK ("supplier_payments"."amount_paisa" > 0)
);
--> statement-breakpoint
CREATE TABLE "suppliers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"name" text NOT NULL,
	"phone" text,
	"note" text,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "suppliers_org_id_key" UNIQUE("org_id","id")
);
--> statement-breakpoint
ALTER TABLE "stock_items" ADD COLUMN "supplier_id" uuid;--> statement-breakpoint
ALTER TABLE "stock_levels" ADD COLUMN "par_level" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "stock_moves" ADD COLUMN "purchase_id" uuid;--> statement-breakpoint
ALTER TABLE "stock_moves" ADD COLUMN "reason" text;--> statement-breakpoint
CREATE UNIQUE INDEX "expense_categories_preset_key" ON "expense_categories" USING btree ("org_id","preset_key") WHERE "expense_categories"."preset_key" is not null;--> statement-breakpoint
CREATE INDEX "expenses_branch_day_idx" ON "expenses" USING btree ("org_id","branch_id","spent_on");--> statement-breakpoint
CREATE UNIQUE INDEX "expenses_recurring_once_key" ON "expenses" USING btree ("org_id","recurring_id","spent_on") WHERE "expenses"."recurring_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "expenses_idempotency_key" ON "expenses" USING btree ("org_id","idempotency_key") WHERE "expenses"."idempotency_key" is not null;--> statement-breakpoint
CREATE INDEX "recurring_expenses_branch_idx" ON "recurring_expenses" USING btree ("org_id","branch_id");--> statement-breakpoint
CREATE INDEX "stock_purchases_branch_idx" ON "stock_purchases" USING btree ("org_id","branch_id","purchased_on");--> statement-breakpoint
CREATE INDEX "stock_purchases_supplier_idx" ON "stock_purchases" USING btree ("org_id","supplier_id");--> statement-breakpoint
CREATE UNIQUE INDEX "stock_purchases_idempotency_key" ON "stock_purchases" USING btree ("org_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "supplier_payments_supplier_idx" ON "supplier_payments" USING btree ("org_id","supplier_id");--> statement-breakpoint
CREATE INDEX "supplier_payments_branch_idx" ON "supplier_payments" USING btree ("org_id","branch_id","paid_on");--> statement-breakpoint
CREATE UNIQUE INDEX "supplier_payments_idempotency_key" ON "supplier_payments" USING btree ("org_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "suppliers_org_idx" ON "suppliers" USING btree ("org_id","name");--> statement-breakpoint
CREATE INDEX "stock_moves_purchase_idx" ON "stock_moves" USING btree ("org_id","purchase_id");--> statement-breakpoint
ALTER TABLE "stock_moves" ADD CONSTRAINT "stock_moves_reason_check" CHECK ("stock_moves"."reason" is null or "stock_moves"."reason" in ('expired', 'spoiled', 'damaged', 'overcooked', 'staff_meal', 'other'));