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

describe('takeaway and order-ahead (D-60)', () => {
  afterEach(() => clock.set(undefined));
  async function counter() {
    const { ensureTakeawayPoint } = await import('@/modules/floor');
    await setConfig(b, { takeaway: { enabled: true, orderAhead: true, leadMinutes: 20, aheadHours: 8 } });
    return (await ensureTakeawayPoint(await b.ctx())).token;
  }
  async function takeaway(token: string, device: string, pickup: { name: string; at?: string | null } | null, lines = [line(b, b.item.burger)]) {
    const s = await resolveGuest(token, device);
    return placeOrder(s.ctx, { tableId: s.table.id, input: { idempotencyKey: newKey(), lines, ...(pickup ? { pickup } : {}) }, source: 'guest_qr', device: { hash: s.device, locale: 'en' } });
  }

  it('every guest at the counter has a visit of their own, with a name and a pickup time', async () => {
    const token = await counter();
    expect((await counter()) === token).toBe(true); // made once
    clock.set(new Date('2026-11-27T12:00:00+05:00'));
    const a = await takeaway(token, 'phone-a', { name: 'Ayesha', at: '2026-11-27T13:00:00+05:00' });
    const z = await takeaway(token, 'phone-b', { name: 'Zain' });
    expect(a.visit.id).not.toBe(z.visit.id);
    expect(a.visit).toMatchObject({ kind: 'takeaway', pickupName: 'Ayesha' });
    expect(a.visit.pickupAt?.toISOString()).toBe('2026-11-27T08:00:00.000Z');
    // The same phone orders more into its own visit, without giving the name again.
    const again = await takeaway(token, 'phone-a', null, [line(b, b.item.fries)]);
    expect(again.visit.id).toBe(a.visit.id);
    const s = await resolveGuest(token, 'phone-b');
    expect(s.visit?.id).toBe(z.visit.id);
    expect((await guestState(s)).takeaway).toMatchObject({ name: 'Zain', at: null });
  });

  it('pickup times must be within the window, and a name is needed', async () => {
    const token = await counter();
    clock.set(new Date('2026-11-27T12:00:00+05:00'));
    await expect(takeaway(token, 'p1', null)).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(takeaway(token, 'p2', { name: 'Ali', at: '2026-11-27T12:05:00+05:00' })).rejects.toMatchObject({ code: 'VALIDATION' }); // too soon
    await expect(takeaway(token, 'p3', { name: 'Ali', at: '2026-11-27T22:00:00+05:00' })).rejects.toMatchObject({ code: 'VALIDATION' }); // too far
    await setConfig(b, { takeaway: { orderAhead: false } });
    await expect(takeaway(token, 'p4', { name: 'Ali', at: '2026-11-27T13:00:00+05:00' })).rejects.toMatchObject({ code: 'VALIDATION' });
    await setConfig(b, { takeaway: { enabled: false } });
    await expect(takeaway(token, 'p5', { name: 'Ali' })).rejects.toMatchObject({ code: 'ORDERING_CLOSED' });
  });

  it('the kitchen and the cashier see the name; counter orders from staff each start a new visit', async () => {
    const token = await counter();
    const { visit } = await takeaway(token, 'phone-a', { name: 'Ayesha' });
    const { kitchenBoard, cashierBoard } = await import('@/pipeline/views');
    const k = await kitchenBoard(await b.ctx('kitchen'));
    expect(k.tickets.find((t) => t.takeaway)?.takeaway).toMatchObject({ name: 'Ayesha', at: null });
    const s = await resolveGuest(token, 'staff-x');
    const staff = async () => placeOrder(await b.ctx('waiter'), { tableId: s.table.id, input: { idempotencyKey: newKey(), lines: [line(b, b.item.chai)] }, source: 'staff' });
    const [one, two] = [await staff(), await staff()];
    expect(new Set([visit.id, one.visit.id, two.visit.id]).size).toBe(3);
    const board = await cashierBoard(await cashier());
    expect(board.tables.filter((t) => t.tableId === s.table.id).map((t) => t.visitId).filter(Boolean)).toHaveLength(3);
    const { floorView } = await import('@/pipeline/views');
    const floor = (await floorView(await b.ctx())).tables.filter((t) => t.tableId === s.table.id);
    expect(floor).toHaveLength(4); // the counter itself, then each takeaway visit
    expect(floor.find((t) => t.visitId === visit.id)).toMatchObject({ id: visit.id, takeaway: { name: 'Ayesha' } });
  });
});

