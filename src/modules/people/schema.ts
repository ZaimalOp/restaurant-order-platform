import { check, date, index, integer, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

import { branchId, createdAt, orgId, paisa, pk, tenantKey, ts, updatedAt } from '@/core/db/columns';

/** A person's pay at a branch (D-77): a monthly salary, the way most Lahore restaurants pay. */
export const payRates = pgTable(
  'pay_rates',
  {
    id: pk(),
    orgId: orgId(),
    branchId: branchId(),
    userId: uuid('user_id').notNull(),
    monthlyPaisa: paisa('monthly_paisa').notNull(),
    /** Working days in a month for pro-rating absences (26 by default: one day off a week). */
    workingDays: integer('working_days').notNull().default(26),
    updatedAt: updatedAt(),
    createdAt: createdAt(),
  },
  (t) => [
    tenantKey('pay_rates', t),
    uniqueIndex('pay_rates_person_key').on(t.orgId, t.branchId, t.userId),
    check('pay_rates_amount_check', sql`${t.monthlyPaisa} >= 0`),
    check('pay_rates_days_check', sql`${t.workingDays} between 20 and 31`),
  ],
);

/** One shift: clocked in, and out (null while working). Fixed by a manager when someone forgets. */
export const attendance = pgTable(
  'attendance',
  {
    id: pk(),
    orgId: orgId(),
    branchId: branchId(),
    userId: uuid('user_id').notNull(),
    clockIn: ts('clock_in').notNull(),
    clockOut: ts('clock_out'),
    /** Business day the shift started on. */
    workDate: date('work_date', { mode: 'string' }).notNull(),
    /** Who last changed it, when it was not the person themselves. */
    editedBy: uuid('edited_by'),
    note: text('note'),
    createdAt: createdAt(),
  },
  (t) => [
    tenantKey('attendance', t),
    index('attendance_branch_day_idx').on(t.orgId, t.branchId, t.workDate),
    // One open shift per person per branch: clocking in twice is a no-op.
    uniqueIndex('attendance_open_key').on(t.orgId, t.branchId, t.userId).where(sql`${t.clockOut} is null`),
    check('attendance_order_check', sql`${t.clockOut} is null or ${t.clockOut} > ${t.clockIn}`),
  ],
);

/** Money given against this month's salary, taken off on payday. */
export const payAdvances = pgTable(
  'pay_advances',
  {
    id: pk(),
    orgId: orgId(),
    branchId: branchId(),
    userId: uuid('user_id').notNull(),
    amountPaisa: paisa('amount_paisa').notNull(),
    givenOn: date('given_on', { mode: 'string' }).notNull(),
    note: text('note'),
    /** The payslip it was taken off in; null until then. */
    payslipId: uuid('payslip_id'),
    actorId: uuid('actor_id'),
    createdAt: createdAt(),
  },
  (t) => [
    tenantKey('pay_advances', t),
    index('pay_advances_person_idx').on(t.orgId, t.branchId, t.userId),
    check('pay_advances_amount_check', sql`${t.amountPaisa} > 0`),
  ],
);

/** A month's pay for one person, once. Net = salary for days worked − advances − deductions + bonus. */
export const payslips = pgTable(
  'payslips',
  {
    id: pk(),
    orgId: orgId(),
    branchId: branchId(),
    userId: uuid('user_id').notNull(),
    /** "2026-11". */
    month: text('month').notNull(),
    daysWorked: integer('days_worked').notNull(),
    minutesWorked: integer('minutes_worked').notNull(),
    salaryPaisa: paisa('salary_paisa').notNull(),
    advancesPaisa: paisa('advances_paisa').notNull(),
    deductionPaisa: paisa('deduction_paisa').notNull().default(0),
    bonusPaisa: paisa('bonus_paisa').notNull().default(0),
    netPaisa: paisa('net_paisa').notNull(),
    payWay: text('pay_way').notNull(),
    note: text('note'),
    /** The expense this payment was recorded as (Salaries), so profit includes it. */
    expenseId: uuid('expense_id'),
    actorId: uuid('actor_id'),
    createdAt: createdAt(),
  },
  (t) => [
    tenantKey('payslips', t),
    uniqueIndex('payslips_month_key').on(t.orgId, t.branchId, t.userId, t.month),
    check('payslips_month_check', sql`${t.month} ~ '^[0-9]{4}-[0-9]{2}$'`),
    check('payslips_amounts_check', sql`${t.salaryPaisa} >= 0 and ${t.advancesPaisa} >= 0 and ${t.deductionPaisa} >= 0 and ${t.bonusPaisa} >= 0`),
    check('payslips_pay_way_check', sql`${t.payWay} in ('cash', 'bank', 'card', 'wallet', 'cheque')`),
  ],
);
