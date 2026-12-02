import 'server-only';
import { randomUUID } from 'node:crypto';

import { rawSql } from '@/core/db';
import { randomToken } from '@/core/ids';
import type { BranchContext } from '@/core/tenant';
import { addDays, businessDate, businessDayStart, clock } from '@/core/time';
import { rollupDay } from '@/modules/analytics';
import { calculateBill } from '@/modules/billing';
import { getConfig } from '@/modules/config';
import { listTables } from '@/modules/floor';
import { memberWithRole } from '@/modules/identity';
import { currentMenu, type SnapItem } from '@/modules/menu';
import { assertDemo } from '../context';

/**
 * Synthetic past for the demo restaurant only (hard rule 14), written in bulk: replaying thousands of orders
 * through the live commands would need a changed clock, which must never happen on a running server.
 */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** Share of visits by hour after opening (08:00): breakfast, lunch, a tea bump, then the evening. */
const HOURS = [3, 5, 5, 4, 5, 8, 8, 5, 4, 6, 7, 8, 11, 13, 12, 8, 4];

/** What demo guests wrote. Demo restaurant only (rule 14). */
const COMMENTS: Record<number, string[]> = {
  5: [
    'Karak chai was perfect, as always.',
    'Zinger was crispy and hot. Will come again.',
    'Bohat acha khana, staff bhi bohat achay thay.',
    'Ordering from the table was so easy.',
    'Best nihari in Gulberg!',
    'Quick service even on a busy night.',
  ],
  4: [
    'Good food, the fries could be crispier.',
    'Nice place, a bit noisy on Friday night.',
    'Biryani was tasty, slightly too spicy for my kids.',
    'Khana acha tha, thora intezar karna para.',
  ],
  3: [
    'Food was fine but it took 30 minutes.',
    'Burger was good, shake was too sweet.',
    'AC was not working on the rooftop.',
  ],
  2: ['Waited a long time for the bill.', 'Pasta was cold when it arrived.'],
};

