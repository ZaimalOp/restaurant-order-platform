import 'server-only';
import { and, asc, desc, eq, gte, isNull, lte, sql } from 'drizzle-orm';

import { writeAudit } from '@/core/audit';
import { db, one, withTx, type Conn, type Tx } from '@/core/db';
import { AppError, notFound } from '@/core/errors';
import { actorId, requireBranch, type BranchContext, type TenantContext } from '@/core/tenant';
import { clock } from '@/core/time';
import { dueDates, PRESET_CATEGORY_KEYS, PRESET_NAMES, type PayWay } from './client';
import { expenseCategories, expenses, recurringExpenses } from './schema';

export type ExpenseRow = typeof expenses.$inferSelect;
export type ExpenseCategoryRow = typeof expenseCategories.$inferSelect;
export type RecurringExpenseRow = typeof recurringExpenses.$inferSelect;

/**
 * Today's date on the branch's wall calendar. Not the business date: a café open past midnight is still on
 * yesterday's business day, but a bill paid at 00:30 is dated today (found by the end-to-end run at 00:50).
 */
const today = (ctx: BranchContext) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: ctx.branch.timezone }).format(clock.now());

// ── Categories ──────────────────────────────────────────────────────────────
/** The restaurant's categories, created from the presets the first time anyone looks (D-68). */
export async function expenseCategoryList(ctx: TenantContext, conn: Conn = db()): Promise<ExpenseCategoryRow[]> {
  const list = () =>
    conn
      .select()
      .from(expenseCategories)
      .where(eq(expenseCategories.orgId, ctx.orgId))
      .orderBy(asc(expenseCategories.sortOrder), asc(expenseCategories.nameEn));
  const rows = await list();
  if (rows.length) return rows;
  await conn
    .insert(expenseCategories)
    .values(
      PRESET_CATEGORY_KEYS.map((key, n) => ({
        orgId: ctx.orgId,
        presetKey: key,
        nameEn: PRESET_NAMES[key][0],
        nameUr: PRESET_NAMES[key][1],
        sortOrder: n,
      })),
    )
    .onConflictDoNothing();
  return list();
}

export async function saveExpenseCategory(
  ctx: TenantContext,
  i: { id?: string; nameEn: string; nameUr?: string | null; budgetPaisa: number },
): Promise<ExpenseCategoryRow> {
  return withTx(async (tx) => {
    const values = { nameEn: i.nameEn, nameUr: i.nameUr || null, budgetPaisa: i.budgetPaisa, updatedAt: clock.now() };
    const row = i.id
      ? one(
          await tx
            .update(expenseCategories)
            .set(values)
            .where(and(eq(expenseCategories.orgId, ctx.orgId), eq(expenseCategories.id, i.id)))
            .returning(),
          'Category not found',
        )
      : (
          await tx
            .insert(expenseCategories)
            .values({ orgId: ctx.orgId, ...values, sortOrder: 100 })
            .returning()
        )[0];
    await writeAudit(tx, ctx, {
      action: i.id ? 'expense.category.update' : 'expense.category.create',
      entityType: 'expense_category',
      entityId: row.id,
      after: values,
    });
    return row;
  });
}

/** Archived categories keep their history; they just stop being offered. */
export async function setExpenseCategoryArchived(ctx: TenantContext, id: string, archived: boolean): Promise<void> {
  await withTx(async (tx) => {
    one(
      await tx
        .update(expenseCategories)
        .set({ archivedAt: archived ? clock.now() : null })
        .where(and(eq(expenseCategories.orgId, ctx.orgId), eq(expenseCategories.id, id)))
        .returning(),
      'Category not found',
    );
    await writeAudit(tx, ctx, {
      action: archived ? 'expense.category.archive' : 'expense.category.restore',
      entityType: 'expense_category',
      entityId: id,
    });
  });
}

async function liveCategory(conn: Conn, ctx: TenantContext, id: string): Promise<ExpenseCategoryRow> {
  return one(
    await conn
      .select()
      .from(expenseCategories)
      .where(
        and(eq(expenseCategories.orgId, ctx.orgId), eq(expenseCategories.id, id), isNull(expenseCategories.archivedAt)),
      ),
    'Category not found',
  );
}

// ── Expenses ────────────────────────────────────────────────────────────────
export interface ExpenseInput {
  categoryId: string;
  amountPaisa: number;
  spentOn: string;
  payWay: PayWay;
  payee?: string | null;
  note?: string | null;
  /** A stored receipt photo (D-69). On an update, undefined keeps the one there, null removes it. */
  receiptPath?: string | null;
}

