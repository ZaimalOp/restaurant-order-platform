import { beforeEach, describe, expect, it } from 'vitest';

import { ticketsOfOrder } from '@/modules/kitchen';
import { completeRequestTask, liveTasks } from '@/modules/service';
import { lastVisitOfDevice } from '@/modules/session';
import { issueBill, recordPayment } from '@/pipeline/billing';
import { guestState, resolveGuest } from '@/pipeline/guest';
import { ticketAction } from '@/pipeline/kitchen';
import { placeOrder } from '@/pipeline/orders';
import { waiterHome } from '@/pipeline/views';
import { closeVisit, leaveFeedback, markServed } from '@/pipeline/visits';
import { drain, line, makeOrg, newKey, setConfig, type TestBranch } from '../fixtures/tenants';

/** The growth features the founder asked for on 2026-11-29 (D-57 onward). */
let b: TestBranch;
beforeEach(async () => {
  b = (await makeOrg({ oneBranch: true, config: { session: { opening: 'guest_auto' } } })).one;
});

const cashier = () => b.ctx('cashier');
const guest = (t = 0) => resolveGuest(b.tokens[t], `d${t}`);
async function place(lines: ReturnType<typeof line>[], t = 0) {
  const s = await guest(t);
  return placeOrder(s.ctx, { tableId: s.table.id, input: { idempotencyKey: newKey(), lines }, source: 'guest_qr', device: { hash: s.device, locale: 'en' } });
}
async function serve(orderId: string) {
  const k = await b.ctx('kitchen');
  for (const t of await ticketsOfOrder(k, orderId)) for (const a of ['acknowledge', 'start', 'ready'] as const) await ticketAction(k, t.id, a);
  await markServed(await b.ctx('waiter'), orderId);
}
/** Orders, serves and pays one burger at table t; returns the paid visit as the guest sees it. */
async function paidVisit(t = 0) {
  const { visit, order } = await place([line(b, b.item.burger)], t);
  await serve(order.id);
  const bill = await issueBill(await cashier(), visit.id, 'cash');
  await recordPayment(await cashier(), { billId: bill.id, method: 'cash', amountPaisa: bill.totalPaisa, idempotencyKey: newKey() });
  const s = await guest(t);
  const v = s.visit ?? (await lastVisitOfDevice(s.ctx, s.table.id, s.device));
  return { s, visit: v! };
}

describe('feedback (D-57)', () => {
  it('a low rating while the guest is seated becomes a "check on this table" task, once', async () => {
    const { s, visit } = await paidVisit();
    expect(visit.status).toBe('PAID');
    expect(await leaveFeedback(s.ctx, { visit, rating: 2, comment: 'Fries were cold' })).toEqual({ alerted: true });
    expect(await leaveFeedback(s.ctx, { visit, rating: 1 })).toEqual({ alerted: false }); // once per visit
    await drain();
    const waiter = await b.ctx('waiter');
    const task = (await waiterHome(waiter)).tasks.find((x) => x.type === 'check_table');
    expect(task).toMatchObject({ rating: 2, note: 'Fries were cold', table: '1' });
    await completeRequestTask(waiter, task!.id);
    expect((await liveTasks(await b.ctx())).filter((x) => x.type === 'check_table')).toHaveLength(0);
  });

  it('good ratings, closed visits and the "never" setting make no task', async () => {
    const one = await paidVisit(0);
    expect(await leaveFeedback(one.s.ctx, { visit: one.visit, rating: 5 })).toEqual({ alerted: false });

    const two = await paidVisit(1);
    await closeVisit(await cashier(), two.visit.id, { override: false, billingEnabled: true });
    const closed = await lastVisitOfDevice(two.s.ctx, two.s.table.id, two.s.device);
    expect(closed?.status).toBe('CLOSED');
    expect(await leaveFeedback(two.s.ctx, { visit: closed!, rating: 1 })).toEqual({ alerted: false });

    await setConfig(b, { feedback: { alertAtOrBelow: 0 } });
    const three = await paidVisit(2);
    expect(await leaveFeedback(three.s.ctx, { visit: three.visit, rating: 1 })).toEqual({ alerted: false });
    await drain();
    expect((await liveTasks(await b.ctx())).filter((x) => x.type === 'check_table')).toHaveLength(0);
  });

  it('the review link is offered whatever the rating, and only when set', async () => {
    const { s } = await paidVisit();
    expect((await guestState(s)).feedback).toMatchObject({ ask: true, reviewUrl: null });
    await setConfig(b, { feedback: { reviewUrl: 'https://g.page/r/example/review' } });
    expect((await guestState(await guest())).feedback.reviewUrl).toBe('https://g.page/r/example/review');
  });
});
