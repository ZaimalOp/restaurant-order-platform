import { beforeEach, describe, expect, it } from 'vitest';

import { clock } from '@/core/time';
import { db, rawSql } from '@/core/db';
import { backoffSeconds, dispatchOutbox, emit, MAX_ATTEMPTS, registerHandler, releaseStuck } from '@/core/outbox';
import { sweep } from '@/core/outbox/jobs';
import { isEnabled } from '@/core/flags';
import { getConfig } from '@/modules/config';
import { getOrder } from '@/modules/ordering';
import { ticketsOfOrder } from '@/modules/kitchen';
import { createTask, escalateBranch, liveTasks, setPresence, setSections } from '@/modules/service';
import { listAreas } from '@/modules/floor';
import { resolveGuest } from '@/pipeline/guest';
import { ticketAction, ticketItemReady } from '@/pipeline/kitchen';
import { approveVisit, cancelOrderItem, placeOrder, rejectOrder, staffCancelOrder } from '@/pipeline/orders';
import { kitchenBoard, waiterHome } from '@/pipeline/views';
import { createServiceRequest, markPickedUp, markServed, requestBill, setRequestStatus } from '@/pipeline/visits';
import { drain, inTx, line, makeOrg, newKey, setConfig, type TestBranch, type TestOrg } from '../fixtures/tenants';

let org: TestOrg;
let b: TestBranch;
beforeEach(async () => {
  org = await makeOrg({ oneBranch: true, config: { session: { opening: 'guest_auto' } } });
  b = org.one;
});

async function place(lines: ReturnType<typeof line>[], t = 0) {
  const s = await resolveGuest(b.tokens[t], `d${t}`);
  return placeOrder(s.ctx, { tableId: s.table.id, input: { idempotencyKey: newKey(), lines }, source: 'guest_qr', device: { hash: s.device, locale: 'en' } });
}
const kitchen = () => b.ctx('kitchen');
async function run(ticketId: string, ...actions: ('acknowledge' | 'start' | 'ready' | 'recall')[]) {
  const ctx = await kitchen();
  for (const a of actions) await ticketAction(ctx, ticketId, a);
}