/** Records one expense. The same idempotency key twice returns the first row (a double tap never pays twice). */
export async function addExpense(
  ctx: TenantContext,
  i: ExpenseInput & { idempotencyKey: string },
): Promise<ExpenseRow> {
  const b = requireBranch(ctx);
  if (i.spentOn > today(b)) throw new AppError('VALIDATION', 'The date cannot be in the future');
  return withTx(async (tx) => {
    const [seen] = await tx
      .select()
      .from(expenses)
      .where(and(eq(expenses.orgId, b.orgId), eq(expenses.idempotencyKey, i.idempotencyKey)));
    if (seen) {
      if (seen.branchId !== b.branchId) throw notFound('Expense not found');
      return seen;
    }
    await liveCategory(tx, ctx, i.categoryId);
    const [row] = await tx
      .insert(expenses)
      .values({
        orgId: b.orgId,
        branchId: b.branchId,
        categoryId: i.categoryId,
        amountPaisa: i.amountPaisa,
        spentOn: i.spentOn,
        payWay: i.payWay,
        payee: i.payee || null,
        note: i.note || null,
        receiptPath: i.receiptPath ?? null,
        actorId: actorId(ctx),
        idempotencyKey: i.idempotencyKey,
      })
      .returning();
    await writeAudit(tx, ctx, {
      action: 'expense.create',
      entityType: 'expense',
      entityId: row.id,
      after: { categoryId: row.categoryId, amountPaisa: row.amountPaisa, spentOn: row.spentOn, payWay: row.payWay },
    });
    return row;
  });
}

/** Corrects an expense. A voided one stays as it was. */
export async function updateExpense(ctx: TenantContext, id: string, i: ExpenseInput): Promise<ExpenseRow> {
  const b = requireBranch(ctx);
  if (i.spentOn > today(b)) throw new AppError('VALIDATION', 'The date cannot be in the future');
  return withTx(async (tx) => {
    const before = one(
      await tx
        .select()
        .from(expenses)
        .where(and(eq(expenses.orgId, b.orgId), eq(expenses.branchId, b.branchId), eq(expenses.id, id)))
        .for('update'),
      'Expense not found',
    );
    if (before.voidedAt) throw new AppError('CONFLICT', 'This expense was voided');
    if (i.categoryId !== before.categoryId) await liveCategory(tx, ctx, i.categoryId);
    const [row] = await tx
      .update(expenses)
      .set({
        categoryId: i.categoryId,
        amountPaisa: i.amountPaisa,
        spentOn: i.spentOn,
        payWay: i.payWay,
        payee: i.payee || null,
        note: i.note || null,
        ...(i.receiptPath !== undefined ? { receiptPath: i.receiptPath } : {}),
        updatedAt: clock.now(),
      })
      .where(and(eq(expenses.orgId, b.orgId), eq(expenses.id, id)))
      .returning();
    await writeAudit(tx, ctx, {
      action: 'expense.update',
      entityType: 'expense',
      entityId: id,
      before: { amountPaisa: before.amountPaisa, spentOn: before.spentOn, categoryId: before.categoryId },
      after: { amountPaisa: row.amountPaisa, spentOn: row.spentOn, categoryId: row.categoryId },
    });
    return row;
  });
}

/** One expense of this branch (for its receipt photo). */
export async function getExpense(ctx: TenantContext, id: string, conn: Conn = db()): Promise<ExpenseRow> {
  const b = requireBranch(ctx);
  return one(
    await conn
      .select()
      .from(expenses)
      .where(and(eq(expenses.orgId, b.orgId), eq(expenses.branchId, b.branchId), eq(expenses.id, id))),
    'Expense not found',
  );
}

export async function voidExpense(ctx: TenantContext, id: string, reason: string): Promise<void> {
  const b = requireBranch(ctx);
  await withTx(async (tx) => {
    const rows = await tx
      .update(expenses)
      .set({ voidedAt: clock.now(), voidReason: reason, updatedAt: clock.now() })
      .where(
        and(
          eq(expenses.orgId, b.orgId),
          eq(expenses.branchId, b.branchId),
          eq(expenses.id, id),
          isNull(expenses.voidedAt),
        ),
      )
      .returning({ id: expenses.id });
    if (!rows.length) throw notFound('Expense not found');
    await writeAudit(tx, ctx, { action: 'expense.void', entityType: 'expense', entityId: id, after: { reason } });
  });
}

