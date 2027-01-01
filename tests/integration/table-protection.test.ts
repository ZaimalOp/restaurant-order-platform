import { beforeEach, describe, expect, it } from 'vitest';

import { ticketsOfOrder } from '@/modules/kitchen';
import { ordersOfVisit } from '@/modules/ordering';
import { liveTasks } from '@/modules/service';
import { getVisit, setGuestBlocked } from '@/modules/session';
import { issueBill, recordPayment } from '@/pipeline/billing';
import { guestState, resolveGuest } from '@/pipeline/guest';
import { joinLoyalty, loyaltyOfVisit } from '@/pipeline/loyalty';
import { approveVisit, joinWithCode, placeOrder, rejectVisit } from '@/pipeline/orders';
import { cashierBoard, floorView, visitDetail, waiterHome } from '@/pipeline/views';
import { closeVisit, createServiceRequest, moveVisit, openVisit, requestBill } from '@/pipeline/visits';
import { drain, inTx, line, makeOrg, newKey, setConfig, type TestBranch } from '../fixtures/tenants';

/** A photo of a QR code must not be enough to disturb a table or look into it (D-90). */
let b: TestBranch;
beforeEach(async () => {
  b = (await makeOrg({ oneBranch: true })).one;
});

const phone = (device: string, t = 0) => resolveGuest(b.tokens[t], device);
const state = async (device: string, t = 0) => guestState(await phone(device, t));
async function place(device: string, item = b.item.chai, t = 0) {
  const s = await phone(device, t);
  return placeOrder(s.ctx, { tableId: s.visit?.tableId ?? s.table.id, input: { idempotencyKey: newKey(), lines: [line(b, item)] }, source: 'guest_qr', device: { hash: s.device, locale: 'en' } });
}
async function join(device: string, code: string, t = 0) {
  const s = await phone(device, t);
  return joinWithCode(s.ctx, { tableId: s.table.id, deviceHash: s.device, locale: 'en', code });
}
const waiter = () => b.ctx('waiter');
/** One phone orders and the waiter says yes: the table is open. */
async function openTable(device = 'friend-1', t = 0) {
  const first = await place(device, b.item.burger, t);
  await approveVisit(await waiter(), first.visit.id);
  const code = (await state(device, t)).tableCode!;
  return { visitId: first.visit.id, orderId: first.order.id, code };
}
const wrong = (code: string) => String((Number(code) + 1) % 10_000).padStart(4, '0');

describe('a joke order from a photo of the QR code', () => {
  it('never blocks or mixes with the guest who sits there: each phone has its own card', async () => {
    const joke = await place('at-home', b.item.fries);
    const real = await place('at-table');
    expect(joke.visit.id).not.toBe(real.visit.id);
    const home = await waiterHome(await waiter());
    expect(home.approvals.map((a) => a.visitId).sort()).toEqual([joke.visit.id, real.visit.id].sort());
    expect(home.approvals.every((a) => a.joins === null && a.orders.length === 1)).toBe(true);
    // Nobody is let in yet, so the table itself is still free for staff to open.
    expect(home.tables.find((x) => x.id === b.tables[0])).toMatchObject({ visitId: null, status: 'PENDING_APPROVAL', code: null });
    expect((await state('at-table')).orders).toHaveLength(1);

    await rejectVisit(await waiter(), joke.visit.id, 'Nobody at this table', { block: true });
    await approveVisit(await waiter(), real.visit.id);
    expect((await state('at-table')).visit).toMatchObject({ id: real.visit.id, status: 'OPEN' });
    expect((await ordersOfVisit(await b.ctx(), real.visit.id)).map((o) => o.id)).toEqual([real.order.id]);
    expect(await ticketsOfOrder(await b.ctx(), joke.order.id)).toHaveLength(0);
  });

  it('is turned down with a reason the phone can read, and the phone is blocked until a manager lifts it', async () => {
    const joke = await place('at-home');
    await rejectVisit(await waiter(), joke.visit.id, 'Nobody at this table', { block: true });
    const seen = await state('at-home');
    expect(seen).toMatchObject({ visit: null, live: false });
    expect(seen.orders).toMatchObject([{ status: 'REJECTED', reason: 'Nobody at this table' }]);
    await expect(place('at-home')).rejects.toMatchObject({ code: 'GUEST_BLOCKED' });
    await expect(place('at-home', b.item.chai, 1)).rejects.toMatchObject({ code: 'GUEST_BLOCKED' }); // every table of the branch

    const { blocked } = await floorView(await b.ctx('branch_manager'));
    expect(blocked).toHaveLength(1);
    expect(blocked[0].tableId).toBe(b.tables[0]);
    await inTx(async (tx) => setGuestBlocked(tx, await b.ctx('branch_manager'), blocked[0].guestId, false));
    expect((await floorView(await b.ctx('branch_manager'))).blocked).toHaveLength(0);
    expect((await place('at-home')).order.status).toBe('PENDING_APPROVAL');
  });

  it('a refusal for another reason blocks nobody', async () => {
    const x = await place('guest');
    await rejectVisit(await waiter(), x.visit.id, 'Ordered twice');
    expect((await place('guest')).order.status).toBe('PENDING_APPROVAL');
  });

  it('cannot flood the waiter: a table holds twelve waiting phones at most', async () => {
    await Promise.all(Array.from({ length: 12 }, (_, i) => place(`p${i}`)));
    await expect(place('p12')).rejects.toMatchObject({ code: 'RATE_LIMITED' });
    expect((await place('p12', b.item.chai, 1)).order.status).toBe('PENDING_APPROVAL');
  });
});