describe('kitchen', () => {
  it('a multi-station order is READY only when every station is', async () => {
    const { order } = await place([line(b, b.item.chai), line(b, b.item.burger)]);
    const [x, y] = await ticketsOfOrder(await kitchen(), order.id);
    await run(x.id, 'acknowledge');
    expect((await getOrder(await kitchen(), order.id)).status).toBe('ACCEPTED');
    await run(x.id, 'start', 'ready');
    expect((await getOrder(await kitchen(), order.id)).status).toBe('PREPARING');
    await run(y.id, 'acknowledge', 'start', 'ready');
    const done = await getOrder(await kitchen(), order.id);
    expect(done.status).toBe('READY');
    expect(done.readyAt).toBeTruthy();
  });

  it('two tablets tapping Ready together make one transition and one serve task', async () => {
    const { order } = await place([line(b, b.item.burger)]);
    const [t] = await ticketsOfOrder(await kitchen(), order.id);
    await run(t.id, 'acknowledge', 'start');
    const results = await Promise.allSettled(Array.from({ length: 8 }, async () => ticketAction(await kitchen(), t.id, 'ready')));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const events = await rawSql()`select count(*)::int as n from kitchen_events where ticket_id = ${t.id} and to_status = 'READY'`;
    expect(events[0].n).toBe(1);
    await Promise.all([drain(), drain(), drain()]);
    expect((await liveTasks(await b.ctx())).filter((x) => x.type === 'serve_order')).toHaveLength(1);
  });

  it('accept step can be switched off; then Start is the first action', async () => {
    await setConfig(b, { kitchen: { acceptStep: false } });
    const { order } = await place([line(b, b.item.burger)], 1);
    const [t] = await ticketsOfOrder(await kitchen(), order.id);
    await expect(run(t.id, 'acknowledge')).rejects.toMatchObject({ code: 'ILLEGAL_TRANSITION' });
    await run(t.id, 'start');
    const o = await getOrder(await kitchen(), order.id);
    expect(o.status).toBe('PREPARING');
    expect(o.acceptedAt).toBeNull();
  });

  it('recall undoes ready within 60 seconds and removes the serve task', async () => {
    clock.set(new Date('2026-11-20T12:00:00Z'));
    const { order } = await place([line(b, b.item.burger)]);
    const [t] = await ticketsOfOrder(await kitchen(), order.id);
    await run(t.id, 'acknowledge', 'start', 'ready');
    await drain();
    expect(await liveTasks(await b.ctx())).toHaveLength(1);
    clock.advance(30_000);
    await run(t.id, 'recall');
    expect((await getOrder(await kitchen(), order.id)).status).toBe('PREPARING');
    await drain();
    expect(await liveTasks(await b.ctx())).toHaveLength(0);
    await run(t.id, 'ready');
    clock.advance(61_000);
    await expect(run(t.id, 'recall')).rejects.toMatchObject({ code: 'ILLEGAL_TRANSITION' });
  });

  it('an unavailable item is cancelled, the rest continues, and an empty order is cancelled', async () => {
    const { order } = await place([line(b, b.item.burger), line(b, b.item.chai)]);
    const burger = order.items.find((i) => i.menuItemId === b.item.burger)!;
    const chai = order.items.find((i) => i.menuItemId === b.item.chai)!;
    await cancelOrderItem(await kitchen(), { orderId: order.id, orderItemId: burger.id, reason: 'Out of buns', by: 'kitchen' });
    const o = await getOrder(await kitchen(), order.id);
    expect(o.status).toBe('SUBMITTED');
    expect(o.itemsTotalPaisa).toBe(25_000);
    const live = (await ticketsOfOrder(await kitchen(), order.id)).filter((t) => t.status !== 'CANCELLED');
    expect(live).toHaveLength(1);
    await run(live[0].id, 'acknowledge', 'start', 'ready');
    expect((await getOrder(await kitchen(), order.id)).status).toBe('READY');
    await cancelOrderItem(await kitchen(), { orderId: order.id, orderItemId: chai.id, reason: 'Spilled it', by: 'kitchen' });
    expect((await getOrder(await kitchen(), order.id)).status).toBe('CANCELLED');
  });

  it('item-level status readies the ticket with its last item', async () => {
    await setConfig(b, { kitchen: { itemLevelStatus: true, acceptStep: false } });
    const { order } = await place([line(b, b.item.burger), line(b, b.item.fries)], 2);
    const [t] = await ticketsOfOrder(await kitchen(), order.id);
    await run(t.id, 'start');
    await ticketItemReady(await kitchen(), t.items[0].id, true);
    expect((await getOrder(await kitchen(), order.id)).status).toBe('PREPARING');
    await ticketItemReady(await kitchen(), t.items[1].id, true);
    expect((await getOrder(await kitchen(), order.id)).status).toBe('READY');
  });

  it('reject and cancel need a reason; cancelling cooked food is marked as wastage', async () => {
    const { order } = await place([line(b, b.item.burger)]);
    await expect(rejectOrder(await kitchen(), order.id, ' ')).rejects.toMatchObject({ code: 'REASON_REQUIRED' });
    const [t] = await ticketsOfOrder(await kitchen(), order.id);
    await run(t.id, 'acknowledge', 'start');
    await expect(rejectOrder(await kitchen(), order.id, 'Too late for this')).rejects.toMatchObject({ code: 'ILLEGAL_TRANSITION' });
    await staffCancelOrder(await b.ctx('cashier'), order.id, 'Guest left');
    expect(await getOrder(await kitchen(), order.id)).toMatchObject({ status: 'CANCELLED', isWastage: true, cancelReason: 'Guest left' });
  });

  it('the board shows what the kitchen needs', async () => {
    await place([line(b, b.item.burger, 3, { note: 'no onions', options: ['Cheese'] })]);
    const board = await kitchenBoard(await kitchen());
    expect(board.tickets[0]).toMatchObject({ source: 'guest_qr', isFirst: true, table: '1', status: 'NEW' });
    expect(board.tickets[0].items[0]).toMatchObject({ quantity: 3, note: 'no onions', modifiers: [{ en: 'Cheese' }] });
  });
});

