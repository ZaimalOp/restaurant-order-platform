import 'server-only';
import { sql } from 'drizzle-orm';

import { db } from '@/core/db';
import type { BranchContext } from '@/core/tenant';
import { addDays, businessDayRange } from '@/core/time';
import { alertsFor, type Alert } from './alerts';
import { profit } from './profit';

const num = (v: unknown) => Number(v ?? 0) || 0;

export interface Digest {
  date: string;
  salesPaisa: number;
  netProfitPaisa: number;
  /** Ingredients used (orders, waste, count losses) and bills paid that day: one day's net profit misleads, monthly bills fall on one day. */
  stockUsedPaisa: number;
  expensesPaisa: number;
  bills: number;
  /** Same weekday a week before, for "up or down". */
  lastWeekSalesPaisa: number;
  topDishes: { name: string; nameUr: string | null; quantity: number }[];
  rating: number | null;
  ratings: number;
  alerts: Alert[];
}

/** One business day for the owner (D-71): what came in, what is left, what sold, and anything that looks wrong. */
export async function dailyDigest(ctx: BranchContext, date: string): Promise<Digest> {
  const conn = db();
  const { from, to } = businessDayRange(date, ctx.branch.businessDayStartsAt, ctx.branch.timezone);
  const [p, lastWeek, dishes, rating, alerts] = await Promise.all([
    profit(ctx, date, date),
    conn.execute<{ total: string }>(sql`
      select coalesce(sum(total_paisa - tax_paisa), 0) as total from bills
      where org_id = ${ctx.orgId} and branch_id = ${ctx.branchId} and status = 'PAID' and business_date = ${addDays(date, -7)}::date`),
    conn.execute<{ name: string; name_ur: string | null; quantity: number }>(sql`
      select min(oi.name_en) as name, min(oi.name_ur) as name_ur, sum(oi.quantity)::int as quantity
      from order_items oi join orders x on x.org_id = oi.org_id and x.id = oi.order_id
      where x.org_id = ${ctx.orgId} and x.branch_id = ${ctx.branchId} and x.business_date = ${date}::date
        and x.status not in ('CANCELLED','REJECTED','PENDING_APPROVAL') and oi.status = 'active'
      group by oi.menu_item_id order by 3 desc limit 3`),
    conn.execute<{ n: number; avg: string | null }>(sql`
      select count(*)::int as n, avg(rating) as avg from guest_feedback
      where org_id = ${ctx.orgId} and branch_id = ${ctx.branchId} and created_at >= ${from.toISOString()} and created_at < ${to.toISOString()}`),
    alertsFor(ctx, date, date, conn),
  ]);
  const ratings = num(rating[0]?.n);
  return {
    date,
    salesPaisa: p.totals.salesPaisa,
    netProfitPaisa: p.totals.netProfitPaisa,
    stockUsedPaisa: p.totals.stockUsedPaisa,
    expensesPaisa: p.totals.expensesPaisa,
    bills: p.totals.bills,
    lastWeekSalesPaisa: num(lastWeek[0]?.total),
    topDishes: dishes.map((d) => ({ name: d.name, nameUr: d.name_ur, quantity: num(d.quantity) })),
    rating: ratings ? Math.round(Number(rating[0].avg) * 10) / 10 : null,
    ratings,
    alerts,
  };
}
