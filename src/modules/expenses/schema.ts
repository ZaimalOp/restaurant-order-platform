import { boolean, check, date, index, integer, pgTable, smallint, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

import { branchId, createdAt, oneOf, orgId, paisa, pk, tenantKey, ts, updatedAt } from '@/core/db/columns';

import { PAY_WAY_KEYS as PAY_WAYS } from './client';

export { PAY_WAYS };

/** What the restaurant spends money on, for the whole restaurant. The budget is per branch, per month. */
export const expenseCategories = pgTable(
  'expense_categories',
  {
    id: pk(),
    orgId: orgId(),
    /** The preset this row came from, or null for one the owner added. */
    presetKey: text('preset_key'),
    nameEn: text('name_en').notNull(),
    nameUr: text('name_ur'),
    budgetPaisa: paisa('budget_paisa').notNull().default(0),
    sortOrder: smallint('sort_order').notNull().default(0),
    archivedAt: ts('archived_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    tenantKey('expense_categories', t),
    uniqueIndex('expense_categories_preset_key')
      .on(t.orgId, t.presetKey)
      .where(sql`${t.presetKey} is not null`),
    check('expense_categories_budget_check', sql`${t.budgetPaisa} >= 0`),
  ],
);

/** A bill the branch paid: rent, wages, electricity. Never deleted; a mistake is voided with a reason. */
export const expenses = pgTable(
  'expenses',
  {
    id: pk(),
    orgId: orgId(),
    branchId: branchId(),
    categoryId: uuid('category_id').notNull(),
    amountPaisa: paisa('amount_paisa').notNull(),
    spentOn: date('spent_on', { mode: 'string' }).notNull(),
    payWay: text('pay_way').$type<(typeof PAY_WAYS)[number]>().notNull(),
    payee: text('payee'),
    note: text('note'),
    /** Set when the monthly repeat posted this row. */
    recurringId: uuid('recurring_id'),
    /** A photo of the bill, re-encoded, in private storage (D-69). */
    receiptPath: text('receipt_path'),
    voidedAt: ts('voided_at'),
    voidReason: text('void_reason'),
    actorId: uuid('actor_id'),
    idempotencyKey: text('idempotency_key'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    tenantKey('expenses', t),
    index('expenses_branch_day_idx').on(t.orgId, t.branchId, t.spentOn),
    uniqueIndex('expenses_recurring_once_key')
      .on(t.orgId, t.recurringId, t.spentOn)
      .where(sql`${t.recurringId} is not null`),
    uniqueIndex('expenses_idempotency_key')
      .on(t.orgId, t.idempotencyKey)
      .where(sql`${t.idempotencyKey} is not null`),
    oneOf('expenses_pay_way_check', t.payWay, PAY_WAYS),
    check('expenses_amount_check', sql`${t.amountPaisa} > 0`),
  ],
);

/** A bill that comes every month (rent, salaries, internet). The sweeper posts it on its day, once a month. */
export const recurringExpenses = pgTable(
  'recurring_expenses',
  {
    id: pk(),
    orgId: orgId(),
    branchId: branchId(),
    categoryId: uuid('category_id').notNull(),
    amountPaisa: paisa('amount_paisa').notNull(),
    dayOfMonth: integer('day_of_month').notNull(),
    payWay: text('pay_way').$type<(typeof PAY_WAYS)[number]>().notNull(),
    payee: text('payee'),
    note: text('note'),
    /** Nothing is posted for a day before this one. */
    startsOn: date('starts_on', { mode: 'string' }).notNull(),
    active: boolean('active').notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    tenantKey('recurring_expenses', t),
    index('recurring_expenses_branch_idx').on(t.orgId, t.branchId),
    oneOf('recurring_expenses_pay_way_check', t.payWay, PAY_WAYS),
    check('recurring_expenses_amount_check', sql`${t.amountPaisa} > 0`),
    check('recurring_expenses_day_check', sql`${t.dayOfMonth} between 1 and 28`),
  ],
);