describe('payments that confirm themselves (D-61)', () => {
  const CREDS = { merchantId: 'MC12345', password: 'pw-123', integritySalt: 'salt-abc' };
  async function jazzMethod(key = 'jazzcash', creds: Record<string, string> = CREDS) {
    const { withTx } = await import('@/core/db');
    const { sealSecret } = await import('@/core/auth/totp');
    const { env } = await import('@/core/env');
    const { savePaymentMethod } = await import('@/modules/config');
    const ctx = await b.ctx();
    const row = await withTx((tx) => savePaymentMethod(tx, ctx, { methodType: 'provider', labelEn: 'Pay online', enabled: true, providerKey: key, details: { sealedCredentials: sealSecret(env().GUEST_COOKIE_SECRET, JSON.stringify(creds)), sandbox: true } }));
    await setConfig(b, { payments: { methods: [{ type: 'cash' }, { type: 'provider', configId: row.id }] } });
    return row.id;
  }
  async function issued() {
    const { visit, order } = await place([line(b, b.item.burger)]);
    await serve(order.id);
    return issueBill(await cashier(), visit.id, 'cash');
  }

  it('a correctly signed JazzCash notification settles the bill; a wrong key or amount does not', async () => {
    const { jazzcashHash } = await import('@/modules/payments');
    const { getBill } = await import('@/modules/billing');
    const { handleProviderWebhook, startProviderPayment } = await import('@/pipeline/billing');
    const methodId = await jazzMethod();
    const bill = await issued();
    const s = await guest();
    const { display } = (await startProviderPayment(s.ctx, { billId: bill.id, methodConfigId: methodId, idempotencyKey: newKey() })) as { display: { type: string; url: string; fields: Record<string, string> } };
    expect(display).toMatchObject({ type: 'form' });
    expect(display.url).toContain('sandbox.jazzcash.com.pk');
    expect(display.fields.pp_SecureHash).toBe(jazzcashHash(display.fields, CREDS.integritySalt));
    const ipn = (f: Record<string, string>, salt: string) => new URLSearchParams({ ...f, pp_SecureHash: jazzcashHash(f, salt) }).toString();
    const base = { pp_TxnRefNo: display.fields.pp_TxnRefNo, pp_Amount: display.fields.pp_Amount, pp_TxnCurrency: 'PKR', pp_BillReference: display.fields.pp_BillReference, pp_ResponseCode: '000' };
    await expect(handleProviderWebhook('jazzcash', new Headers(), ipn(base, 'not-the-salt'))).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(await handleProviderWebhook('jazzcash', new Headers(), ipn({ ...base, pp_Amount: '1' }, CREDS.integritySalt))).toBe('mismatch');
    expect((await getBill(await cashier(), bill.id)).status).toBe('ISSUED');
    expect(await handleProviderWebhook('jazzcash', new Headers(), ipn({ ...base, pp_ResponseCode: '000', pp_RetreivalReferenceNo: 'x' }, CREDS.integritySalt))).toBe('processed');
    expect((await getBill(await cashier(), bill.id)).status).toBe('PAID');
  });

  it('the status job settles a waiting payment only when the provider itself says it is paid', async () => {
    const { registerPaymentProvider, getAttempt } = await import('@/modules/payments');
    const { pollProviderAttempt, startProviderPayment } = await import('@/pipeline/billing');
    let answer: 'PENDING' | 'SUCCEEDED' = 'PENDING';
    registerPaymentProvider({
      key: 'fake-inquiry',
      capabilities: { dynamicQr: false, webhook: false, statusInquiry: true, refund: false },
      fields: [{ key: 'merchantId', secret: false }],
      createPayment: async () => ({ providerRef: `fake_${newKey()}`, display: { type: 'instructions' } }),
      verifyWebhook: async () => ({ valid: false }),
      getStatus: async (_ref, account) => ({ status: account?.creds.merchantId === 'M1' ? answer : 'PENDING' }),
    });
    const methodId = await jazzMethod('fake-inquiry', { merchantId: 'M1' });
    const bill = await issued();
    const s = await guest();
    const { attempt } = await startProviderPayment(s.ctx, { billId: bill.id, methodConfigId: methodId, idempotencyKey: newKey() });
    const ref = { providerKey: 'fake-inquiry', providerRef: attempt.providerReference! };
    expect(await pollProviderAttempt(ref)).toBe('pending');
    answer = 'SUCCEEDED';
    expect(await pollProviderAttempt(ref)).toBe('processed');
    expect(await getAttempt(await cashier(), attempt.id)).toMatchObject({ status: 'SUCCEEDED', verificationSource: 'provider_inquiry' });
    expect(await pollProviderAttempt(ref)).toBe('duplicate');
  });

  it('a provider needing credentials cannot start without them, and they never reach the browser', async () => {
    const { startProviderPayment } = await import('@/pipeline/billing');
    const { withTx } = await import('@/core/db');
    const { savePaymentMethod } = await import('@/modules/config');
    const ctx = await b.ctx();
    const row = await withTx((tx) => savePaymentMethod(tx, ctx, { methodType: 'provider', labelEn: 'JazzCash', enabled: true, providerKey: 'jazzcash', details: {} }));
    await setConfig(b, { payments: { methods: [{ type: 'cash' }, { type: 'provider', configId: row.id }] } });
    const bill = await issued();
    await expect(startProviderPayment((await guest()).ctx, { billId: bill.id, methodConfigId: row.id, idempotencyKey: newKey() })).rejects.toMatchObject({ code: 'VALIDATION' });
    await jazzMethod();
    expect(JSON.stringify(await guestState(await guest()))).not.toContain('salt-abc');
  });
});

