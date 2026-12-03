import 'server-only';

import { withTx } from '@/core/db';
import { AppError, notFound } from '@/core/errors';
import type { BranchContext } from '@/core/tenant';
import { addExpense, expenseCategoryList } from '@/modules/expenses';
import { netPay, payday, payroll, recordPayslip, type SalaryPayWay } from '@/modules/people';

/**
 * Payday (D-77): the payslip (people) and the Salaries expense (expenses) for one person and one month, so profit
 * includes wages without anyone typing them twice. The expense carries a key made from the person and the month,
 * so a retry after a failure books it once. Amounts come from the server's payroll, never from the browser.
 */
export async function paySalary(
  ctx: BranchContext,
  i: {
    userId: string;
    month: string;
    deductionPaisa: number;
    bonusPaisa: number;
    payWay: SalaryPayWay;
    note?: string | null;
  },
) {
  if (i.month > payday(ctx).slice(0, 7)) throw new AppError('VALIDATION', 'A month in the future cannot be paid');
  const line = (await payroll(ctx, i.month)).find((l) => l.userId === i.userId);
  if (!line) throw notFound('Staff member not found');
  if (line.payslip) throw new AppError('CONFLICT', 'This person was already paid for this month');
  if (line.monthlyPaisa === null) throw new AppError('VALIDATION', 'Set this person’s monthly salary first');
  if (i.deductionPaisa > line.salaryPaisa + i.bonusPaisa)
    throw new AppError('VALIDATION', 'The deduction is more than the salary');
  const net = netPay({ ...line, deductionPaisa: i.deductionPaisa, bonusPaisa: i.bonusPaisa });
  if (net < 0) throw new AppError('VALIDATION', 'Advances are more than this month’s pay; take the rest next month');
  // The cost to the restaurant: the salary earned plus any bonus, less deductions. Advances were part of it.
  const cost = line.salaryPaisa - i.deductionPaisa + i.bonusPaisa;
  let expenseId: string | null = null;
  if (cost > 0) {
    const category = (await expenseCategoryList(ctx)).find((c) => c.presetKey === 'salaries' && !c.archivedAt);
    if (!category) throw new AppError('VALIDATION', 'The Salaries expense category is archived; restore it first');
    expenseId = (
      await addExpense(ctx, {
        categoryId: category.id,
        amountPaisa: cost,
        spentOn: payday(ctx),
        payWay: i.payWay,
        payee: line.name || null,
        note: `Salary ${i.month}${line.advancesPaisa ? ` (advances taken off: ${line.advancesPaisa / 100})` : ''}`,
        idempotencyKey: `payslip:${ctx.branchId}:${i.userId}:${i.month}`,
      })
    ).id;
  }
  return withTx((tx) => recordPayslip(tx, ctx, line, { ...i, expenseId }));
}