describe('a new phone at an open table', () => {
  it('sees nothing of it: no orders, bill, code, Wi-Fi or ids', async () => {
    await setConfig(b, { wifi: { enabled: true, network: 'Cafe Guest', password: 'chai1234' } });
    const open = await openTable();
    await requestBill((await phone('friend-1')).ctx, open.visitId, { withRequest: false });
    await issueBill(await b.ctx('cashier'), open.visitId, 'cash');
    const s = await state('at-home');
    expect(s).toMatchObject({ visit: null, live: false, orders: [], bill: null, tableCode: null, wifi: null, canJoin: true, needsApproval: true });
    const text = JSON.stringify(s);
    for (const secret of [open.visitId, open.orderId, 'chai1234']) expect(text).not.toContain(secret);
    expect((await state('friend-1')).wifi).toEqual({ network: 'Cafe Guest', password: 'chai1234' });
  });

  it('a phone that only waits has no Wi-Fi and no code either', async () => {
    await setConfig(b, { wifi: { enabled: true, network: 'Cafe Guest', password: 'chai1234' } });
    await place('at-home');
    expect(await state('at-home')).toMatchObject({ live: true, wifi: null, tableCode: null, canJoin: false });
  });

  it('joins with the code: sees the orders, and its own go straight to the kitchen on the same visit', async () => {
    const open = await openTable();
    expect(open.code).toMatch(/^\d{4}$/);
    expect(await join('friend-2', open.code)).toEqual({ visitId: open.visitId, orders: 0 });
    const s = await state('friend-2');
    expect(s).toMatchObject({ live: true, tableCode: open.code, canJoin: false });
    expect(s.orders.map((o) => o.id)).toEqual([open.orderId]);
    const mine = await place('friend-2');
    expect(mine.visit.id).toBe(open.visitId);
    expect(mine.order).toMatchObject({ status: 'SUBMITTED', isFirst: false });
    expect(await join('friend-2', open.code)).toEqual({ visitId: open.visitId, orders: 0 }); // twice is fine
  });

  it('an order that waits goes to the kitchen the moment its phone gives the code', async () => {
    const open = await openTable();
    const mine = await place('friend-2', b.item.fries);
    expect(mine.visit.id).not.toBe(open.visitId);
    expect(mine.order).toMatchObject({ status: 'PENDING_APPROVAL', isFirst: false });
    expect((await state('friend-1')).orders).toHaveLength(1); // the table does not see it before
    await drain();
    expect((await liveTasks(await waiter())).filter((x) => x.type === 'approve_visit')).toHaveLength(1);
    expect(await join('friend-2', open.code)).toEqual({ visitId: open.visitId, orders: 1 });
    expect(await ticketsOfOrder(await b.ctx(), mine.order.id)).toHaveLength(1);
    expect((await state('friend-1')).orders).toHaveLength(2);
    expect((await state('friend-2')).orders).toHaveLength(2);
    await drain();
    expect((await liveTasks(await waiter())).filter((x) => x.type === 'approve_visit')).toHaveLength(0);
    expect((await waiterHome(await waiter())).approvals).toHaveLength(0);
  });

  it('a wrong code lets nobody in, and guessing stops after six tries, right ones included', async () => {
    const open = await openTable();
    for (let i = 0; i < 6; i++) await expect(join('at-home', wrong(open.code))).rejects.toMatchObject({ code: 'WRONG_CODE' });
    await expect(join('at-home', open.code)).rejects.toMatchObject({ code: 'RATE_LIMITED' });
    expect((await state('at-home')).visit).toBeNull();
    expect((await join('friend-2', open.code)).visitId).toBe(open.visitId); // the friend is not held up
  });

  it('many phones together cannot guess on: the table has its own limit', async () => {
    const open = await openTable();
    for (let i = 0; i < 15; i++) await expect(join(`bot-${i}`, wrong(open.code))).rejects.toMatchObject({ code: 'WRONG_CODE' });
    await expect(join('bot-15', open.code)).rejects.toMatchObject({ code: 'RATE_LIMITED' });
  });

  it('a blocked phone stays out even with the code; a free table has nothing to join', async () => {
    await expect(join('someone', '1234', 1)).rejects.toMatchObject({ code: 'VISIT_CLOSED' });
    const open = await openTable();
    const joke = await place('at-home');
    await rejectVisit(await waiter(), joke.visit.id, 'Nobody at this table', { block: true });
    await expect(join('at-home', open.code)).rejects.toMatchObject({ code: 'GUEST_BLOCKED' });
  });
});

