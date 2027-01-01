import 'server-only';
import { sql, type SQL } from 'drizzle-orm';

import { db, withTx, type Tx } from '@/core/db';
import { requireBranch, type BranchContext, type TenantContext } from '@/core/tenant';
import { addDays, businessDate, businessDayRange, clock } from '@/core/time';
import type { TimingStat } from './schema';

/** Below this many observations a figure is noise: show "Not enough data yet" (§11.7). */
export const MIN_SAMPLE = 20;
export const TIMINGS = ['submit_accept', 'accept_ready', 'ready_served', 'request_ack', 'bill_issue', 'issue_paid'] as const;
export type Timing = (typeof TIMINGS)[number];

const iso = (d: Date) => sql`${d.toISOString()}::timestamptz`;
const num = (v: unknown) => Number(v ?? 0);
const BILLABLE = sql`o.status not in ('REJECTED','CANCELLED','PENDING_APPROVAL')`;

/** Every live report query runs with a timeout, so one heavy report cannot slow other restaurants (§3.2). */
async function limited<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return withTx(async (tx) => {
    await tx.execute(sql`set local statement_timeout = '5s'`);
    await tx.execute(sql`set local transaction read only`);
    return fn(tx);
  });
}

// ── Rollups ─────────────────────────────────────────────────────────────────
async function timings(tx: Tx, orgId: string, branchIds: string[], from: Date, to: Date): Promise<Record<Timing, TimingStat>> {
  const b = sql.join(
    branchIds.map((i) => sql`${i}::uuid`),
    sql`, `,
  );
  const stat = (expr: SQL, source: SQL) =>
    sql`select count(*)::int as n, percentile_cont(0.5) within group (order by s) as median, percentile_cont(0.9) within group (order by s) as p90 from (select extract(epoch from (${expr})) as s from ${source}) x where s is not null and s >= 0`;
  const orders = sql`orders o where o.org_id = ${orgId} and o.branch_id in (${b}) and o.created_at >= ${iso(from)} and o.created_at < ${iso(to)}`;
  const queries: Record<Timing, SQL> = {
    submit_accept: stat(sql`coalesce(o.accepted_at, o.preparing_at) - o.submitted_at`, orders),
    accept_ready: stat(sql`o.ready_at - coalesce(o.accepted_at, o.preparing_at)`, orders),
    ready_served: stat(sql`o.served_at - o.ready_at`, orders),
    request_ack: stat(sql`r.acknowledged_at - r.created_at`, sql`service_requests r where r.org_id = ${orgId} and r.branch_id in (${b}) and r.created_at >= ${iso(from)} and r.created_at < ${iso(to)}`),
    bill_issue: stat(
      sql`b.issued_at - s.bill_requested_at`,
      sql`bills b join table_sessions s on s.org_id = b.org_id and s.id = b.session_id where b.org_id = ${orgId} and b.branch_id in (${b}) and b.issued_at >= ${iso(from)} and b.issued_at < ${iso(to)} and b.status <> 'VOIDED'`,
    ),
    issue_paid: stat(sql`b.paid_at - b.issued_at`, sql`bills b where b.org_id = ${orgId} and b.branch_id in (${b}) and b.issued_at >= ${iso(from)} and b.issued_at < ${iso(to)} and b.status = 'PAID'`),
  };
  const out = {} as Record<Timing, TimingStat>;
  for (const k of TIMINGS) {
    const [r] = await tx.execute<{ n: number; median: number | null; p90: number | null }>(queries[k]);
    out[k] = { n: num(r.n), median: r.median === null ? null : Math.round(Number(r.median)), p90: r.p90 === null ? null : Math.round(Number(r.p90)) };
  }
  return out;
}