describe('waiters', () => {
  it('call waiter → task → accept → done; the guest sees each step', async () => {
    const s = await resolveGuest(b.tokens[0], 'd0');
    const r = await createServiceRequest(s.ctx, { tableId: s.table.id, visitId: null, type: 'call_waiter', deviceHash: s.device });
    await expect(createServiceRequest(s.ctx, { tableId: s.table.id, visitId: null, type: 'call_waiter', deviceHash: s.device })).rejects.toMatchObject({ code: 'COOLDOWN' });
    await drain();
    const waiter = await b.ctx('waiter');
    const [task] = (await waiterHome(waiter)).tasks;
    expect(task).toMatchObject({ kind: 'call_waiter', table: '1' });
    const { acceptTask, completeRequestTask, getRequest } = await import('@/modules/service');
    await acceptTask(waiter, task.id);
    expect((await getRequest(waiter, r.id)).status).toBe('acknowledged');
    await completeRequestTask(waiter, task.id);
    expect((await getRequest(waiter, r.id)).status).toBe('completed');
  });

  it('ready orders are listed and served even when task creation fails', async () => {
    const { order } = await place([line(b, b.item.burger)]);
    const [t] = await ticketsOfOrder(await kitchen(), order.id);
    await run(t.id, 'acknowledge', 'start', 'ready');
    // Outbox never runs: no task exists at all.
    const waiter = await b.ctx('waiter');
    const home = await waiterHome(waiter);
    expect(home.ready.map((o) => o.id)).toEqual([order.id]);
    await markServed(waiter, order.id);
    expect((await getOrder(waiter, order.id)).status).toBe('SERVED');
    expect((await ticketsOfOrder(waiter, order.id))[0].status).toBe('HANDED_OFF');
    await drain();
    expect(await liveTasks(waiter)).toHaveLength(0);
  });

  it('pickup step, when used, sits between ready and served', async () => {
    await setConfig(b, { service: { pickupStep: true } });
    const { order } = await place([line(b, b.item.burger)], 1);
    const [t] = await ticketsOfOrder(await kitchen(), order.id);
    await run(t.id, 'acknowledge', 'start', 'ready');
    const waiter = await b.ctx('waiter');
    await markPickedUp(waiter, order.id);
    expect((await getOrder(waiter, order.id)).status).toBe('PICKED_UP');
    await markServed(waiter, order.id);
    expect((await getOrder(waiter, order.id)).status).toBe('SERVED');
  });

  it('escalation reaches everyone, then the manager, on the branch clock', async () => {
    clock.set(new Date('2026-11-20T12:00:00Z'));
    const s = await resolveGuest(b.tokens[0], 'd0');
    await createServiceRequest(s.ctx, { tableId: s.table.id, visitId: null, type: 'help', deviceHash: s.device });
    await drain();
    const ctx = await b.ctx();
    clock.advance(89_000);
    expect(await escalateBranch(ctx)).toBe(0);
    clock.advance(2_000);
    expect(await escalateBranch(ctx)).toBe(1);
    expect((await liveTasks(ctx))[0].escalationLevel).toBe(1);
    clock.advance(150_000);
    await escalateBranch(ctx);
    const [t] = await liveTasks(ctx);
    expect(t.escalationLevel).toBe(2);
    const events = await rawSql()`select event, detail from staff_task_events where task_id = ${t.id} and event = 'escalated' order by created_at`;
    expect(events.map((e) => e.detail)).toEqual(['1', '2']);
  });

  it('section mode assigns the on-shift waiter of that area, round robin takes turns', async () => {
    await setConfig(b, { service: { assignmentMode: 'section' } });
    const waiter = await b.ctx('waiter');
    const me = await b.user('waiter');
    const ctx = await b.ctx();
    const make = (n: number) => inTx((tx) => createTask(tx, ctx, { type: 'service_request', refType: 'x', refId: `00000000-0000-4000-8000-00000000000${n}`, tableId: b.tables[0] }));
    expect((await make(1))!.assignedTo).toBeNull(); // nobody on shift: everyone sees it
    await setPresence(waiter, 'on_shift');
    expect((await make(2))!.assignedTo).toBeNull(); // on shift but not on this section
    await setSections(ctx, me, [(await listAreas(ctx))[0].id]);
    expect((await make(3))!.assignedTo).toBe(me);
    await setConfig(b, { service: { assignmentMode: 'round_robin' } });
    expect((await inTx(async (tx) => createTask(tx, await b.ctx(), { type: 'service_request', refType: 'x', refId: '00000000-0000-4000-8000-000000000009', tableId: b.tables[0] })))!.assignedTo).toBe(me);
  });

  it('requesting the bill works with the service module switched off', async () => {
    const { visit } = await place([line(b, b.item.chai)]);
    await setConfig(b, { service: { requestsEnabled: false, tasksEnabled: false } });
    const s = await resolveGuest(b.tokens[0], 'd0');
    expect(await isEnabled(s.ctx, 'service.requests')).toBe(false);
    await requestBill(s.ctx, visit.id, { withRequest: false });
    expect((await resolveGuest(b.tokens[0], 'd0')).visit?.status).toBe('BILL_REQUESTED');
  });

  it('finishing a request from the request side also finishes its task', async () => {
    const s = await resolveGuest(b.tokens[0], 'd0');
    const r = await createServiceRequest(s.ctx, { tableId: s.table.id, visitId: null, type: 'water', deviceHash: s.device });
    await drain();
    await setRequestStatus(await b.ctx('waiter'), r.id, 'completed');
    expect(await liveTasks(await b.ctx())).toHaveLength(0);
  });
});

