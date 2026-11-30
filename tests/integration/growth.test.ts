import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { clock } from '@/core/time';
import { ticketsOfOrder } from '@/modules/kitchen';
import { currentMenu, saveDeal, saveItem } from '@/modules/menu';
import { publishMenu } from '@/pipeline/setup';
import { completeRequestTask, liveTasks } from '@/modules/service';
import { lastVisitOfDevice } from '@/modules/session';
import { issueBill, prepareBill, recordPayment, redeemLoyalty, undoDiscount } from '@/pipeline/billing';
import { guestState, resolveGuest } from '@/pipeline/guest';
import { ticketAction } from '@/pipeline/kitchen';
import { joinLoyalty, loyaltyOfVisit } from '@/pipeline/loyalty';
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

describe('deals and pairings (D-58)', () => {
  afterEach(() => clock.set(undefined));
  const happyHour = async () => {
    const ctx = await b.ctx();
    await saveDeal(ctx, { nameEn: 'Happy hour', nameUr: 'ہیپی آور', rateBps: 2000, days: [], fromTime: '15:00', toTime: '18:00', active: true, itemIds: [b.item.shake], categoryIds: [] });
    await publishMenu(ctx);
  };

  it('a happy hour lowers the price when the order is placed, and the bill line says why', async () => {
    await happyHour();
    clock.set(new Date('2026-11-27T16:00:00+05:00'));
    // The guest saw the old price: the server says so instead of charging something else.
    await expect(place([line(b, b.item.shake)])).rejects.toMatchObject({ code: 'PRICE_CHANGED' });
    const { visit, order } = await place([line(b, b.item.shake, 2, { seen: 44_000 }), line(b, b.item.fries)]);
    expect(order.items.find((i) => i.menuItemId === b.item.shake)).toMatchObject({ unitPricePaisa: 44_000, listUnitPaisa: 55_000, dealNameEn: 'Happy hour' });
    expect(order.items.find((i) => i.menuItemId === b.item.fries)).toMatchObject({ unitPricePaisa: 35_000, listUnitPaisa: null, dealId: null });
    expect(order.itemsTotalPaisa).toBe(2 * 44_000 + 35_000);
    await serve(order.id);
    const bill = await issueBill(await cashier(), visit.id, 'cash');
    expect(bill.subtotalPaisa).toBe(123_000);
    expect(bill.lines.find((l) => l.unitPricePaisa === 44_000)?.descriptionEn).toContain('Happy hour');
  });

  it('outside the hours, and for deals not yet published, the normal price stands', async () => {
    const ctx = await b.ctx();
    await saveDeal(ctx, { nameEn: 'Draft deal', rateBps: 5000, days: [], fromTime: null, toTime: null, active: true, itemIds: [b.item.fries], categoryIds: [] });
    clock.set(new Date('2026-11-27T16:00:00+05:00'));
    expect((await place([line(b, b.item.fries)])).order.items[0].unitPricePaisa).toBe(35_000); // not published yet
    await happyHour();
    clock.set(new Date('2026-11-27T19:00:00+05:00'));
    expect((await place([line(b, b.item.shake)], 1)).order.items[0]).toMatchObject({ unitPricePaisa: 55_000, dealId: null });
  });

  it('pairings and the normal price of a meal deal reach the published menu', async () => {
    const ctx = await b.ctx();
    const meal = await saveItem(ctx, { categoryId: b.menu.items.find((i) => i.id === b.item.burger)!.categoryId, nameEn: 'Burger meal', basePricePaisa: 110_000, compareAtPaisa: 124_000, variants: [], modifierGroupIds: [], pairedItemIds: [b.item.shake] });
    await saveItem(ctx, { id: b.item.burger, categoryId: b.menu.items.find((i) => i.id === b.item.burger)!.categoryId, nameEn: 'Zinger Burger', basePricePaisa: 89_000, pairedItemIds: [b.item.fries, b.item.shake, b.item.chai, meal.id] });
    await publishMenu(ctx);
    const menu = (await currentMenu(ctx))!.snapshot;
    expect(menu.items.find((i) => i.id === b.item.burger)?.pairs).toEqual([b.item.fries, b.item.shake, b.item.chai]); // three at most
    expect(menu.items.find((i) => i.id === meal.id)).toMatchObject({ compareAtPaisa: 124_000, pairs: [b.item.shake] });
  });
});