/** Recomputes one branch's business day from the source tables. Safe to repeat. */
export async function rollupDay(ctx: BranchContext, date: string): Promise<void> {
  const { from, to } = businessDayRange(date, ctx.branch.businessDayStartsAt, ctx.branch.timezone);
  const o = ctx.orgId;
  const b = ctx.branchId;
  await withTx(async (tx) => {
    await tx.execute(sql`set local statement_timeout = '20s'`);
    const [m] = await tx.execute<Record<string, unknown>>(sql`
      select count(*) filter (where ${BILLABLE}) as orders,
        count(*) filter (where ${BILLABLE} and source = 'guest_qr') as qr,
        count(*) filter (where ${BILLABLE} and source = 'staff') as staff,
        coalesce(sum(items_total_paisa) filter (where ${BILLABLE}),0) as gross,
        coalesce(sum(items_total_paisa) filter (where ${BILLABLE} and source = 'guest_qr'),0) as gross_qr,
        coalesce(sum(items_total_paisa) filter (where ${BILLABLE} and source = 'staff'),0) as gross_staff,
        count(*) filter (where o.status in ('REJECTED','CANCELLED')) as cancelled
      from orders o where o.org_id = ${o} and o.branch_id = ${b} and o.business_date = ${date}::date`);
    const [bill] = await tx.execute<Record<string, unknown>>(sql`
      select coalesce(sum(discount_paisa),0) as discount, coalesce(sum(tax_paisa),0) as tax from bills
      where org_id = ${o} and branch_id = ${b} and business_date = ${date}::date and status in ('ISSUED','PARTIALLY_PAID','PAID')`);
    const hours = await tx.execute<{ h: number; n: number; p: string }>(sql`
      select extract(hour from o.created_at at time zone ${ctx.branch.timezone})::int as h, count(*)::int as n, sum(items_total_paisa) as p
      from orders o where o.org_id = ${o} and o.branch_id = ${b} and o.business_date = ${date}::date and ${BILLABLE} group by 1`);
    const methods = await tx.execute<{ m: string; n: number; p: string }>(sql`
      select method_type as m, count(*)::int as n, sum(amount_paisa) as p from payment_attempts
      where org_id = ${o} and branch_id = ${b} and status = 'SUCCEEDED' and verified_at >= ${iso(from)} and verified_at < ${iso(to)} group by 1`);
    const t = await timings(tx, o, [b], from, to);
    const orders = num(m.orders);
    const row = {
      orders,
      qr: num(m.qr),
      staff: num(m.staff),
      gross: num(m.gross),
      discount: num(bill.discount),
      tax: num(bill.tax),
    };
    const avg = (p: unknown, n: unknown) => (num(n) ? Math.round(num(p) / num(n)) : null);
    const hourly = Object.fromEntries(hours.map((h) => [String(h.h), { orders: num(h.n), paisa: num(h.p) }]));
    const byMethod = Object.fromEntries(methods.map((x) => [x.m, { count: num(x.n), paisa: num(x.p) }]));
    await tx.execute(sql`
      insert into branch_daily_metrics (org_id, branch_id, business_date, orders, qr_orders, staff_orders, gross_paisa, discount_paisa, tax_paisa, net_paisa, aov_paisa, aov_qr_paisa, aov_staff_paisa, cancellations, timings, hourly, methods, computed_at)
      values (${o}, ${b}, ${date}::date, ${row.orders}, ${row.qr}, ${row.staff}, ${row.gross}, ${row.discount}, ${row.tax}, ${row.gross - row.discount}, ${avg(m.gross, m.orders)}, ${avg(m.gross_qr, m.qr)}, ${avg(m.gross_staff, m.staff)}, ${num(m.cancelled)}, ${JSON.stringify(t)}::jsonb, ${JSON.stringify(hourly)}::jsonb, ${JSON.stringify(byMethod)}::jsonb, now())
      on conflict (branch_id, business_date) do update set orders = excluded.orders, qr_orders = excluded.qr_orders, staff_orders = excluded.staff_orders, gross_paisa = excluded.gross_paisa,
        discount_paisa = excluded.discount_paisa, tax_paisa = excluded.tax_paisa, net_paisa = excluded.net_paisa, aov_paisa = excluded.aov_paisa, aov_qr_paisa = excluded.aov_qr_paisa, aov_staff_paisa = excluded.aov_staff_paisa,
        cancellations = excluded.cancellations, timings = excluded.timings, hourly = excluded.hourly, methods = excluded.methods, computed_at = now()`);
    await tx.execute(sql`delete from item_daily_metrics where org_id = ${o} and branch_id = ${b} and business_date = ${date}::date`);
    await tx.execute(sql`
      insert into item_daily_metrics (org_id, branch_id, business_date, item_id, quantity, revenue_paisa)
      select o.org_id, o.branch_id, o.business_date, i.menu_item_id, sum(i.quantity)::int, sum(i.quantity * i.unit_price_paisa)
      from orders o join order_items i on i.org_id = o.org_id and i.order_id = o.id
      where o.org_id = ${o} and o.branch_id = ${b} and o.business_date = ${date}::date and ${BILLABLE} and i.status = 'active'
      group by 1, 2, 3, 4`);
  });
}