describe('outbox', () => {
  it('retries with backoff, dies after the limit, and never blocks other events', async () => {
    clock.set(new Date('2026-11-20T12:00:00Z'));
    const ctx = await b.ctx();
    let calls = 0;
    const good: string[] = [];
    registerHandler({ name: 't.bad', types: ['t.bad'], async handle() { calls++; throw new Error('boom'); } });
    registerHandler({ name: 't.good', types: ['t.good'], async handle(_c, e) { good.push(String(e.payload.n)); } });
    await drain();
    await emit(db(), ctx, 't.bad', {});
    await emit(db(), ctx, 't.good', { n: 1 });
    const first = await dispatchOutbox(10);
    expect(first).toMatchObject({ done: 1, failed: 1 });
    expect(good).toEqual(['1']);
    for (let i = 2; i <= MAX_ATTEMPTS; i++) {
      expect((await dispatchOutbox(10)).failed).toBe(0); // not due yet
      clock.advance(backoffSeconds(i - 1) * 1000 + 10);
      await dispatchOutbox(10);
    }
    expect(calls).toBe(MAX_ATTEMPTS);
    const [row] = await rawSql()`select status, attempts, last_error from outbox_events where type = 't.bad' and org_id = ${org.id}`;
    expect(row).toMatchObject({ status: 'dead', attempts: MAX_ATTEMPTS, last_error: 'boom' });
  });

  it('a handler runs once even if the event is delivered twice', async () => {
    const ctx = await b.ctx();
    let runs = 0;
    registerHandler({ name: 't.once', types: ['t.once'], async handle() { runs++; } });
    await emit(db(), ctx, 't.once', {});
    await drain();
    await rawSql()`update outbox_events set status = 'pending' where type = 't.once' and org_id = ${org.id}`;
    await drain();
    expect(runs).toBe(1);
  });

  it('takes turns between restaurants', async () => {
    const other = await makeOrg({ oneBranch: true });
    const seen: string[] = [];
    registerHandler({ name: 't.fair', types: ['t.fair'], async handle(c) { seen.push(c.orgId); } });
    await drain();
    for (let i = 0; i < 6; i++) await emit(db(), await b.ctx(), 't.fair', {});
    await emit(db(), await other.one.ctx(), 't.fair', {});
    await dispatchOutbox(2);
    expect(new Set(seen)).toEqual(new Set([org.id, other.id]));
    await drain();
  });

  it('releases events stuck with a crashed worker and the sweeper runs every job', async () => {
    const ctx = await b.ctx();
    await emit(db(), ctx, 't.stuck', {});
    await rawSql()`update outbox_events set status = 'processing', locked_at = now() - interval '10 minutes' where type = 't.stuck' and org_id = ${org.id}`;
    expect(await releaseStuck()).toBeGreaterThan(0);
    const out = await sweep({ force: true });
    expect(Object.keys(out)).toEqual(expect.arrayContaining(['outbox', 'expire-pending-visits', 'escalate-tasks', 'core-cleanup']));
    expect(Object.values(out)).not.toContain('error');
  });
});

describe('approval', () => {
  it('two waiters approving together submit each order once', async () => {
    await setConfig(b, { session: { opening: 'guest_with_staff_approval' } });
    const { visit, order } = await place([line(b, b.item.burger)], 3);
    const results = await Promise.allSettled(Array.from({ length: 4 }, async () => approveVisit(await b.ctx('waiter'), visit.id)));
    expect(results.every((r) => r.status === 'fulfilled')).toBe(true);
    expect(await ticketsOfOrder(await kitchen(), order.id)).toHaveLength(1);
    expect((await getConfig(await b.ctx())).config.session.opening).toBe('guest_with_staff_approval');
  });
});
