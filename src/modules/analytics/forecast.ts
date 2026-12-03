import 'server-only';
import { sql } from 'drizzle-orm';

import { db } from '@/core/db';
import type { BranchContext } from '@/core/tenant';
import { addDays, businessDate, clock } from '@/core/time';
import { linesFor, stockOverview } from '@/modules/inventory';

const num = (v: unknown) => Number(v ?? 0) || 0;
/** Same weekday 1, 2, 3 and 4 weeks back: the most recent counts most. */
const WEIGHTS = [0.4, 0.3, 0.2, 0.1];

/**
 * What a day will probably need (D-73), simple enough to explain to a cook: for each dish, the same weekday over
 * the last four weeks (recent weeks count more), times the trend of the last 14 days against the 14 before
 * (kept between −30 % and +30 %). Ingredients come from the recipes; what is short is what is on the shelf now
 * minus what the days in between will use. Read-only, like the rest of analytics.
 */
export async function forecast(ctx: BranchContext, target: string, days = 1) {
  const today = businessDate(clock.now(), ctx.branch.businessDayStartsAt, ctx.branch.timezone);
  const conn = db();
  const rows = await conn.execute<{ id: string; name: string; name_ur: string | null; d: string; q: number }>(sql`
    select oi.menu_item_id as id, min(oi.name_en) as name, min(oi.name_ur) as name_ur, x.business_date::text as d, sum(oi.quantity)::int as q
    from order_items oi join orders x on x.org_id = oi.org_id and x.id = oi.order_id
    where x.org_id = ${ctx.orgId} and x.branch_id = ${ctx.branchId} and x.business_date >= ${addDays(today, -35)}::date and x.business_date < ${today}::date
      and x.status not in ('CANCELLED','REJECTED','PENDING_APPROVAL') and oi.status = 'active' and not x.is_wastage
    group by 1, 4`);
  const sold = new Map<string, { name: string; nameUr: string | null; byDay: Map<string, number> }>();
  for (const r of rows) {
    const s = sold.get(r.id) ?? { name: r.name, nameUr: r.name_ur, byDay: new Map() };
    s.byDay.set(r.d, num(r.q));
    sold.set(r.id, s);
  }
  // The trend, for the whole branch: last 14 days against the 14 before.
  const total = (from: number, to: number) => {
    let n = 0;
    for (const s of sold.values()) for (let k = from; k < to; k++) n += s.byDay.get(addDays(today, -k - 1)) ?? 0;
    return n;
  };
  const recent = total(0, 14);
  const before = total(14, 28);
  const trend = before > 0 ? Math.min(1.3, Math.max(0.7, recent / before)) : 1;

  const dates = Array.from({ length: days }, (_, k) => addDays(target, k));
  const expect = (s: { byDay: Map<string, number> }, date: string) => {
    let v = 0;
    let w = 0;
    WEIGHTS.forEach((weight, k) => {
      const d = addDays(date, -7 * (k + 1));
      if (d >= today) return; // a day not yet over is not history
      v += (s.byDay.get(d) ?? 0) * weight;
      w += weight;
    });
    return w ? (v / w) * trend : 0;
  };
  const dishes = [...sold]
    .map(([id, s]) => ({
      id,
      name: s.name,
      nameUr: s.nameUr,
      expected: Math.round(dates.reduce((n, d) => n + expect(s, d), 0)),
    }))
    .filter((d) => d.expected > 0)
    .sort((a, b) => b.expected - a.expected);

  // Ingredients: the days asked for, and the days between now and then (they use stock too).
  const between = Math.max(0, Math.round((Date.parse(target) - Date.parse(today)) / 86_400_000));
  const gapDates = Array.from({ length: between }, (_, k) => addDays(today, k));
  const stock = await stockOverview(ctx);
  const need = new Map<string, { target: number; before: number }>();
  const add = (id: string, key: 'target' | 'before', q: number) => {
    const n = need.get(id) ?? { target: 0, before: 0 };
    n[key] += q;
    need.set(id, n);
  };
  for (const [id, s] of sold) {
    const lines = linesFor(
      stock.recipes.filter((r) => r.menuItemId === id),
      null,
    );
    const forTarget = dates.reduce((n, d) => n + expect(s, d), 0);
    const forGap = gapDates.reduce((n, d) => n + expect(s, d), 0);
    for (const l of lines) {
      add(l.stockItemId, 'target', l.quantity * forTarget);
      add(l.stockItemId, 'before', l.quantity * forGap);
    }
  }
  const ingredients = stock.items
    .filter((i) => need.has(i.id))
    .map((i) => {
      const n = need.get(i.id)!;
      const target = Math.round(n.target);
      const left = i.onHand - Math.round(n.before);
      // Short = what the target days need beyond what will be left, plus the warning level as a cushion.
      const short = Math.max(0, target + i.lowAt - Math.max(0, left));
      return {
        id: i.id,
        nameEn: i.nameEn,
        nameUr: i.nameUr,
        unit: i.unit,
        supplierId: i.supplierId,
        onHand: i.onHand,
        needed: target,
        leftBefore: left,
        short,
        costPaisa: Math.round((short * i.costPer1000Paisa) / 1000),
      };
    })
    .sort((a, b) => b.short - a.short || b.needed - a.needed);
  return {
    target,
    days,
    today,
    trendBps: Math.round(trend * 10_000),
    basis: { weeks: WEIGHTS.length },
    dishes,
    ingredients,
  };
}
export type Forecast = Awaited<ReturnType<typeof forecast>>;