/** Branches with orders in the last two days; the sweeper refreshes today and yesterday for each. */
export async function branchesToRoll(): Promise<{ orgId: string; branchId: string }[]> {
  const rows = await db().execute<{ org_id: string; branch_id: string }>(sql`select distinct org_id, branch_id from orders where created_at > now() - interval '2 days'`);
  return rows.map((r) => ({ orgId: r.org_id, branchId: r.branch_id }));
}

export async function rollupRecent(ctx: BranchContext): Promise<void> {
  const today = businessDate(clock.now(), ctx.branch.businessDayStartsAt, ctx.branch.timezone);
  await rollupDay(ctx, addDays(today, -1));
  await rollupDay(ctx, today);
}

// ── Today (live) ────────────────────────────────────────────────────────────
export async function today(ctx: BranchContext) {
  const date = businessDate(clock.now(), ctx.branch.businessDayStartsAt, ctx.branch.timezone);
  const { from, to } = businessDayRange(date, ctx.branch.businessDayStartsAt, ctx.branch.timezone);
  return limited(async (tx) => {
    const [m] = await tx.execute<Record<string, unknown>>(sql`
      select count(*) filter (where ${BILLABLE}) as orders, coalesce(sum(items_total_paisa) filter (where ${BILLABLE}),0) as gross,
        count(*) filter (where ${BILLABLE} and source = 'guest_qr') as qr
      from orders o where o.org_id = ${ctx.orgId} and o.branch_id = ${ctx.branchId} and o.business_date = ${date}::date`);
    const [v] = await tx.execute<Record<string, unknown>>(sql`
      select count(*) as open, (select count(*) from bills where org_id = ${ctx.orgId} and branch_id = ${ctx.branchId} and status in ('ISSUED','PARTIALLY_PAID')) as bills
      from table_sessions where org_id = ${ctx.orgId} and branch_id = ${ctx.branchId} and status not in ('PENDING_APPROVAL','CLOSED','CANCELLED')`);
    const t = await timings(tx, ctx.orgId, [ctx.branchId], from, to);
    const orders = num(m.orders);
    const gross = num(m.gross);
    return {
      date,
      orders,
      qrOrders: num(m.qr),
      grossPaisa: gross,
      aovPaisa: orders ? Math.round(gross / orders) : null,
      openTables: num(v.open),
      openBills: num(v.bills),
      medianPrepSeconds: t.accept_ready.n >= 5 ? t.accept_ready.median : null,
      medianResponseSeconds: t.request_ack.n >= 5 ? t.request_ack.median : null,
    };
  });
}