describe('stock and recipe costing (D-62)', () => {
  async function kitchenStock(onHand: number) {
    const inv = await import('@/modules/inventory');
    await setConfig(b, { inventory: { enabled: true, autoSoldOut: true } });
    const ctx = await b.ctx();
    const chicken = await inv.saveStockItem(ctx, { nameEn: 'Chicken', unit: 'g', costPer1000Paisa: 90_000, lowAt: 500 });
    const bun = await inv.saveStockItem(ctx, { nameEn: 'Bun', unit: 'pc', costPer1000Paisa: 3_000_000 });
    await inv.saveRecipe(ctx, b.item.burger, [
      { variantId: null, stockItemId: chicken.id, quantity: 150 },
      { variantId: null, stockItemId: bun.id, quantity: 1 },
    ]);
    await inv.moveStock(ctx, { stockItemId: chicken.id, kind: 'count', quantity: onHand });
    await inv.moveStock(ctx, { stockItemId: bun.id, kind: 'receive', quantity: 100 });
    return { inv, chicken, bun };
  }
  const level = async (inv: typeof import('@/modules/inventory'), id: string) => (await inv.stockOverview(await b.ctx())).items.find((i) => i.id === id)!;

  it('an order sent to the kitchen takes its ingredients once; a cancelled one gives them back', async () => {
    const { inv, chicken, bun } = await kitchenStock(1000);
    const { order } = await place([line(b, b.item.burger, 2)]);
    await drain();
    await drain();
    expect((await level(inv, chicken.id)).onHand).toBe(700);
    expect((await level(inv, bun.id)).onHand).toBe(98);
    const { staffCancelOrder } = await import('@/pipeline/orders');
    await staffCancelOrder(await b.ctx('branch_manager'), order.id, 'Guest left');
    await drain();
    expect((await level(inv, chicken.id)).onHand).toBe(1000);
  });

  it('running out marks the dishes that need it sold out; the dish cost comes from the recipe', async () => {
    const { inv, chicken } = await kitchenStock(200);
    await place([line(b, b.item.burger, 2)]);
    await drain();
    expect((await level(inv, chicken.id)).onHand).toBe(-100);
    const { soldOutIds } = await import('@/modules/menu');
    expect((await soldOutIds(await b.ctx())).has(b.item.burger)).toBe(true);
    const costs = await inv.dishCosts(await b.ctx());
    expect(costs.get(`${b.item.burger}|`)).toBe(13_500 + 3_000); // 150 g at Rs 900/kg + one Rs 30 bun
  });

  it('a delivery with its price updates the average cost; a count sets the level', async () => {
    const { inv, chicken } = await kitchenStock(1000);
    await inv.moveStock(await b.ctx(), { stockItemId: chicken.id, kind: 'receive', quantity: 1000, paidPaisa: 110_000 });
    expect((await level(inv, chicken.id)).costPer1000Paisa).toBe(100_000); // (1 kg at 900 + 1 kg at 1,100) / 2
    await inv.moveStock(await b.ctx(), { stockItemId: chicken.id, kind: 'count', quantity: 1500 });
    expect((await level(inv, chicken.id)).onHand).toBe(1500);
    await expect(inv.moveStock(await b.ctx(), { stockItemId: chicken.id, kind: 'waste', quantity: 0 })).rejects.toMatchObject({ code: 'VALIDATION' });
  });
});

