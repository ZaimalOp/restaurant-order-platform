CREATE TABLE "attendance" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"clock_in" timestamp with time zone NOT NULL,
	"clock_out" timestamp with time zone,
	"work_date" date NOT NULL,
	"edited_by" uuid,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "attendance_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "attendance_order_check" CHECK ("attendance"."clock_out" is null or "attendance"."clock_out" > "attendance"."clock_in")
);
--> statement-breakpoint
CREATE TABLE "pay_advances" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"amount_paisa" bigint NOT NULL,
	"given_on" date NOT NULL,
	"note" text,
	"payslip_id" uuid,
	"actor_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pay_advances_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "pay_advances_amount_check" CHECK ("pay_advances"."amount_paisa" > 0)
);
--> statement-breakpoint
CREATE TABLE "pay_rates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"monthly_paisa" bigint NOT NULL,
	"working_days" integer DEFAULT 26 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pay_rates_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "pay_rates_amount_check" CHECK ("pay_rates"."monthly_paisa" >= 0),
	CONSTRAINT "pay_rates_days_check" CHECK ("pay_rates"."working_days" between 20 and 31)
);
--> statement-breakpoint
CREATE TABLE "payslips" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"month" text NOT NULL,
	"days_worked" integer NOT NULL,
	"minutes_worked" integer NOT NULL,
	"salary_paisa" bigint NOT NULL,
	"advances_paisa" bigint NOT NULL,
	"deduction_paisa" bigint DEFAULT 0 NOT NULL,
	"bonus_paisa" bigint DEFAULT 0 NOT NULL,
	"net_paisa" bigint NOT NULL,
	"pay_way" text NOT NULL,
	"note" text,
	"expense_id" uuid,
	"actor_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payslips_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "payslips_month_check" CHECK ("payslips"."month" ~ '^[0-9]{4}-[0-9]{2}$'),
	CONSTRAINT "payslips_amounts_check" CHECK ("payslips"."salary_paisa" >= 0 and "payslips"."advances_paisa" >= 0 and "payslips"."deduction_paisa" >= 0 and "payslips"."bonus_paisa" >= 0),
	CONSTRAINT "payslips_pay_way_check" CHECK ("payslips"."pay_way" in ('cash', 'bank', 'card', 'wallet', 'cheque'))
);
--> statement-breakpoint
CREATE INDEX "attendance_branch_day_idx" ON "attendance" USING btree ("org_id","branch_id","work_date");--> statement-breakpoint
CREATE UNIQUE INDEX "attendance_open_key" ON "attendance" USING btree ("org_id","branch_id","user_id") WHERE "attendance"."clock_out" is null;--> statement-breakpoint
CREATE INDEX "pay_advances_person_idx" ON "pay_advances" USING btree ("org_id","branch_id","user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "pay_rates_person_key" ON "pay_rates" USING btree ("org_id","branch_id","user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "payslips_month_key" ON "payslips" USING btree ("org_id","branch_id","user_id","month");