// ── Reports over a date range ───────────────────────────────────────────────
export async function report(ctx: BranchContext, fromDate: string, toDate: string) {
  const from = businessDayRange(fromDate, ctx.branch.businessDayStartsAt, ctx.branch.timezone).from;
  const to = businessDayRange(toDate, ctx.branch.businessDayStartsAt, ctx.branch.timezone).to;
  return limited(async (tx) => {
    const days = await tx.execute<Record<string, unknown>>(sql`
      select business_date::text as date, orders, qr_orders, staff_orders, gross_paisa, discount_paisa, net_paisa, aov_qr_paisa, aov_staff_paisa, cancellations, hourly, methods from branch_daily_metrics
      where org_id = ${ctx.orgId} and branch_id = ${ctx.branchId} and business_date between ${fromDate}::date and ${toDate}::date order by business_date`);
    const items = await tx.execute<{ id: string; name: string; name_ur: string | null; category: string; category_ur: string | null; quantity: number; revenue: string }>(sql`
      select m.item_id as id, i.name_en as name, i.name_ur, c.name_en as category, c.name_ur as category_ur, sum(m.quantity)::int as quantity, sum(m.revenue_paisa) as revenue
      from item_daily_metrics m join menu_items i on i.org_id = m.org_id and i.id = m.item_id join menu_categories c on c.org_id = i.org_id and c.id = i.category_id
      where m.org_id = ${ctx.orgId} and m.branch_id = ${ctx.branchId} and m.business_date between ${fromDate}::date and ${toDate}::date group by 1, 2, 3, 4, 5 order by revenue desc`);
    const reasons = await tx.execute<{ reason: string; n: number }>(sql`
      select coalesce(o.cancel_reason, o.rejection_reason, '') as reason, count(*)::int as n from orders o
      where o.org_id = ${ctx.orgId} and o.branch_id = ${ctx.branchId} and o.business_date between ${fromDate}::date and ${toDate}::date and o.status in ('REJECTED','CANCELLED') group by 1 order by n desc limit 12`);
    const staff = await tx.execute<{ user_id: string; name: string; n: number; median: number | null }>(sql`
      select t.assigned_to as user_id, p.display_name as name, count(*)::int as n, percentile_cont(0.5) within group (order by extract(epoch from (t.accepted_at - t.created_at))) as median
      from staff_tasks t join profiles p on p.user_id = t.assigned_to
      where t.org_id = ${ctx.orgId} and t.branch_id = ${ctx.branchId} and t.status = 'COMPLETED' and t.created_at >= ${iso(from)} and t.created_at < ${iso(to)} group by 1, 2 order by n desc limit 30`);
    const [feedback] = await tx.execute<{ n: number; avg: number | null }>(sql`
      select count(*)::int as n, avg(rating) as avg from guest_feedback where org_id = ${ctx.orgId} and branch_id = ${ctx.branchId} and created_at >= ${iso(from)} and created_at < ${iso(to)}`);
    // What guests wrote, newest first (D-57): the owner reads the reasons, not only the average.
    const comments = await tx.execute<{ rating: number; comment: string; table_label: string | null; created_at: string }>(sql`
      select f.rating, f.comment, t.label as table_label, f.created_at from guest_feedback f
      join table_sessions v on v.branch_id = f.branch_id and v.id = f.session_id left join tables t on t.branch_id = v.branch_id and t.id = v.table_id
      where f.org_id = ${ctx.orgId} and f.branch_id = ${ctx.branchId} and f.created_at >= ${iso(from)} and f.created_at < ${iso(to)} and coalesce(f.comment, '') <> ''
      order by f.created_at desc limit 20`);
    const t = await timings(tx, ctx.orgId, [ctx.branchId], from, to);

    const sum = (k: string) => days.reduce((s, d) => s + num(d[k]), 0);
    const orders = sum('orders');
    const qr = sum('qr_orders');
    const st = sum('staff_orders');
    const weighted = (avgKey: string, nKey: string, n: number) => (n ? Math.round(days.reduce((s, d) => s + num(d[avgKey]) * num(d[nKey]), 0) / n) : null);
    const hourly: Record<string, { orders: number; paisa: number }> = {};
    const heat: { weekday: number; hour: number; orders: number }[] = [];
    const methods: Record<string, { count: number; paisa: number }> = {};
    const heatMap = new Map<string, number>();
    for (const d of days) {
      const weekday = new Date(`${String(d.date)}T00:00:00Z`).getUTCDay();
      for (const [h, v] of Object.entries((d.hourly ?? {}) as Record<string, { orders: number; paisa: number }>)) {
        hourly[h] = { orders: (hourly[h]?.orders ?? 0) + v.orders, paisa: (hourly[h]?.paisa ?? 0) + v.paisa };
        heatMap.set(`${weekday}:${h}`, (heatMap.get(`${weekday}:${h}`) ?? 0) + v.orders);
      }
      for (const [m, v] of Object.entries((d.methods ?? {}) as Record<string, { count: number; paisa: number }>)) methods[m] = { count: (methods[m]?.count ?? 0) + v.count, paisa: (methods[m]?.paisa ?? 0) + v.paisa };
    }
    for (const [k, v] of heatMap) heat.push({ weekday: Number(k.split(':')[0]), hour: Number(k.split(':')[1]), orders: v });
    const categories: Record<string, number> = {};
    const categoryUr = new Map(items.map((i) => [i.category, i.category_ur]));
    for (const i of items) categories[i.category] = (categories[i.category] ?? 0) + num(i.revenue);
    const enough = (s: TimingStat): TimingStat => (s.n >= MIN_SAMPLE ? s : { n: s.n, median: null, p90: null });
    return {
      from: fromDate,
      to: toDate,
      minSample: MIN_SAMPLE,
      totals: {
        orders,
        qrOrders: qr,
        staffOrders: st,
        grossPaisa: sum('gross_paisa'),
        discountPaisa: sum('discount_paisa'),
        netPaisa: sum('net_paisa'),
        cancellations: sum('cancellations'),
        aovPaisa: orders >= MIN_SAMPLE ? Math.round(sum('gross_paisa') / orders) : null,
        aovQrPaisa: qr >= MIN_SAMPLE ? weighted('aov_qr_paisa', 'qr_orders', qr) : null,
        aovStaffPaisa: st >= MIN_SAMPLE ? weighted('aov_staff_paisa', 'staff_orders', st) : null,
      },
      days: days.map((d) => ({ date: String(d.date), orders: num(d.orders), grossPaisa: num(d.gross_paisa), qrOrders: num(d.qr_orders), staffOrders: num(d.staff_orders) })),
      heat,
      items: items.map((i) => ({ id: i.id, name: i.name, nameUr: i.name_ur, category: i.category, categoryUr: i.category_ur, quantity: num(i.quantity), revenuePaisa: num(i.revenue) })),
      categories: Object.entries(categories).map(([name, revenuePaisa]) => ({ name, nameUr: categoryUr.get(name) ?? null, revenuePaisa })).sort((a, b) => b.revenuePaisa - a.revenuePaisa),
      methods: Object.entries(methods).map(([method, v]) => ({ method, ...v })),
      timings: Object.fromEntries(TIMINGS.map((k) => [k, enough(t[k])])) as Record<Timing, TimingStat>,
      cancellations: reasons.map((r) => ({ reason: r.reason, n: num(r.n) })),
      staff: staff.map((s) => ({ name: s.name, tasks: num(s.n), medianSeconds: num(s.n) >= MIN_SAMPLE && s.median !== null ? Math.round(Number(s.median)) : null })),
      feedback: {
        n: num(feedback?.n),
        average: num(feedback?.n) >= MIN_SAMPLE ? Math.round(Number(feedback.avg) * 10) / 10 : null,
        comments: comments.map((c) => ({ rating: num(c.rating), comment: c.comment, table: c.table_label, at: new Date(c.created_at).toISOString() })),
      },
    };
  });
}
export type Report = Awaited<ReturnType<typeof report>>;