describe('stamp card (D-59)', () => {
  beforeEach(async () => setConfig(b, { loyalty: { enabled: true, stampsForReward: 2, minBillPaisa: 50_000, rewardPaisa: 30_000 } }));

  /** Orders a burger at table t, joins with the number, and pays. */
  async function visitWithCard(t: number, phone: string, pay = true) {
    const { visit, order } = await place([line(b, b.item.burger)], t);
    const s = await guest(t);
    const card = await joinLoyalty(s.ctx, { visit: s.visit!, phone, name: 'Ayesha', consent: true });
    await serve(order.id);
    if (!pay) return { visit, card };
    const bill = await issueBill(await cashier(), visit.id, 'cash');
    await recordPayment(await cashier(), { billId: bill.id, method: 'cash', amountPaisa: bill.totalPaisa, idempotencyKey: newKey() });
    await drain();
    return { visit, card, bill };
  }

  it('a paid visit over the minimum earns one stamp; the same number in another spelling is the same card', async () => {
    const one = await visitWithCard(0, '0300-1234567');
    expect(one.card).toMatchObject({ stamps: 0, last4: '4567', name: 'Ayesha' });
    expect((await loyaltyOfVisit(await cashier(), one.visit.id)).card).toMatchObject({ stamps: 1, ready: false });
    await drain(); // handlers run once only
    const two = await visitWithCard(1, '+92 300 1234567');
    expect((await loyaltyOfVisit(await cashier(), two.visit.id)).card).toMatchObject({ stamps: 2, ready: true });
  });

  it('a small bill earns nothing; joining after paying still counts a big one', async () => {
    const { visit, order } = await place([line(b, b.item.chai)], 2);
    const s = await guest(2);
    await joinLoyalty(s.ctx, { visit: s.visit!, phone: '03111234567', consent: true });
    await serve(order.id);
    const bill = await issueBill(await cashier(), visit.id, 'cash');
    await recordPayment(await cashier(), { billId: bill.id, method: 'cash', amountPaisa: bill.totalPaisa, idempotencyKey: newKey() });
    await drain();
    expect((await loyaltyOfVisit(await cashier(), visit.id)).card?.stamps).toBe(0);

    const late = await place([line(b, b.item.burger)], 3);
    await serve(late.order.id);
    const lateBill = await issueBill(await cashier(), late.visit.id, 'cash');
    await recordPayment(await cashier(), { billId: lateBill.id, method: 'cash', amountPaisa: lateBill.totalPaisa, idempotencyKey: newKey() });
    const s3 = await guest(3);
    const paid = (await lastVisitOfDevice(s3.ctx, s3.table.id, s3.device))!;
    expect(await joinLoyalty(s3.ctx, { visit: paid, phone: '03111234567', consent: true })).toMatchObject({ stamps: 1 });
  });

  it('the cashier spends a reward past the discount limit; once per bill; undo gives the stamps back', async () => {
    await visitWithCard(0, '03001234567');
    await visitWithCard(1, '03001234567');
    const third = await visitWithCard(2, '03001234567', false);
    const c = await cashier();
    const draft = await prepareBill(c, third.visit.id, 'cash');
    const after = await redeemLoyalty(c, draft.id); // 300 off an 890 bill: far above the cashier's 10%
    expect(after.adjustments).toEqual([expect.objectContaining({ source: 'loyalty', amountPaisa: 30_000 })]);
    expect((await loyaltyOfVisit(c, third.visit.id)).card).toMatchObject({ stamps: 0, ready: false });
    await expect(redeemLoyalty(c, draft.id)).rejects.toMatchObject({ code: 'CONFLICT' }); // one reward per bill
    await undoDiscount(c, draft.id, after.adjustments[0].id);
    expect((await loyaltyOfVisit(c, third.visit.id)).card).toMatchObject({ stamps: 2, ready: true });
    const again = await redeemLoyalty(c, draft.id);
    await expect(redeemLoyalty(c, again.id)).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('without enough stamps, or with the card switched off, nothing is taken off', async () => {
    const { visit } = await visitWithCard(0, '03001234567', false);
    const c = await cashier();
    const draft = await prepareBill(c, visit.id, 'cash');
    await expect(redeemLoyalty(c, draft.id)).rejects.toMatchObject({ code: 'VALIDATION' });
    await setConfig(b, { loyalty: { enabled: false } });
    await expect(redeemLoyalty(await cashier(), draft.id)).rejects.toMatchObject({ code: 'MODULE_DISABLED' }); // settings are read per request
  });
});
