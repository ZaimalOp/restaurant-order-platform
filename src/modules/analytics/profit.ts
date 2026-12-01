import 'server-only';
import { sql } from 'drizzle-orm';

import { db, type Conn } from '@/core/db';
import type { BranchContext } from '@/core/tenant';
import { addDays, hhmmToMinutes } from '@/core/time';
import { expenseCategoryList } from '@/modules/expenses';
import { supplierBalances } from '@/modules/inventory';

const num = (v: unknown) => Number(v ?? 0) || 0;

/** Days from one date to another, both included. */
const span = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;

/**
 * The money side of a date range (D-68), read-only like the rest of analytics:
 * - sales are what guests paid on paid bills, without the sales tax collected (tax is owed, not earned);
 * - stock used is what ingredients cost: used in sales (minus returns), thrown away, and missing at a count
 *   (found stock counts back), so it is right even where a recipe is missing, once the kitchen counts;
 * - expenses are the bills the branch paid (voided ones left out).
 * Net profit = sales − stock used − expenses. Buying stock is not a cost until the stock is used.
 */
async function totalsFor(ctx: BranchContext, fromDate: string, toDate: string, conn: Conn) {
  const o = ctx.orgId;
  const b = ctx.branchId;
  const shift = hhmmToMinutes(ctx.branch.businessDayStartsAt);
  const day = sql`((m.created_at at time zone ${ctx.branch.timezone}) - make_interval(mins => ${shift}))::date`;
  const [bills, moves, spend, cashOut] = await Promise.all([
    conn.execute<{ d: string; sales: string; tax: string; n: number }>(sql`
      select business_date::text as d, sum(total_paisa - tax_paisa) as sales, sum(tax_paisa) as tax, count(*)::int as n from bills
      where org_id = ${o} and branch_id = ${b} and status = 'PAID' and business_date between ${fromDate}::date and ${toDate}::date group by 1`),
    conn.execute<{ d: string; sale: string; waste: string; loss: string; gain: string; bought: string }>(sql`
      select ${day}::text as d,
        sum(case when m.kind = 'sale' then m.cost_paisa when m.kind in ('sale_undo', 'item_undo') then -m.cost_paisa else 0 end) as sale,
        sum(case when m.kind = 'waste' then m.cost_paisa else 0 end) as waste,
        sum(case when m.kind = 'count' and m.quantity < 0 then m.cost_paisa else 0 end) as loss,
        sum(case when m.kind = 'count' and m.quantity > 0 then m.cost_paisa else 0 end) as gain,
        sum(case when m.kind = 'receive' then sign(m.quantity) * m.cost_paisa else 0 end) as bought
      from stock_moves m where m.org_id = ${o} and m.branch_id = ${b} and ${day} between ${fromDate}::date and ${toDate}::date group by 1`),
    conn.execute<{ d: string; c: string; total: string }>(sql`
      select spent_on::text as d, category_id as c, sum(amount_paisa) as total from expenses
      where org_id = ${o} and branch_id = ${b} and voided_at is null and spent_on between ${fromDate}::date and ${toDate}::date group by 1, 2`),
    conn.execute<{ paid: string; upfront: string }>(sql`
      select (select coalesce(sum(amount_paisa), 0) from supplier_payments where org_id = ${o} and branch_id = ${b} and voided_at is null and paid_on between ${fromDate}::date and ${toDate}::date) as paid,
             (select coalesce(sum(paid_paisa), 0) from stock_purchases where org_id = ${o} and branch_id = ${b} and voided_at is null and purchased_on between ${fromDate}::date and ${toDate}::date) as upfront`),
  ]);
  const sales = bills.reduce((s, r) => s + num(r.sales), 0);
  const saleUse = moves.reduce((s, r) => s + num(r.sale), 0);
  const waste = moves.reduce((s, r) => s + num(r.waste), 0);
  const countLoss = moves.reduce((s, r) => s + num(r.loss), 0) - moves.reduce((s, r) => s + num(r.gain), 0);
  const stockUsed = saleUse + waste + countLoss;
  const expenses = spend.reduce((s, r) => s + num(r.total), 0);
  return {
    bills,
    moves,
    spend,
    totals: {
      salesPaisa: sales,
      taxPaisa: bills.reduce((s, r) => s + num(r.tax), 0),
      bills: bills.reduce((s, r) => s + num(r.n), 0),
      saleUsePaisa: saleUse,
      wastePaisa: waste,
      countLossPaisa: countLoss,
      stockUsedPaisa: stockUsed,
      grossProfitPaisa: sales - stockUsed,
      expensesPaisa: expenses,
      netProfitPaisa: sales - stockUsed - expenses,
      boughtPaisa: moves.reduce((s, r) => s + num(r.bought), 0),
      paidSuppliersPaisa: num(cashOut[0]?.paid) + num(cashOut[0]?.upfront),
    },
  };
}