export async function branchComparison(ctx: TenantContext, fromDate: string, toDate: string) {
  return limited(async (tx) => {
    const rows = await tx.execute<Record<string, unknown>>(sql`
      select b.slug, b.name, coalesce(sum(m.orders),0)::int as orders, coalesce(sum(m.qr_orders),0)::int as qr, coalesce(sum(m.gross_paisa),0) as gross, coalesce(sum(m.cancellations),0)::int as cancellations
      from branches b left join branch_daily_metrics m on m.org_id = b.org_id and m.branch_id = b.id and m.business_date between ${fromDate}::date and ${toDate}::date
      where b.org_id = ${ctx.orgId} group by b.id, b.slug, b.name order by gross desc`);
    return rows.map((r) => ({
      slug: String(r.slug),
      name: String(r.name),
      orders: num(r.orders),
      qrOrders: num(r.qr),
      grossPaisa: num(r.gross),
      cancellations: num(r.cancellations),
      aovPaisa: num(r.orders) >= MIN_SAMPLE ? Math.round(num(r.gross) / num(r.orders)) : null,
    }));
  });
}

const cell = (v: unknown): string => {
  const s = String(v ?? '');
  // A leading = + - @ would run as a formula in a spreadsheet.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
export const toCsv = (rows: unknown[][]): string => `﻿${rows.map((r) => r.map(cell).join(',')).join('\r\n')}`;

export async function exportCsv(ctx: BranchContext, kind: 'days' | 'items', fromDate: string, toDate: string): Promise<string> {
  const r = await report(requireBranch(ctx), fromDate, toDate);
  if (kind === 'items') return toCsv([['Item', 'Category', 'Quantity', `Revenue (${ctx.org.currency})`], ...r.items.map((i) => [i.name, i.category, i.quantity, (i.revenuePaisa / 100).toFixed(2)])]);
  return toCsv([['Business date', 'Orders', 'QR orders', 'Staff orders', `Gross (${ctx.org.currency})`], ...r.days.map((d) => [d.date, d.orders, d.qrOrders, d.staffOrders, (d.grossPaisa / 100).toFixed(2)])]);
}
