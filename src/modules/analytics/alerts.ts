import 'server-only';
import { sql } from 'drizzle-orm';

import { db, type Conn } from '@/core/db';
import { sizedFor } from '@/core/money';
import type { BranchContext } from '@/core/tenant';
import { addDays, businessDayRange, clock, hhmmToMinutes } from '@/core/time';
import { priceRises } from './prices';

const num = (v: unknown) => Number(v ?? 0) || 0;
const iso = (d: Date) => d.toISOString();

export const ALERT_KINDS = [
  'closed_unpaid',
  'void',
  'discount',
  'refund',
  'cancel_cooked',
  'stock_missing',
  'waste_spike',
  'price_rise',
  'reopen',
  'safety',
] as const;
export type AlertKind = (typeof ALERT_KINDS)[number];
export type Severity = 'critical' | 'warning' | 'info';
export interface Person {
  name: string;
  count: number;
  amountPaisa: number;
}
export interface Alert {
  kind: AlertKind;
  severity: Severity;
  count: number;
  amountPaisa: number;
  /** What it is measured against, when there is one (for example the usual daily discount). */
  usualPaisa: number | null;
  people: Person[];
  /** One thing to look at: a stock item's name, a reason given. */
  detail: string | null;
}

const RANK: Record<Severity, number> = { critical: 0, warning: 1, info: 2 };
const byPerson = (rows: { name: string | null; amount: unknown }[]): Person[] => {
  const m = new Map<string, Person>();
  for (const r of rows) {
    const name = r.name || '?';
    const p = m.get(name) ?? { name, count: 0, amountPaisa: 0 };
    p.count++;
    p.amountPaisa += num(r.amount);
    m.set(name, p);
  }
  return [...m.values()].sort((a, b) => b.amountPaisa - a.amountPaisa || b.count - a.count).slice(0, 5);
};

/**
 * Leakage and theft signals for a date range (D-71), read-only like the rest of analytics. Each rule is simple
 * enough to explain to an owner in one line, uses the branch's own last four weeks as "usual", and names who did it
 * (from the audit log). Nothing here accuses anyone: it says what happened and how unusual it is.
 */
