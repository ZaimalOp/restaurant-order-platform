import 'server-only';
import { sql } from 'drizzle-orm';

import { db } from '@/core/db';
import type { BranchContext } from '@/core/tenant';
import { businessDayRange } from '@/core/time';
import { dishCosts } from '@/modules/inventory';
import { classifyDishes } from './engineering';

const num = (v: unknown) => Number(v ?? 0) || 0;
const iso = (d: Date) => d.toISOString();

/**
 * Owner insights for a date range (D-63): menu engineering, and what the growth features did:
 * deals, stamp card, takeaway, food cost and low stock. Read-only, like the rest of analytics.
 */
export async function insights(ctx: BranchContext, fromDate: string, toDate: string) {
  const from = businessDayRange(fromDate, ctx.branch.businessDayStartsAt, ctx.branch.timezone).from;
  const to = businessDayRange(toDate, ctx.branch.businessDayStartsAt, ctx.branch.timezone).to;
  const o = ctx.orgId;
  const b = ctx.branchId;
  const conn = db();
  const [items, deals, loyaltyNow, loyaltyRange, takeaway, food, low, costs] = await Promise.all([
    conn.execute<{ id: string; name: string; name_ur: string | null; quantity: number; revenue: string }>(sql`
      select oi.menu_item_id as id, min(oi.name_en) as name, min(oi.name_ur) as name_ur, sum(oi.quantity)::int as quantity, sum(oi.unit_price_paisa * oi.quantity) as revenue
      from order_items oi join orders x on x.org_id = oi.org_id and x.id = oi.order_id
      where x.org_id = ${o} and x.branch_id = ${b} and x.business_date between ${fromDate}::date and ${toDate}::date
        and x.status not in ('CANCELLED','REJECTED','PENDING_APPROVAL') and oi.status = 'active' and not x.is_wastage
      group by oi.menu_item_id`),
    conn.execute<{ n: number; saved: string }>(sql`
      select count(*)::int as n, coalesce(sum((oi.list_unit_paisa - oi.unit_price_paisa) * oi.quantity), 0) as saved
      from order_items oi join orders x on x.org_id = oi.org_id and x.id = oi.order_id
      where x.org_id = ${o} and x.branch_id = ${b} and x.business_date between ${fromDate}::date and ${toDate}::date
        and x.status not in ('CANCELLED','REJECTED') and oi.status = 'active' and oi.deal_id is not null`),
    conn.execute<{ members: number; regulars: number }>(sql`
      select count(*)::int as members, count(*) filter (where visits >= 2)::int as regulars from loyalty_members where org_id = ${o}`),
    conn.execute<{ joined: number; stamps: number; rewards: number }>(sql`
      select (select count(*)::int from loyalty_members where org_id = ${o} and created_at >= ${iso(from)} and created_at < ${iso(to)}) as joined,
             count(*) filter (where type = 'stamp')::int as stamps,
             (count(*) filter (where type = 'reward') - count(*) filter (where type = 'reward_undone'))::int as rewards
      from loyalty_events where org_id = ${o} and branch_id = ${b} and created_at >= ${iso(from)} and created_at < ${iso(to)}`),
    conn.execute<{ takeaway: number; total: number }>(sql`
      select count(*) filter (where v.kind = 'takeaway')::int as takeaway, count(*)::int as total
      from orders x join table_sessions v on v.branch_id = x.branch_id and v.id = x.session_id
      where x.org_id = ${o} and x.branch_id = ${b} and x.business_date between ${fromDate}::date and ${toDate}::date and x.status not in ('CANCELLED','REJECTED','PENDING_APPROVAL')`),
    conn.execute<{ cost: string }>(sql`
      select coalesce(sum(case when kind = 'sale' then cost_paisa when kind in ('sale_undo', 'item_undo') then -cost_paisa else 0 end), 0) as cost
      from stock_moves where org_id = ${o} and branch_id = ${b} and created_at >= ${iso(from)} and created_at < ${iso(to)}`),
    conn.execute<{ n: number }>(sql`select count(*)::int as n from stock_levels l join stock_items i on i.org_id = l.org_id and i.id = l.stock_item_id where l.org_id = ${o} and l.branch_id = ${b} and i.archived_at is null and l.low_at > 0 and l.on_hand <= l.low_at`),
    dishCosts(ctx),
  ]);

  const sales = items.map((i) => ({ id: i.id, name: i.name, nameUr: i.name_ur, quantity: num(i.quantity), revenuePaisa: num(i.revenue), costPaisa: costs.get(`${i.id}|`) ?? null }));
  const verdicts = new Map(classifyDishes(sales).map((v) => [v.id, v]));
  const revenue = sales.reduce((s, x) => s + x.revenuePaisa, 0);
  const foodCost = num(food[0]?.cost);
  return {
    dishes: sales
      .map((s) => ({ ...s, ...verdicts.get(s.id)! }))
      .filter((s) => s.class)
      .sort((a, b) => b.quantity - a.quantity),
    recipesKnown: sales.filter((s) => s.costPaisa !== null).length,
    deals: { lines: num(deals[0]?.n), savedPaisa: num(deals[0]?.saved) },
    loyalty: { members: num(loyaltyNow[0]?.members), regulars: num(loyaltyNow[0]?.regulars), joined: num(loyaltyRange[0]?.joined), stamps: num(loyaltyRange[0]?.stamps), rewards: num(loyaltyRange[0]?.rewards) },
    takeaway: { orders: num(takeaway[0]?.takeaway), total: num(takeaway[0]?.total) },
    stock: { foodCostPaisa: foodCost, foodCostBps: revenue > 0 && foodCost > 0 ? Math.round((foodCost * 10_000) / revenue) : null, lowItems: num(low[0]?.n) },
  };
}
export type Insights = Awaited<ReturnType<typeof insights>>;