/** This branch's expenses between two days, newest first, voided ones included (marked). */
export async function listExpenses(
  ctx: TenantContext,
  from: string,
  to: string,
  conn: Conn = db(),
): Promise<ExpenseRow[]> {
  const b = requireBranch(ctx);
  return conn
    .select()
    .from(expenses)
    .where(
      and(
        eq(expenses.orgId, b.orgId),
        eq(expenses.branchId, b.branchId),
        gte(expenses.spentOn, from),
        lte(expenses.spentOn, to),
      ),
    )
    .orderBy(desc(expenses.spentOn), desc(expenses.createdAt))
    .limit(2000);
}

/** Totals per category between two days (voided expenses left out). */
export async function expenseTotals(
  ctx: TenantContext,
  from: string,
  to: string,
  conn: Conn = db(),
): Promise<Map<string, number>> {
  const b = requireBranch(ctx);
  const rows = await conn
    .select({ id: expenses.categoryId, total: sql<string>`sum(${expenses.amountPaisa})` })
    .from(expenses)
    .where(
      and(
        eq(expenses.orgId, b.orgId),
        eq(expenses.branchId, b.branchId),
        gte(expenses.spentOn, from),
        lte(expenses.spentOn, to),
        isNull(expenses.voidedAt),
      ),
    )
    .groupBy(expenses.categoryId);
  return new Map(rows.map((r) => [r.id, Number(r.total)]));
}

// ── Monthly bills ───────────────────────────────────────────────────────────
export async function listRecurring(ctx: TenantContext, conn: Conn = db()): Promise<RecurringExpenseRow[]> {
  const b = requireBranch(ctx);
  return conn
    .select()
    .from(recurringExpenses)
    .where(and(eq(recurringExpenses.orgId, b.orgId), eq(recurringExpenses.branchId, b.branchId)))
    .orderBy(asc(recurringExpenses.dayOfMonth));
}

export async function saveRecurring(
  ctx: TenantContext,
  i: {
    id?: string;
    categoryId: string;
    amountPaisa: number;
    dayOfMonth: number;
    payWay: PayWay;
    payee?: string | null;
    note?: string | null;
    startsOn: string;
    active: boolean;
  },
): Promise<RecurringExpenseRow> {
  const b = requireBranch(ctx);
  return withTx(async (tx) => {
    await liveCategory(tx, ctx, i.categoryId);
    const values = {
      categoryId: i.categoryId,
      amountPaisa: i.amountPaisa,
      dayOfMonth: i.dayOfMonth,
      payWay: i.payWay,
      payee: i.payee || null,
      note: i.note || null,
      startsOn: i.startsOn,
      active: i.active,
      updatedAt: clock.now(),
    };
    const row = i.id
      ? one(
          await tx
            .update(recurringExpenses)
            .set(values)
            .where(
              and(
                eq(recurringExpenses.orgId, b.orgId),
                eq(recurringExpenses.branchId, b.branchId),
                eq(recurringExpenses.id, i.id),
              ),
            )
            .returning(),
          'Monthly bill not found',
        )
      : (
          await tx
            .insert(recurringExpenses)
            .values({ orgId: b.orgId, branchId: b.branchId, ...values })
            .returning()
        )[0];
    await writeAudit(tx, ctx, {
      action: i.id ? 'expense.recurring.update' : 'expense.recurring.create',
      entityType: 'recurring_expense',
      entityId: row.id,
      after: values,
    });
    return row;
  });
}

/** Posts every monthly bill that is due and not posted yet. Safe to run any number of times. */
export async function postDueRecurring(ctx: BranchContext, tx?: Tx): Promise<number> {
  const run = async (t: Tx) => {
    const date = today(ctx);
    let posted = 0;
    for (const r of await listRecurring(ctx, t)) {
      if (!r.active) continue;
      for (const day of dueDates(r, date)) {
        const [row] = await t
          .insert(expenses)
          .values({
            orgId: ctx.orgId,
            branchId: ctx.branchId,
            categoryId: r.categoryId,
            amountPaisa: r.amountPaisa,
            spentOn: day,
            payWay: r.payWay,
            payee: r.payee,
            note: r.note,
            recurringId: r.id,
            actorId: null,
          })
          .onConflictDoNothing()
          .returning({ id: expenses.id });
        if (row) posted++;
      }
    }
    return posted;
  };
  return tx ? run(tx) : withTx(run);
}

/** Branches with an active monthly bill, for the sweeper. */
export async function branchesWithRecurring(): Promise<{ orgId: string; branchId: string }[]> {
  return db()
    .selectDistinct({ orgId: recurringExpenses.orgId, branchId: recurringExpenses.branchId })
    .from(recurringExpenses)
    .where(eq(recurringExpenses.active, true));
}