export async function seedHistory(ctx: BranchContext, days: number): Promise<{ orders: number }> {
  assertDemo(ctx);
  const [menu, tables, { version, config }] = await Promise.all([currentMenu(ctx), listTables(ctx), getConfig(ctx)]);
  if (!menu || !tables.length) return { orders: 0 };
  const waiters = [
    await memberWithRole(ctx.orgId, ctx.branchId, 'waiter', 0),
    await memberWithRole(ctx.orgId, ctx.branchId, 'waiter', 1),
  ].filter((x) => x !== null);
  const cashier = await memberWithRole(ctx.orgId, ctx.branchId, 'cashier');
  const manager = await memberWithRole(ctx.orgId, ctx.branchId, 'branch_manager');
  // Names as the audit log keeps them, for the owner's "things to check" (D-71).
  const nameOf = async (userId: string | undefined) => (userId ? ((await rawSql()<{ n: string }[]>`select display_name as n from profiles where user_id = ${userId}`)[0]?.n ?? null) : null);
  const cashierName = await nameOf(cashier?.userId);
  const managerName = await nameOf(manager?.userId);
  const today = businessDate(clock.now(), ctx.branch.businessDayStartsAt, ctx.branch.timezone);
  const rand = rng(parseInt(ctx.branchId.slice(0, 8), 16));
  const between = (a: number, b: number) => a + rand() * (b - a);
  const weight = (i: SnapItem) =>
    i.tags.includes('bestseller') ? 4 : i.tags.includes('signature') ? 3 : i.tags.includes('chef_pick') ? 2 : 1;
  const pickItem = (hour: number): SnapItem => {
    const cats = new Map(menu.snapshot.categories.map((c) => [c.id, c]));
    const pool = menu.snapshot.items.filter((i) => {
      const s = cats.get(i.categoryId)?.schedule;
      return !s || (hour >= parseInt(s.from, 10) && hour < parseInt(s.to, 10));
    });
    let x = rand() * pool.reduce((s, i) => s + weight(i), 0);
    for (const i of pool) if ((x -= weight(i)) <= 0) return i;
    return pool[0];
  };
  const base = { org_id: ctx.orgId, branch_id: ctx.branchId };
  const V: Record<string, unknown>[] = [];
  const O: Record<string, unknown>[] = [];
  const I: Record<string, unknown>[] = [];
  const B: Record<string, unknown>[] = [];
  const L: Record<string, unknown>[] = [];
  const P: Record<string, unknown>[] = [];
  const R: Record<string, unknown>[] = [];
  const T: Record<string, unknown>[] = [];
  const F: Record<string, unknown>[] = [];
  /** Discounts with who gave them, and a few things for the owner to check yesterday (D-71). */
  const A: Record<string, unknown>[] = [];
  const AU: Record<string, unknown>[] = [];
  const leakDay = addDays(today, -1);
  let leaks = 0;
  const C: Record<string, unknown>[] = [];
  const at = (d: Date, s: number) => new Date(d.getTime() + s * 1000);

  const cutoff = clock.now().getTime() - 5 * 60_000;
  const all = [V, O, I, B, L, P, R, T, F, A, AU];

  // Day 0 is today up to now, so "Today" is never empty in a pitch. Every visit is closed: tables stay free.
  for (let d = days; d >= 0; d--) {
    const date = addDays(today, -d);
    const opening = new Date(
      businessDayStart(date, ctx.branch.businessDayStartsAt, ctx.branch.timezone).getTime() + 3 * 3_600_000,
    );
    const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
    const busy = weekday === 5 || weekday === 6 ? 1.45 : weekday === 0 ? 1.3 : 1;
    const visits = Math.round(tables.length * between(1.5, 2) * busy);
    let orderNo = 0;
    let billNo = 0;
    const starts = Array.from({ length: visits }, () => {
      let x = rand() * HOURS.reduce((a, b) => a + b, 0);
      let h = 0;
      while ((x -= HOURS[h]) > 0 && h < HOURS.length - 1) h++;
      return (h + rand()) * 3600;
    }).sort((a, b) => a - b);

    for (const start of starts) {
      const mark = { lengths: all.map((x) => x.length), orderNo, billNo };
      const visitId = randomUUID();
      const table = tables[Math.floor(rand() * tables.length)];
      const opened = at(opening, start);
      const hour = 8 + Math.floor(start / 3600);
      const rounds = rand() < 0.55 ? 1 : rand() < 0.75 ? 2 : 3;
      const evening = hour >= 18 && hour <= 22;
      const lines: {
        id: string;
        unitPaisa: number;
        quantity: number;
        order: string;
        item: string;
        name: string;
        nameUr: string | null;
      }[] = [];
      let t = opened;
      let last = opened;
      for (let r = 0; r < rounds; r++) {
        const qr = rand() < 0.68;
        const orderId = randomUUID();
        const cancelled = rand() < 0.025;
        const n = 1 + Math.floor(rand() * (qr ? 4 : 3));
        let total = 0;
        for (let k = 0; k < n; k++) {
          const item = pickItem(hour);
          const v = item.variants.length ? item.variants[rand() < 0.7 ? 0 : item.variants.length - 1] : null;
          const quantity = rand() < 0.7 ? 1 : 2;
          const unit = v?.pricePaisa ?? item.pricePaisa;
          const id = randomUUID();
          total += unit * quantity;
          I.push({
            id,
            org_id: ctx.orgId,
            order_id: orderId,
            menu_item_id: item.id,
            variant_id: v?.id ?? null,
            name_en: item.nameEn,
            name_ur: item.nameUr,
            variant_name_en: v?.nameEn ?? null,
            unit_price_paisa: unit,
            quantity,
            station_id: item.stationId,
            sort_order: k,
          });
          if (!cancelled)
            lines.push({
              id,
              unitPaisa: unit,
              quantity,
              order: orderId,
              item: id,
              name: v ? `${item.nameEn} · ${v.nameEn}` : item.nameEn,
              nameUr: item.nameUr,
            });
        }
        const accept = between(20, evening ? 140 : 80);
        const cook = between(360, evening ? 1300 : 900);
        const serve = between(30, evening ? 200 : 120);
        const served = at(t, accept + cook + serve);
        O.push({
          ...base,
          id: orderId,
          session_id: visitId,
          table_id: table.id,
          order_number: ++orderNo,
          business_date: date,
          source: qr ? 'guest_qr' : 'staff',
          placed_by_user_id: qr ? null : (waiters[0]?.userId ?? null),
          status: cancelled ? 'CANCELLED' : 'SERVED',
          cancel_reason: cancelled
            ? ['Guest changed their mind', 'Item ran out', 'Wrong table'][Math.floor(rand() * 3)]
            : null,
          menu_version_id: menu.versionId,
          config_version: version,
          idempotency_key: orderId,
          items_total_paisa: total,
          is_first: r === 0,
          submitted_at: t,
          accepted_at: cancelled ? null : at(t, accept),
          preparing_at: cancelled ? null : at(t, accept + 20),
          ready_at: cancelled ? null : at(t, accept + cook),
          served_at: cancelled ? null : served,
          cancelled_at: cancelled ? at(t, 90) : null,
          created_at: t,
          updated_at: served,
        });
        last = served;
        t = at(served, between(400, 1500));
      }
      if (rand() < 0.55) {
        const asked = at(opened, between(300, 2400));
        const ack = at(asked, between(15, evening ? 160 : 75));
        const rid = randomUUID();
        const who = waiters.length ? waiters[Math.floor(rand() * waiters.length)]!.userId : null;
        R.push({
          ...base,
          id: rid,
          session_id: visitId,
          table_id: table.id,
          type: ['call_waiter', 'water', 'cutlery', 'napkins'][Math.floor(rand() * 4)],
          status: 'completed',
          created_at: asked,
          acknowledged_at: ack,
          completed_at: at(ack, between(60, 240)),
        });
        T.push({
          ...base,
          type: 'service_request',
          ref_type: 'service_request',
          ref_id: rid,
          table_id: table.id,
          status: 'COMPLETED',
          assigned_to: who,
          accepted_at: ack,
          completed_at: at(ack, 120),
          created_at: asked,
        });
      }
      const askedBill = at(last, between(300, 1800));
      const issued = at(askedBill, between(60, evening ? 300 : 180));
      const paid = at(issued, between(60, 420));
      const closed = at(paid, between(30, 400));
      if (closed.getTime() > cutoff) {
        all.forEach((x, k) => (x.length = mark.lengths[k]));
        ({ orderNo, billNo } = mark);
        continue;
      }
      V.push({
        ...base,
        id: visitId,
        table_id: table.id,
        status: 'CLOSED',
        opened_via: 'guest',
        config_version: version,
        guest_count: 1 + Math.floor(rand() * 5),
        bill_requested_at: askedBill,
        paid_at: paid,
        closed_at: closed,
        last_activity_at: closed,
        created_at: opened,
        updated_at: closed,
      });
      if (!lines.length) continue;
      const audit = (action: string, entityType: string, entityId: string, reason: string, when: Date, who: { userId?: string } | null, name: string | null) =>
        AU.push({ ...base, actor_type: 'staff', actor_id: who?.userId ?? null, actor_name: name, action, entity_type: entityType, entity_id: entityId, before: null, after: null, reason, ip_hash: null, user_agent: null, support_session_id: null, via_demo: false, created_at: when });
      // Yesterday, once: a manager closes a table whose food was served and never paid for.
      const leak = date === leakDay && leaks < 2 && hour >= 19 ? ++leaks : 0;
      if (leak === 1) {
        audit('visit.close_override', 'visit', visitId, 'Guest left without paying', closed, manager, managerName);
        continue;
      }
      const billId = randomUUID();
      const m = rand();
      const method = m < 0.48 ? 'cash' : m < 0.7 ? 'card_counter' : 'static_qr';
      const input = {
        lines: lines.map((l) => ({ id: l.id, unitPaisa: l.unitPaisa, quantity: l.quantity })),
        // A normal day has a few 10% discounts; yesterday the cashier gave many more (D-71).
        adjustments: rand() < (date === leakDay ? 0.4 : 0.06) ? [{ type: 'discount_percent' as const, value: 1000 }] : [],
        serviceChargeBps: config.billing.serviceCharge.enabled ? config.billing.serviceCharge.rateBps : 0,
        tax: { rateBps: method === 'cash' ? 1600 : 800, inclusive: false, baseIncludesServiceCharge: false },
        rounding: config.billing.rounding,
      };
      const r = calculateBill(input);
      B.push({
        ...base,
        id: billId,
        session_id: visitId,
        bill_number: ++billNo,
        business_date: date,
        status: leak === 2 ? 'VOIDED' : 'PAID',
        mode: 'internal',
        subtotal_paisa: r.subtotalPaisa,
        discount_paisa: r.discountPaisa,
        service_charge_paisa: r.serviceChargePaisa,
        tax_paisa: r.taxPaisa,
        rounding_paisa: r.roundingPaisa,
        total_paisa: r.totalPaisa,
        paid_paisa: leak === 2 ? 0 : r.totalPaisa,
        tax_basis_method: method,
        calc_input: JSON.stringify({ ...input, taxIsIncluded: r.taxIsIncluded }),
        receipt_token: randomToken(24),
        issued_at: issued,
        issued_by: cashier?.userId ?? null,
        paid_at: leak === 2 ? null : paid,
        voided_at: leak === 2 ? paid : null,
        void_reason: leak === 2 ? 'Entered on the wrong table' : null,
        created_at: issued,
        updated_at: paid,
      });
      if (leak === 2) audit('bill.void', 'bill', billId, 'Entered on the wrong table', paid, manager, managerName);
      if (input.adjustments.length)
        A.push({ org_id: ctx.orgId, bill_id: billId, type: 'discount_percent', value: 1000, amount_paisa: r.discountPaisa, reason: 'Regular guest', source: 'staff', applied_by: cashier?.userId ?? null, created_at: issued });
      lines.forEach((l, k) =>
        L.push({
          org_id: ctx.orgId,
          bill_id: billId,
          order_id: l.order,
          order_item_id: l.item,
          description_en: l.name,
          description_ur: l.nameUr,
          quantity: l.quantity,
          unit_price_paisa: l.unitPaisa,
          line_total_paisa: l.unitPaisa * l.quantity,
          sort_order: k,
        }),
      );
      if (r.totalPaisa > 0 && leak !== 2)
        P.push({
          ...base,
          bill_id: billId,
          method_type: method,
          amount_paisa: r.totalPaisa,
          status: 'SUCCEEDED',
          verified_by: cashier?.userId ?? null,
          verified_at: paid,
          verification_source: 'staff',
          idempotency_key: billId,
          created_at: issued,
          updated_at: paid,
        });
      if (rand() < 0.3) {
        const rating = rand() < 0.62 ? 5 : rand() < 0.65 ? 4 : rand() < 0.75 ? 3 : 2;
        const said = rand() < 0.45 ? COMMENTS[rating][Math.floor(rand() * COMMENTS[rating].length)] : null;
        F.push({ ...base, session_id: visitId, rating, comment: said, created_at: closed });
      }
    }
    C.push({ ...base, business_date: date, last_order_number: orderNo, last_bill_number: billNo });
  }

  const sql = rawSql();
  const insert = async (table: string, rows: Record<string, unknown>[]) => {
    for (let k = 0; k < rows.length; k += 400)
      await sql`insert into ${sql(table)} ${sql(rows.slice(k, k + 400) as never)}`;
  };
  await insert('table_sessions', V);
  await insert('orders', O);
  await insert('order_items', I);
  await insert('bills', B);
  await insert('bill_lines', L);
  await insert('payment_attempts', P);
  await insert('service_requests', R);
  await insert('staff_tasks', T);
  await insert('guest_feedback', F);
  await insert('bill_adjustments', A);
  await insert('audit_logs', AU);
  await insert('branch_counters', C);
  for (let d = days; d >= 0; d--) await rollupDay(ctx, addDays(today, -d));
  return { orders: O.length };
}