export async function alertsFor(
  ctx: BranchContext,
  fromDate: string,
  toDate: string,
  conn: Conn = db(),
): Promise<Alert[]> {
  const o = ctx.orgId;
  const b = ctx.branchId;
  const from = businessDayRange(fromDate, ctx.branch.businessDayStartsAt, ctx.branch.timezone).from;
  const to = businessDayRange(toDate, ctx.branch.businessDayStartsAt, ctx.branch.timezone).to;
  const days = Math.round((Date.parse(toDate) - Date.parse(fromDate)) / 86_400_000) + 1;
  const baseFrom = businessDayRange(addDays(fromDate, -28), ctx.branch.businessDayStartsAt, ctx.branch.timezone).from;
  const shift = hhmmToMinutes(ctx.branch.businessDayStartsAt);
  const day = sql`((m.created_at at time zone ${ctx.branch.timezone}) - make_interval(mins => ${shift}))::date`;

  const [closed, voids, reopens, discounts, discountBase, sales, refunds, cooked, counts, used, waste, wasteBase] =
    await Promise.all([
      conn.execute<{ name: string | null; amount: string }>(sql`
      select a.actor_name as name,
        coalesce((select sum(greatest(x.total_paisa - x.paid_paisa, 0)) from bills x where x.org_id = a.org_id and x.session_id = a.entity_id::uuid and x.status not in ('PAID','VOIDED')), 0)
        + coalesce((select sum(od.items_total_paisa) from orders od where od.org_id = a.org_id and od.session_id = a.entity_id::uuid and od.status = 'SERVED'
                      and not exists (select 1 from bills y where y.org_id = od.org_id and y.session_id = od.session_id and y.status <> 'VOIDED')), 0) as amount
      from audit_logs a where a.org_id = ${o} and a.branch_id = ${b} and a.action = 'visit.close_override' and a.created_at >= ${iso(from)} and a.created_at < ${iso(to)}`),
      conn.execute<{ name: string | null; amount: string; reason: string | null }>(sql`
      select a.actor_name as name, coalesce(x.total_paisa, 0) as amount, a.reason from audit_logs a left join bills x on x.org_id = a.org_id and x.id::text = a.entity_id
      where a.org_id = ${o} and a.branch_id = ${b} and a.action = 'bill.void' and a.created_at >= ${iso(from)} and a.created_at < ${iso(to)}`),
      conn.execute<{ name: string | null; amount: string }>(sql`
      select a.actor_name as name, coalesce(x.total_paisa, 0) as amount from audit_logs a left join bills x on x.org_id = a.org_id and x.id::text = a.entity_id
      where a.org_id = ${o} and a.branch_id = ${b} and a.action = 'bill.reopen' and a.created_at >= ${iso(from)} and a.created_at < ${iso(to)}`),
      conn.execute<{ name: string | null; amount: string }>(sql`
      select p.display_name as name, ad.amount_paisa as amount from bill_adjustments ad
      join bills x on x.org_id = ad.org_id and x.id = ad.bill_id left join profiles p on p.user_id = ad.applied_by
      where ad.org_id = ${o} and x.branch_id = ${b} and ad.source = 'staff' and ad.type in ('discount_percent','discount_amount','comp')
        and x.status <> 'VOIDED' and ad.created_at >= ${iso(from)} and ad.created_at < ${iso(to)}`),
      conn.execute<{ total: string }>(sql`
      select coalesce(sum(ad.amount_paisa), 0) as total from bill_adjustments ad join bills x on x.org_id = ad.org_id and x.id = ad.bill_id
      where ad.org_id = ${o} and x.branch_id = ${b} and ad.source = 'staff' and ad.type in ('discount_percent','discount_amount','comp')
        and x.status <> 'VOIDED' and ad.created_at >= ${iso(baseFrom)} and ad.created_at < ${iso(from)}`),
      conn.execute<{ total: string }>(sql`
      select coalesce(sum(total_paisa - tax_paisa), 0) as total from bills where org_id = ${o} and branch_id = ${b} and status = 'PAID' and business_date between ${fromDate}::date and ${toDate}::date`),
      conn.execute<{ name: string | null; amount: string }>(sql`
      select p.display_name as name, r.amount_paisa as amount from refunds r join bills x on x.org_id = r.org_id and x.id = r.bill_id left join profiles p on p.user_id = r.created_by
      where r.org_id = ${o} and x.branch_id = ${b} and r.status <> 'failed' and r.created_at >= ${iso(from)} and r.created_at < ${iso(to)}`),
      conn.execute<{ name: string | null; amount: string }>(sql`
      select (select a.actor_name from audit_logs a where a.org_id = od.org_id and a.entity_id = od.id::text and a.action = 'order.cancel' order by a.created_at desc limit 1) as name,
        od.items_total_paisa as amount
      from orders od where od.org_id = ${o} and od.branch_id = ${b} and od.status = 'CANCELLED' and od.is_wastage and od.business_date between ${fromDate}::date and ${toDate}::date`),
      conn.execute<{ item: string; missing: string }>(sql`
      select i.name_en as item, sum(m.cost_paisa) as missing from stock_moves m join stock_items i on i.org_id = m.org_id and i.id = m.stock_item_id
      where m.org_id = ${o} and m.branch_id = ${b} and m.kind = 'count' and m.quantity < 0 and ${day} between ${fromDate}::date and ${toDate}::date
      group by 1 order by 2 desc`),
      conn.execute<{ total: string }>(sql`
      select coalesce(sum(case when m.kind = 'sale' then m.cost_paisa when m.kind in ('sale_undo','item_undo') then -m.cost_paisa else 0 end), 0) as total
      from stock_moves m where m.org_id = ${o} and m.branch_id = ${b} and ${day} between ${fromDate}::date and ${toDate}::date`),
      conn.execute<{ total: string; reason: string | null }>(sql`
      select coalesce(sum(m.cost_paisa), 0) as total, (array_agg(m.reason order by m.cost_paisa desc))[1] as reason from stock_moves m
      where m.org_id = ${o} and m.branch_id = ${b} and m.kind = 'waste' and ${day} between ${fromDate}::date and ${toDate}::date`),
      conn.execute<{ total: string }>(sql`
      select coalesce(sum(m.cost_paisa), 0) as total from stock_moves m
      where m.org_id = ${o} and m.branch_id = ${b} and m.kind = 'waste' and m.created_at >= ${iso(baseFrom)} and m.created_at < ${iso(from)}`),
    ]);

  const out: Alert[] = [];
  // Levels are set in rupees and weigh the same everywhere: Rs 2,000 is £20 (D-89).
  const level = (rupeePaisa: number) => sizedFor(rupeePaisa, ctx.org.currency);
  const sum = (rows: { amount: unknown }[]) => rows.reduce((s, r) => s + num(r.amount), 0);
  const salesPaisa = num(sales[0]?.total);

  // A table closed by a manager while food was served and not paid for: the clearest sign of money going missing.
  if (closed.length) {
    const unpaid = sum(closed);
    out.push({
      kind: 'closed_unpaid',
      severity: unpaid > 0 ? 'critical' : 'info',
      count: closed.length,
      amountPaisa: unpaid,
      usualPaisa: null,
      people: byPerson(closed),
      detail: null,
    });
  }
  if (voids.length) {
    const amount = sum(voids);
    out.push({
      kind: 'void',
      severity: voids.length >= 3 || amount >= level(1_000_000) ? 'warning' : 'info',
      count: voids.length,
      amountPaisa: amount,
      usualPaisa: null,
      people: byPerson(voids),
      detail: voids.find((v) => v.reason)?.reason ?? null,
    });
  }
  if (discounts.length) {
    const amount = sum(discounts);
    const usual = Math.round((num(discountBase[0]?.total) / 28) * days);
    const unusual = amount >= level(100_000) && (amount > 2 * usual || (salesPaisa > 0 && amount * 100 > salesPaisa * 5));
    out.push({
      kind: 'discount',
      severity: unusual ? 'warning' : 'info',
      count: discounts.length,
      amountPaisa: amount,
      usualPaisa: usual,
      people: byPerson(discounts),
      detail: null,
    });
  }
  if (refunds.length)
    out.push({
      kind: 'refund',
      severity: 'warning',
      count: refunds.length,
      amountPaisa: sum(refunds),
      usualPaisa: null,
      people: byPerson(refunds),
      detail: null,
    });
  if (cooked.length) {
    const amount = sum(cooked);
    out.push({
      kind: 'cancel_cooked',
      severity: cooked.length >= 3 || amount >= level(200_000) ? 'warning' : 'info',
      count: cooked.length,
      amountPaisa: amount,
      usualPaisa: null,
      people: byPerson(cooked),
      detail: null,
    });
  }
  const missing = counts.reduce((s, r) => s + num(r.missing), 0);
  if (missing > 0) {
    const share = num(used[0]?.total);
    out.push({
      kind: 'stock_missing',
      severity: missing >= level(200_000) || (share > 0 && missing * 100 > share * 2) ? 'warning' : 'info',
      count: counts.length,
      amountPaisa: missing,
      usualPaisa: null,
      people: [],
      detail: counts[0]?.item ?? null,
    });
  }
  const wasted = num(waste[0]?.total);
  const usualWaste = Math.round((num(wasteBase[0]?.total) / 28) * days);
  if (wasted >= level(100_000) && wasted > 2 * usualWaste)
    out.push({
      kind: 'waste_spike',
      severity: 'warning',
      count: 1,
      amountPaisa: wasted,
      usualPaisa: usualWaste,
      people: [],
      detail: waste[0]?.reason ?? null,
    });
  // A supplier charging 10 % or more than last time (D-74): worth a call before the next order.
  const rises = await priceRises(ctx, fromDate, toDate, conn);
  if (rises.length)
    out.push({
      kind: 'price_rise',
      severity: 'warning',
      count: rises.length,
      amountPaisa: 0,
      usualPaisa: null,
      people: [],
      detail: rises
        .slice(0, 3)
        .map(
          (r) =>
            `${r.nameEn} +${Math.round((r.changeBps ?? 0) / 100)}%${r.last.supplier ? ` (${r.last.supplier})` : ''}`,
        )
        .join(', '),
    });
  if (reopens.length >= 3)
    out.push({
      kind: 'reopen',
      severity: 'info',
      count: reopens.length,
      amountPaisa: sum(reopens),
      usualPaisa: null,
      people: byPerson(reopens),
      detail: null,
    });
  // Food safety (D-78), once the branch uses it: checklists not done on past days, and unsafe temperatures.
  const [safety] = await conn.execute<{ used: boolean; done: number; bad: number; first: string | null }>(sql`
    select exists (select 1 from safety_checklists where org_id = ${o} and branch_id = ${b}) as used,
      (select count(*)::int from safety_checks where org_id = ${o} and branch_id = ${b} and work_date between ${fromDate}::date and ${toDate}::date) as done,
      (select count(*)::int from temperature_logs where org_id = ${o} and branch_id = ${b} and not ok and work_date between ${fromDate}::date and ${toDate}::date) as bad,
      (select min(created_at)::date::text from safety_checklists where org_id = ${o} and branch_id = ${b}) as first`);
  if (safety?.used) {
    // Only whole days since the checklists were set up count; today is not over yet.
    const start = safety.first && safety.first > fromDate ? safety.first : fromDate;
    const today = businessDayRange(toDate, ctx.branch.businessDayStartsAt, ctx.branch.timezone).to > clock.now() ? addDays(toDate, -1) : toDate;
    const expected = Math.max(0, (Math.round((Date.parse(today) - Date.parse(start)) / 86_400_000) + 1) * 2);
    const missed = Math.max(0, expected - num(safety.done));
    if (missed || num(safety.bad))
      out.push({
        kind: 'safety',
        severity: num(safety.bad) ? 'warning' : 'info',
        count: missed,
        amountPaisa: 0,
        usualPaisa: null,
        people: [],
        detail: String(num(safety.bad)),
      });
  }
  return out.sort((x, y) => RANK[x.severity] - RANK[y.severity] || y.amountPaisa - x.amountPaisa);
}