describe('the waiter says yes at an open table', () => {
  it('the phone, its order, its requests and its stamp card join the visit and its bill', async () => {
    await setConfig(b, { loyalty: { enabled: true, stampsForReward: 2, minBillPaisa: 0, rewardPaisa: 30_000 } });
    const open = await openTable();
    const mine = await place('friend-2', b.item.fries);
    const s = await phone('friend-2');
    await joinLoyalty(s.ctx, { visit: s.visit!, phone: '03001234567', name: 'Guest', consent: true });
    await createServiceRequest(s.ctx, { tableId: s.table.id, visitId: s.visit!.id, type: 'water', deviceHash: s.device });
    await requestBill((await phone('friend-1')).ctx, open.visitId, { withRequest: false });

    expect((await waiterHome(await waiter())).approvals).toMatchObject([{ visitId: mine.visit.id, joins: 'BILL_REQUESTED' }]);
    expect(await approveVisit(await waiter(), mine.visit.id)).toEqual({ orders: 1, visitId: open.visitId });

    const after = await phone('friend-2');
    expect(after.visit).toMatchObject({ id: open.visitId, status: 'OPEN' });
    const seen = await guestState(after);
    expect(seen.orders).toHaveLength(2);
    expect(seen.service.requests).toHaveLength(1);
    expect((await loyaltyOfVisit(await b.ctx(), open.visitId)).card).not.toBeNull();
    expect(await getVisit(await b.ctx(), mine.visit.id)).toMatchObject({ status: 'CANCELLED' });
    const bill = await issueBill(await b.ctx('cashier'), open.visitId, 'cash');
    expect(bill.subtotalPaisa).toBe((await ordersOfVisit(await b.ctx(), open.visitId)).reduce((sum, o) => sum + o.itemsTotalPaisa, 0));
    expect(bill.lines).toHaveLength(2);
  });

  it('two phones that ordered at once end up at one table, whichever is approved first', async () => {
    const [x, y] = await Promise.all([place('friend-1'), place('friend-2', b.item.fries)]);
    const done = await Promise.all([approveVisit(await waiter(), x.visit.id), approveVisit(await waiter(), y.visit.id)]);
    expect(done[0].visitId).toBe(done[1].visitId);
    const orders = await ordersOfVisit(await b.ctx(), done[0].visitId);
    expect(orders.map((o) => o.status)).toEqual(['SUBMITTED', 'SUBMITTED']);
    expect(orders.filter((o) => o.isFirst)).toHaveLength(1);
    expect((await phone('friend-1')).visit?.id).toBe((await phone('friend-2')).visit?.id);
  });

  it('two waiters at once count once, and a refused order cannot be approved later', async () => {
    const open = await openTable();
    const mine = await place('friend-2');
    const both = await Promise.all([approveVisit(await waiter(), mine.visit.id), approveVisit(await waiter(), mine.visit.id)]);
    expect(both.map((r) => r.orders).sort()).toEqual([0, 1]);
    expect(await ordersOfVisit(await b.ctx(), open.visitId)).toHaveLength(2);
    const other = await place('at-home');
    await rejectVisit(await waiter(), other.visit.id, 'Nobody at this table');
    await expect(approveVisit(await waiter(), other.visit.id)).rejects.toMatchObject({ code: 'ILLEGAL_TRANSITION' });
  });

  it('new guests at a table whose bill is still open wait until that visit is closed', async () => {
    const open = await openTable();
    const cashier = await b.ctx('cashier');
    const bill = await issueBill(cashier, open.visitId, 'cash');
    const next = await place('next-party');
    expect(next.order.status).toBe('PENDING_APPROVAL');
    await expect(approveVisit(await waiter(), next.visit.id)).rejects.toMatchObject({ code: 'TABLE_BUSY' });
    await expect(join('next-party', open.code)).rejects.toMatchObject({ code: 'ORDERING_CLOSED' });
    await recordPayment(cashier, { billId: bill.id, method: 'cash', amountPaisa: bill.totalPaisa, idempotencyKey: newKey() });
    await closeVisit(await b.ctx(), open.visitId, { override: true, reason: 'test', billingEnabled: true });
    expect(await approveVisit(await waiter(), next.visit.id)).toEqual({ orders: 1, visitId: next.visit.id });
    expect((await state('friend-1')).visit).toMatchObject({ id: open.visitId, status: 'CLOSED' }); // still has the receipt
  });
});