export async function profit(ctx: BranchContext, fromDate: string, toDate: string) {
  const conn = db();
  const days = span(fromDate, toDate);
  const before = { from: addDays(fromDate, -days), to: addDays(fromDate, -1) };
  const [now, prev, categories, owed, value, waste] = await Promise.all([
    totalsFor(ctx, fromDate, toDate, conn),
    totalsFor(ctx, before.from, before.to, conn),
    expenseCategoryList(ctx, conn),
    supplierBalances(ctx, conn),
    conn.execute<{ v: string; low: number }>(sql`
      select coalesce(sum(greatest(l.on_hand, 0)::numeric * i.cost_per_1000_paisa / 1000), 0)::bigint as v,
             count(*) filter (where l.low_at > 0 and l.on_hand <= l.low_at)::int as low
      from stock_levels l join stock_items i on i.org_id = l.org_id and i.id = l.stock_item_id
      where l.org_id = ${ctx.orgId} and l.branch_id = ${ctx.branchId} and i.archived_at is null`),
    conn.execute<{ reason: string; cost: string }>(sql`
      select coalesce(reason, 'other') as reason, sum(cost_paisa) as cost from stock_moves m
      where m.org_id = ${ctx.orgId} and m.branch_id = ${ctx.branchId} and m.kind = 'waste'
        and ((m.created_at at time zone ${ctx.branch.timezone}) - make_interval(mins => ${hhmmToMinutes(ctx.branch.businessDayStartsAt)}))::date between ${fromDate}::date and ${toDate}::date
      group by 1 order by 2 desc`),
  ]);

  // One row per day: what came in and what went out, for the chart.
  const series = new Map<string, { salesPaisa: number; stockUsedPaisa: number; expensesPaisa: number }>();
  for (let d = fromDate; d <= toDate; d = addDays(d, 1))
    series.set(d, { salesPaisa: 0, stockUsedPaisa: 0, expensesPaisa: 0 });
  const at = (d: string) => series.get(d) ?? { salesPaisa: 0, stockUsedPaisa: 0, expensesPaisa: 0 };
  for (const r of now.bills) at(r.d).salesPaisa += num(r.sales);
  for (const r of now.moves) at(r.d).stockUsedPaisa += num(r.sale) + num(r.waste) + num(r.loss) - num(r.gain);
  for (const r of now.spend) at(r.d).expensesPaisa += num(r.total);

  const byCategory = new Map<string, number>();
  for (const r of now.spend) byCategory.set(r.c, (byCategory.get(r.c) ?? 0) + num(r.total));
  let owedPaisa = 0;
  for (const x of owed.values()) owedPaisa += Math.max(0, x.owedPaisa);

  return {
    from: fromDate,
    to: toDate,
    // A comparison only means something when the period before was traded about as much (not a new branch).
    previous: {
      ...before,
      totals: prev.totals,
      comparable: prev.totals.bills >= now.totals.bills * 0.5 && prev.totals.bills > 0,
    },
    totals: {
      ...now.totals,
      owedSuppliersPaisa: owedPaisa,
      stockValuePaisa: num(value[0]?.v),
      lowItems: num(value[0]?.low),
    },
    days: [...series].map(([date, v]) => ({ date, ...v })),
    categories: categories
      .map((c) => ({
        id: c.id,
        nameEn: c.nameEn,
        nameUr: c.nameUr,
        budgetPaisa: c.budgetPaisa,
        totalPaisa: byCategory.get(c.id) ?? 0,
        archived: Boolean(c.archivedAt),
      }))
      .filter((c) => c.totalPaisa > 0 || (!c.archived && c.budgetPaisa > 0))
      .sort((a, b) => b.totalPaisa - a.totalPaisa),
    waste: waste.map((w) => ({ reason: w.reason, costPaisa: num(w.cost) })),
  };
}
export type Profit = Awaited<ReturnType<typeof profit>>;