describe('owner insights (D-63)', () => {
  it('counts deals, takeaway, stamp cards and food cost for the period', async () => {
    const { insights } = await import('@/modules/analytics');
    const { businessDate } = await import('@/core/time');
    const { order } = await place([line(b, b.item.burger, 3), line(b, b.item.chai)]);
    await serve(order.id);
    const c = await cashier();
    const today = businessDate(clock.now(), c.branch.businessDayStartsAt, c.branch.timezone);
    const r = await insights(c, today, today);
    expect(r.dishes.map((x) => x.id).sort()).toEqual([b.item.burger, b.item.chai].sort());
    expect(r.dishes.find((x) => x.id === b.item.burger)).toMatchObject({ quantity: 3, class: 'star' });
    expect(r).toMatchObject({ deals: { lines: 0 }, takeaway: { orders: 0, total: 1 }, stock: { foodCostBps: null } });
  });
});

describe('stock: extras and single items (D-65)', () => {
  it('extras use their own recipe; a line cancelled before cooking gives back only its share', async () => {
    const inv = await import('@/modules/inventory');
    const { cancelOrderItem, staffCancelOrder } = await import('@/pipeline/orders');
    await setConfig(b, { inventory: { enabled: true, autoSoldOut: false } });
    const ctx = await b.ctx();
    const chicken = await inv.saveStockItem(ctx, { nameEn: 'Chicken', unit: 'g', costPer1000Paisa: 90_000 });
    const cheese = await inv.saveStockItem(ctx, { nameEn: 'Cheese slice', unit: 'pc', costPer1000Paisa: 4_000_000 });
    await inv.saveRecipe(ctx, b.item.burger, [{ variantId: null, stockItemId: chicken.id, quantity: 150 }]);
    const cheeseOption = b.menu.items.find((i) => i.id === b.item.burger)!.groups.flatMap((g) => g.options).find((o) => o.nameEn === 'Cheese')!;
    await inv.saveOptionRecipe(ctx, cheeseOption.id, [{ stockItemId: cheese.id, quantity: 1 }]);
    await inv.moveStock(ctx, { stockItemId: chicken.id, kind: 'count', quantity: 1000 });
    await inv.moveStock(ctx, { stockItemId: cheese.id, kind: 'count', quantity: 10 });
    const lvl = async (id: string) => (await inv.stockOverview(await b.ctx())).items.find((i) => i.id === id)!.onHand;

    const { order } = await place([line(b, b.item.burger, 2, { options: ['Cheese'] }), line(b, b.item.burger, 1)]);
    await drain();
    expect([await lvl(chicken.id), await lvl(cheese.id)]).toEqual([550, 8]);
    const withCheese = order.items.find((i) => i.quantity === 2)!;
    await cancelOrderItem(await b.ctx('branch_manager'), { orderId: order.id, orderItemId: withCheese.id, reason: 'Changed mind', by: 'staff' });
    await drain();
    expect([await lvl(chicken.id), await lvl(cheese.id)]).toEqual([850, 10]);
    await staffCancelOrder(await b.ctx('branch_manager'), order.id, 'Guest left');
    await drain();
    expect([await lvl(chicken.id), await lvl(cheese.id)]).toEqual([1000, 10]); // only what was still out
  });

  it('food already being made is waste: cancelling it does not put stock back', async () => {
    const inv = await import('@/modules/inventory');
    const { staffCancelOrder } = await import('@/pipeline/orders');
    await setConfig(b, { inventory: { enabled: true, autoSoldOut: false } });
    const ctx = await b.ctx();
    const chicken = await inv.saveStockItem(ctx, { nameEn: 'Chicken', unit: 'g', costPer1000Paisa: 90_000 });
    await inv.saveRecipe(ctx, b.item.burger, [{ variantId: null, stockItemId: chicken.id, quantity: 150 }]);
    await inv.moveStock(ctx, { stockItemId: chicken.id, kind: 'count', quantity: 1000 });
    const { order } = await place([line(b, b.item.burger)]);
    await drain();
    const k = await b.ctx('kitchen');
    for (const t of await ticketsOfOrder(k, order.id)) for (const a of ['acknowledge', 'start'] as const) await ticketAction(k, t.id, a);
    await staffCancelOrder(await b.ctx('branch_manager'), order.id, 'Guest left');
    await drain();
    expect((await inv.stockOverview(await b.ctx())).items.find((i) => i.id === chicken.id)!.onHand).toBe(850);
  });
});