describe('opening modes and the setting', () => {
  it('guest_auto and staff_opens: the table opens as before, a phone nobody let in still waits', async () => {
    await setConfig(b, { session: { opening: 'guest_auto' } });
    const first = await place('friend-1');
    expect(first.visit.status).toBe('OPEN');
    expect((await place('at-home')).visit).toMatchObject({ status: 'PENDING_APPROVAL' });
    await setConfig(b, { session: { opening: 'staff_opens' } });
    await expect(place('friend-3', b.item.chai, 1)).rejects.toMatchObject({ details: { reason: 'staff_opens' } });
    await openVisit(await waiter(), { tableId: b.tables[1], guestCount: 2 });
    expect((await place('friend-3', b.item.chai, 1)).order.status).toBe('PENDING_APPROVAL');
  });

  it('with the table code switched off any phone at the table joins, as before', async () => {
    await setConfig(b, { session: { tableCode: false } });
    const first = await place('friend-1');
    await approveVisit(await waiter(), first.visit.id);
    expect(await state('friend-2')).toMatchObject({ live: true, tableCode: null, canJoin: false, needsApproval: false });
    const mine = await place('friend-2');
    expect(mine).toMatchObject({ visit: { id: first.visit.id }, order: { status: 'SUBMITTED' } });
    expect((await visitDetail(await waiter(), first.visit.id)).visit.code).toBeNull();
  });

  it('staff order for whoever sits there; phones that wait are not approved by it', async () => {
    const waiting = await place('at-home');
    const ctx = await waiter();
    const { visitId } = { visitId: (await placeOrder(ctx, { tableId: b.tables[0], input: { idempotencyKey: newKey(), lines: [line(b, b.item.burger)] }, source: 'staff' })).visit.id };
    expect(visitId).not.toBe(waiting.visit.id);
    expect((await getVisit(ctx, waiting.visit.id)).status).toBe('PENDING_APPROVAL');
    const home = await waiterHome(ctx);
    expect(home.tables.find((x) => x.id === b.tables[0])).toMatchObject({ visitId, status: 'OPEN' });
    expect(home.tables.find((x) => x.id === b.tables[0])!.code).toMatch(/^\d{4}$/);
  });
});

describe('staff screens and moving', () => {
  it('floor and cashier show who sits there, and each waiting phone by itself', async () => {
    const open = await openTable();
    const a = await place('p-a', b.item.fries);
    const c = await place('p-b');
    const floor = (await floorView(await b.ctx('branch_manager'))).tables.find((x) => x.tableId === b.tables[0])!;
    expect(floor).toMatchObject({ visitId: open.visitId, status: 'OPEN', flags: { pending: true } });
    expect(floor.waiting.map((w) => w.visitId).sort()).toEqual([a.visit.id, c.visit.id].sort());
    expect(floor.waiting.find((w) => w.visitId === a.visit.id)).toMatchObject({ joins: true, totalPaisa: a.order.itemsTotalPaisa });
    const board = (await cashierBoard(await b.ctx('cashier'))).tables.filter((x) => x.tableId === b.tables[0]);
    expect(board.map((x) => x.visitId)).toEqual([open.visitId]);
    expect((await visitDetail(await b.ctx('cashier'), open.visitId)).visit.code).toBe(open.code);
  });

  it('a moved visit takes its phones along; a phone that waits stays at the table it scanned', async () => {
    const open = await openTable();
    const waiting = await place('next-party');
    const cashier = await b.ctx('cashier');
    await expect(moveVisit(cashier, waiting.visit.id, b.tables[2])).rejects.toMatchObject({ code: 'ILLEGAL_TRANSITION' });
    await drain();
    await moveVisit(cashier, open.visitId, b.tables[3]);
    expect((await phone('friend-1')).visit?.id).toBe(open.visitId);
    expect((await place('friend-1')).visit.id).toBe(open.visitId); // the old QR still orders for the new table
    const tasks = (await liveTasks(cashier)).filter((x) => x.type === 'approve_visit');
    expect(tasks.map((x) => x.tableId)).toEqual([b.tables[0]]);
    expect(await approveVisit(await waiter(), waiting.visit.id)).toEqual({ orders: 1, visitId: waiting.visit.id });
  });
});
