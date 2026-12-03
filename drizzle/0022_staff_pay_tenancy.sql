-- Tenancy for attendance and payroll (hard rule 1, D-77).
SELECT app.adopt_tables();
--> statement-breakpoint
SELECT app.regrant_browser_reads();
--> statement-breakpoint
ALTER TABLE pay_advances ADD CONSTRAINT pay_advances_payslip_fk FOREIGN KEY (org_id, payslip_id) REFERENCES payslips (org_id, id);
ALTER TABLE payslips ADD CONSTRAINT payslips_expense_fk FOREIGN KEY (org_id, expense_id) REFERENCES expenses (org_id, id);