describe('"guest says they paid" tasks (D-66)', () => {
  async function qrClaim() {
    const { withTx } = await import('@/core/db');
    const { savePaymentMethod } = await import('@/modules/config');
    const { claimPayment } = await import('@/pipeline/billing');
    const ctx = await b.ctx();
    const qr = await withTx((tx) => savePaymentMethod(tx, ctx, { methodType: 'static_qr', labelEn: 'Raast', enabled: true, details: { accountTitle: 'Test', qrImagePath: 'x.png' } }));
    await setConfig(b, { payments: { methods: [{ type: 'cash' }, { type: 'card_counter' }, { type: 'static_qr', configId: qr.id }] } });
    const { visit, order } = await place([line(b, b.item.burger)]);
    await serve(order.id);
    const bill = await issueBill(await cashier(), visit.id, 'static_qr');
    const attempt = await claimPayment((await guest()).ctx, { billId: bill.id, methodConfigId: qr.id, idempotencyKey: newKey() });
    await drain();
    expect((await waiterHome(await b.ctx('waiter'))).tasks.some((t) => t.type === 'verify_payment')).toBe(true);
    return { visit, bill, attempt };
  }

  it('the bill paid another way removes the task', async () => {
    const { bill } = await qrClaim();
    await recordPayment(await cashier(), { billId: bill.id, method: 'cash', amountPaisa: bill.totalPaisa, idempotencyKey: newKey() });
    expect((await waiterHome(await b.ctx('waiter'))).tasks.some((t) => t.type === 'verify_payment')).toBe(false);
    expect((await liveTasks(await b.ctx())).some((t) => t.type === 'verify_payment')).toBe(false);
  });

  it('a stale task left from before is hidden even if its row is still open', async () => {
    const { bill, attempt } = await qrClaim();
    const { rawSql } = await import('@/core/db');
    await rawSql()`update payment_attempts set status = 'CANCELLED' where id = ${attempt.id}`; // as old data had it
    expect((await waiterHome(await b.ctx('waiter'))).tasks.some((t) => t.type === 'verify_payment')).toBe(false);
    void bill;
  });
});

describe('the guest chooses how to pay when asking for the bill (D-67)', () => {
  async function taxByMethod() {
    const { withTx } = await import('@/core/db');
    const { saveTaxProfile } = await import('@/modules/config');
    const ctx = await b.ctx();
    const tax = await withTx((tx) => saveTaxProfile(tx, ctx, { name: 'Punjab (test)', rules: { ratesBps: { default: 1600, cash: 1600, card_counter: 800 }, inclusive: false, baseIncludesServiceCharge: false } }));
    await setConfig(b, { billing: { taxProfileId: tax.id } });
  }

  it('card asked for → the cashier sees it and the bill carries 8 %; switching to cash re-prices to 16 %', async () => {
    await taxByMethod();
    const { visit, order } = await place([line(b, b.item.burger)]);
    await serve(order.id);
    const s = await guest();
    const before = (await guestState(s)).payChoice!;
    expect(before.methods.map((m) => [m.type, m.taxBps])).toEqual([
      ['cash', 1600],
      ['card_counter', 800],
    ]);
    const { requestBill } = await import('@/pipeline/visits');
    await requestBill(s.ctx, visit.id, { withRequest: false, method: 'card_counter' });
    const { visitDetail } = await import('@/pipeline/views');
    expect((await visitDetail(await cashier(), visit.id)).visit.payMethod).toBe('card_counter');
    const bill = await issueBill(await cashier(), visit.id, 'card_counter');
    expect(bill.totalPaisa).toBe(96_100); // 8 % on top, rounded to the rupee
    const state = await guestState(await guest());
    expect(state.payChoice).toMatchObject({ chosen: 'card_counter', locked: false });
    expect(state.payChoice!.methods.find((m) => m.type === 'cash')!.totalPaisa).toBe(103_200); // 16 %, rounded

    const { guestChooseMethod } = await import('@/pipeline/billing');
    expect(await guestChooseMethod((await guest()).ctx, visit.id, 'cash')).toEqual({ totalPaisa: 103_200 });
    const { getBill } = await import('@/modules/billing');
    expect(await getBill(await cashier(), bill.id)).toMatchObject({ taxBasisMethod: 'cash', totalPaisa: 103_200 });
  });

  it('no change once part is paid, and only offered methods', async () => {
    await taxByMethod();
    const { visit, order } = await place([line(b, b.item.burger)]);
    await serve(order.id);
    const { guestChooseMethod } = await import('@/pipeline/billing');
    await expect(guestChooseMethod((await guest()).ctx, visit.id, 'provider')).rejects.toMatchObject({ code: 'VALIDATION' });
    const bill = await issueBill(await cashier(), visit.id, 'cash');
    await recordPayment(await cashier(), { billId: bill.id, method: 'cash', amountPaisa: 10_000, idempotencyKey: newKey() });
    await expect(guestChooseMethod((await guest()).ctx, visit.id, 'card_counter')).rejects.toMatchObject({ code: 'CONFLICT' });
  });
});
