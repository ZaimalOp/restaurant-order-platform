import { beforeAll, describe, expect, it } from 'vitest';

import { clock } from '@/core/time';
import { branchComparison, exportCsv, report, rollupDay, today, toCsv } from '@/modules/analytics';
import { listAudit } from '@/modules/audit';
import { ticketsOfOrder } from '@/modules/kitchen';
import { issueBill, recordPayment } from '@/pipeline/billing';
import { ticketAction } from '@/pipeline/kitchen';
import { placeOrder, staffCancelOrder } from '@/pipeline/orders';
import { closeVisit, markServed } from '@/pipeline/visits';
import { line, makeOrg, newKey, type TestBranch, type TestOrg } from '../fixtures/tenants';

let org: TestOrg;
let b: TestBranch;
const DAY = '2026-11-18';

/** One complete visit with exact times, so every figure can be checked by hand. */
async function visit(at: Date, i: { acceptS: number; cookS: number; serveS: number; source: 'staff' | 'guest_qr'; item: string }) {
  clock.set(at);
  const waiter = await b.ctx('waiter');
  const k = await b.ctx('kitchen');
  const { order, visit: v } = await placeOrder(waiter, { tableId: b.tables[0], input: { idempotencyKey: newKey(), lines: [line(b, i.item)] }, source: i.source });
  const [t] = await ticketsOfOrder(k, order.id);
  clock.advance(i.acceptS * 1000);
  await ticketAction(k, t.id, 'acknowledge');
  await ticketAction(k, t.id, 'start');
  clock.advance(i.cookS * 1000);
  await ticketAction(k, t.id, 'ready');
  clock.advance(i.serveS * 1000);
  await markServed(waiter, order.id);
  const c = await b.ctx('cashier');
  const bill = await issueBill(c, v.id, 'cash');
  clock.advance(60_000);
  await recordPayment(c, { billId: bill.id, method: 'cash', amountPaisa: bill.totalPaisa, idempotencyKey: newKey() });
  await closeVisit(c, v.id, { override: false, billingEnabled: true });
}

beforeAll(async () => {
  org = await makeOrg({ config: { session: { opening: 'guest_auto' } } });
  b = org.one;
  const start = new Date('2026-11-18T09:00:00Z').getTime(); // 14:00 in Lahore
  for (let n = 0; n < 24; n++) await visit(new Date(start + n * 10 * 60_000), { acceptS: 30 + n, cookS: 300, serveS: 45, source: n % 3 === 0 ? 'staff' : 'guest_qr', item: n % 3 === 0 ? b.item.chai : b.item.burger });
  clock.set(new Date(start + 5 * 3_600_000));
  const { order } = await placeOrder(await b.ctx('waiter'), { tableId: b.tables[1], input: { idempotencyKey: newKey(), lines: [line(b, b.item.fries)] }, source: 'staff' });
  await staffCancelOrder(await b.ctx('cashier'), order.id, 'Guest left early');
  await rollupDay(await b.ctx(), DAY);
  clock.set(undefined);
});

describe('metrics match their definitions', () => {
  it('counts, money and averages', async () => {
    const r = await report(await b.ctx(), DAY, DAY);
    expect(r.totals).toMatchObject({ orders: 24, qrOrders: 16, staffOrders: 8, cancellations: 1, grossPaisa: 16 * 89_000 + 8 * 25_000 });
    expect(r.totals.aovPaisa).toBe(Math.round((16 * 89_000 + 8 * 25_000) / 24));
    // 16 and 8 are both below the minimum sample of 20.
    expect(r.totals.aovQrPaisa).toBeNull();
    expect(r.totals.aovStaffPaisa).toBeNull();
    expect(r.items.map((i) => [i.name, i.quantity])).toEqual([['Zinger Burger', 16], ['Doodh Patti', 8]]);
    expect(r.methods).toEqual([{ method: 'cash', count: 24, paisa: 16 * 89_000 + 8 * 25_000 }]);
    expect(r.cancellations).toEqual([{ reason: 'Guest left early', n: 1 }]);
  });
  it('median and p90 of each step', async () => {
    const { timings: t } = await report(await b.ctx(), DAY, DAY);
    expect(t.submit_accept).toEqual({ n: 24, median: 42, p90: 51 }); // 30..53 s
    expect(t.accept_ready).toEqual({ n: 24, median: 300, p90: 300 });
    expect(t.ready_served).toEqual({ n: 24, median: 45, p90: 45 });
    expect(t.issue_paid).toEqual({ n: 24, median: 60, p90: 60 });
    expect(t.request_ack).toEqual({ n: 0, median: null, p90: null });
  });
  it('hours are local: 14:00 to 18:00 in Lahore', async () => {
    const r = await report(await b.ctx(), DAY, DAY);
    expect([...new Set(r.heat.map((h) => h.hour))].sort((x, y) => x - y)).toEqual([14, 15, 16, 17]);
  });
  it('a new branch says "not enough data" and other restaurants see nothing', async () => {
    const empty = await report(await org.two.ctx(), DAY, DAY);
    expect(empty.totals).toMatchObject({ orders: 0, aovPaisa: null });
    expect(Object.values(empty.timings).every((x) => x.median === null)).toBe(true);
    const other = await makeOrg({ oneBranch: true });
    expect((await report(await other.one.ctx(), DAY, DAY)).items).toEqual([]);
    expect((await branchComparison(await other.orgCtx(), DAY, DAY)).map((x) => x.orders)).toEqual([0]);
  });
  it('compares branches and exports CSV safely', async () => {
    const cmp = await branchComparison(await org.orgCtx(), DAY, DAY);
    expect(cmp.map((x) => [x.slug, x.orders])).toEqual([['one', 24], ['two', 0]]);
    const csv = await exportCsv(await b.ctx(), 'items', DAY, DAY);
    expect(csv).toContain('Zinger Burger,Burgers,16,14240.00');
    expect(toCsv([['=HYPERLINK("x")', 'a,b', 'say "hi"']])).toContain(`"'=HYPERLINK(""x"")","a,b","say ""hi"""`);
  });
  it('today is live and the audit trail names who did what', async () => {
    expect(await today(await b.ctx())).toMatchObject({ orders: expect.any(Number), openBills: 0 });
    const log = await listAudit(await b.ctx(), { action: 'order.cancel' });
    expect(log[0]).toMatchObject({ action: 'order.cancel', reason: 'Guest left early', actor: 'cashier one' });
    const other = await makeOrg({ oneBranch: true });
    expect((await listAudit(await other.orgCtx(), { limit: 200 })).every((x) => x.reason !== 'Guest left early')).toBe(true);
  });
});
