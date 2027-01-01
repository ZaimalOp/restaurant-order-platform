import { beforeAll, describe, expect, it } from 'vitest';

import { clock } from '@/core/time';
import { rawSql } from '@/core/db';
import { setAvailability, saveItem, loadCatalogue } from '@/modules/menu';
import { ordersOfVisit } from '@/modules/ordering';
import { ticketsOfOrder } from '@/modules/kitchen';
import { resolveGuest, type GuestScope } from '@/pipeline/guest';
import { approveVisit, expirePendingVisits, guestCancelOrder, joinWithCode, placeOrder, rejectVisit } from '@/pipeline/orders';
import { publishMenu } from '@/pipeline/setup';
import { closeVisit, openVisit } from '@/pipeline/visits';
import { drain, line, makeOrg, newKey, setConfig, type TestBranch, type TestOrg } from '../fixtures/tenants';

let org: TestOrg;
let b: TestBranch;
beforeAll(async () => {
  org = await makeOrg();
  b = org.one;
});

const guest = (t: number, device = `dev-${t}`): Promise<GuestScope> => resolveGuest(b.tokens[t], device);
async function order(t: number, lines: ReturnType<typeof line>[], o: { device?: string; key?: string } = {}) {
  const s = await guest(t, o.device);
  return placeOrder(s.ctx, { tableId: s.table.id, input: { idempotencyKey: o.key ?? newKey(), lines }, source: 'guest_qr', device: { hash: s.device, locale: 'en' }, qrEnabled: s.flags['ordering.qr'] });
}
async function reset(t: number) {
  const ctx = await b.ctx();
  const s = await guest(t);
  if (s.visit) await closeVisit(ctx, s.visit.id, { override: true, reason: 'test reset', billingEnabled: true }).catch(() => rejectVisit(ctx, s.visit!.id, 'test reset'));
}

describe('placing an order', () => {
  it('first guest order waits for approval, then goes to the kitchen per station', async () => {
    await reset(0);
    const { order: o, visit } = await order(0, [line(b, b.item.chai, 2), line(b, b.item.burger, 1, { options: ['Cheese'], note: 'less spicy' })]);
    expect(visit.status).toBe('PENDING_APPROVAL');
    expect(o.status).toBe('PENDING_APPROVAL');
    expect(o.itemsTotalPaisa).toBe(2 * 25_000 + 89_000 + 10_000);
    expect(await ticketsOfOrder(await b.ctx(), o.id)).toHaveLength(0);
    await approveVisit(await b.ctx('waiter'), visit.id);
    const tickets = await ticketsOfOrder(await b.ctx(), o.id);
    expect(tickets).toHaveLength(2);
    expect(new Set(tickets.map((t) => t.stationId)).size).toBe(2);
    const second = await order(0, [line(b, b.item.fries)]);
    expect(second.order.status).toBe('SUBMITTED');
    expect(second.order.orderNumber).toBe(o.orderNumber + 1);
  });

  it('parallel submits with the same key create exactly one order', async () => {
    await reset(1);
    const key = newKey();
    const results = await Promise.all(Array.from({ length: 12 }, () => order(1, [line(b, b.item.chai)], { key })));
    expect(new Set(results.map((r) => r.order.id)).size).toBe(1);
    expect(results.filter((r) => !r.repeated)).toHaveLength(1);
    const rows = await rawSql()`select count(*)::int as n from orders where idempotency_key = ${key}`;
    expect(rows[0].n).toBe(1);
  });

  it('two phones ordering at once wait separately (D-90); once both are approved they share one visit', async () => {
    await reset(2);
    const [x, y] = await Promise.all([order(2, [line(b, b.item.chai)], { device: 'phone-x' }), order(2, [line(b, b.item.fries)], { device: 'phone-y' })]);
    expect(x.visit.id).not.toBe(y.visit.id);
    expect(x.order.orderNumber).not.toBe(y.order.orderNumber);
    expect(await approveVisit(await b.ctx('waiter'), x.visit.id)).toEqual({ orders: 1, visitId: x.visit.id });
    expect(await approveVisit(await b.ctx('waiter'), y.visit.id)).toEqual({ orders: 1, visitId: x.visit.id });
    expect((await ordersOfVisit(await b.ctx(), x.visit.id)).map((o) => o.status)).toEqual(['SUBMITTED', 'SUBMITTED']);
  });

  it('never trusts the browser price; a changed price asks the guest to confirm', async () => {
    await reset(3);
    await expect(order(3, [line(b, b.item.burger, 1, { seen: 1 })])).rejects.toMatchObject({ code: 'PRICE_CHANGED', details: { lines: [{ seenPaisa: 1, nowPaisa: 89_000 }] } });
  });

  it('rejects sold-out, unknown and rule-breaking lines, each with its reason', async () => {
    const ctx = await b.ctx();
    await setAvailability(ctx, b.item.fries, false);
    await expect(order(3, [line(b, b.item.fries)])).rejects.toMatchObject({ code: 'ITEMS_UNAVAILABLE', details: { lines: [{ problem: 'SOLD_OUT' }] } });
    await setAvailability(ctx, b.item.fries, true);
    await expect(order(3, [{ ...line(b, b.item.shake), variantId: null }])).rejects.toMatchObject({ details: { lines: [{ problem: 'VARIANT_REQUIRED' }] } });
    const foreign = line(b, b.item.burger, 1, { options: ['Cheese'] });
    await expect(order(3, [{ ...line(b, b.item.chai), optionIds: foreign.optionIds }])).rejects.toMatchObject({ details: { lines: [{ problem: 'OPTION_UNKNOWN' }] } });
    await expect(order(3, [{ ...line(b, b.item.chai), itemId: '11111111-1111-4111-8111-111111111111' }])).rejects.toMatchObject({ details: { lines: [{ problem: 'NOT_ON_MENU' }] } });
  });

  it('enforces the limits from config on the server', async () => {
    await expect(order(3, [line(b, b.item.chai, 21)])).rejects.toMatchObject({ details: { rule: 'maxQuantityPerLine' } });
    await expect(order(3, [line(b, b.item.chai, 16), line(b, b.item.fries, 16)])).rejects.toMatchObject({ details: { rule: 'maxItemsPerOrder' } });
    await expect(order(3, [line(b, b.item.chai, 1, { note: 'x'.repeat(141) })])).rejects.toMatchObject({ details: { rule: 'noteMaxLength' } });
  });

  it('an order at 01:30 belongs to the previous business day', async () => {
    await reset(3);
    clock.set(new Date('2026-11-21T20:30:00Z')); // 01:30 on the 22nd in Lahore
    const { order: o } = await order(3, [line(b, b.item.chai)]);
    expect(o.businessDate).toBe('2026-11-21');
    clock.set(new Date('2026-11-22T00:30:00Z')); // 05:30
    await reset(3);
    const { order: next } = await order(3, [line(b, b.item.chai)]);
    expect(next.businessDate).toBe('2026-11-22');
    expect(next.orderNumber).toBe(1);
    await reset(3);
  });
});

describe('visits', () => {
  it('a pending visit nobody approves expires with its orders', async () => {
    await reset(3);
    clock.set(new Date('2026-10-01T10:00:00Z'));
    const { order: o, visit } = await order(3, [line(b, b.item.chai)]);
    clock.advance(14 * 60_000);
    await expirePendingVisits();
    expect((await guest(3)).visit?.id).toBe(visit.id);
    clock.advance(2 * 60_000);
    await expirePendingVisits();
    const [row] = await ordersOfVisit(await b.ctx(), visit.id);
    expect(row.id).toBe(o.id);
    expect(row.status).toBe('CANCELLED');
    expect(row.cancelReason).toBe('approval_expired');
    expect((await guest(3)).visit).toBeNull();
  });

  it('rejecting needs a reason and tells the guest', async () => {
    await reset(3);
    const { visit } = await order(3, [line(b, b.item.chai)]);
    await expect(rejectVisit(await b.ctx('waiter'), visit.id, '')).rejects.toMatchObject({ code: 'REASON_REQUIRED' });
    await rejectVisit(await b.ctx('waiter'), visit.id, 'Nobody at this table');
    const [o] = await ordersOfVisit(await b.ctx(), visit.id);
    expect(o).toMatchObject({ status: 'REJECTED', rejectionReason: 'Nobody at this table' });
  });

  it('the database allows one live visit per table', async () => {
    await reset(3);
    const ctx = await b.ctx('waiter');
    const results = await Promise.allSettled(Array.from({ length: 5 }, () => openVisit(ctx, { tableId: b.tables[3], guestCount: 2 })));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    await expect(
      rawSql()`insert into table_sessions (org_id, branch_id, table_id, status, opened_via, config_version) values (${org.id}, ${b.id}, ${b.tables[3]}, 'OPEN', 'staff', 1)`,
    ).rejects.toThrow(/table_sessions_one_open_per_table/);
    await reset(3);
  });

  it('a guest may cancel until the kitchen starts, and only their own visit', async () => {
    await reset(3);
    const { order: o, visit } = await order(3, [line(b, b.item.chai)]);
    const s = await guest(3);
    await expect(guestCancelOrder(s.ctx, '11111111-1111-4111-8111-111111111111', o.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await guestCancelOrder(s.ctx, visit.id, o.id);
    expect((await guest(3)).visit).toBeNull();
  });

  it('opening modes: staff_opens and guest_auto', async () => {
    const other = await makeOrg({ oneBranch: true, config: { session: { opening: 'staff_opens' } } });
    const t = other.one;
    const s = await resolveGuest(t.tokens[0], 'd');
    const input = { idempotencyKey: newKey(), lines: [line(t, t.item.chai)] };
    const place = () => resolveGuest(t.tokens[0], 'd').then((x) => placeOrder(x.ctx, { tableId: s.table.id, input, source: 'guest_qr', device: { hash: x.device, locale: 'en' } }));
    await expect(place()).rejects.toMatchObject({ details: { reason: 'staff_opens' } });
    await openVisit(await t.ctx('waiter'), { tableId: t.tables[0], guestCount: 2 });
    expect((await place()).order.status).toBe('PENDING_APPROVAL'); // nobody let this phone in yet (D-90)
    await setConfig(t, { session: { opening: 'guest_auto' } });
    const auto = await resolveGuest(t.tokens[1], 'd2');
    const r = await placeOrder(auto.ctx, { tableId: auto.table.id, input: { ...input, idempotencyKey: newKey() }, source: 'guest_qr', device: { hash: auto.device, locale: 'en' } });
    expect(r.visit.status).toBe('OPEN');
  });

  it('after_first_order keeps the human greeting: QR works once staff took the first order', async () => {
    const t = (await makeOrg({ oneBranch: true, config: { ordering: { scope: 'after_first_order' } } })).one;
    const place = async () => {
      const x = await resolveGuest(t.tokens[0], 'd');
      return placeOrder(x.ctx, { tableId: x.table.id, input: { idempotencyKey: newKey(), lines: [line(t, t.item.chai)] }, source: 'guest_qr', device: { hash: x.device, locale: 'en' } });
    };
    await expect(place()).rejects.toMatchObject({ details: { reason: 'first_order_by_staff' } });
    const staff = await placeOrder(await t.ctx('waiter'), { tableId: t.tables[0], input: { idempotencyKey: newKey(), lines: [line(t, t.item.burger)] }, source: 'staff' });
    const x = await resolveGuest(t.tokens[0], 'd');
    await joinWithCode(x.ctx, { tableId: x.table.id, deviceHash: x.device, locale: 'en', code: staff.visit.joinCode! });
    expect(await place()).toMatchObject({ visit: { id: staff.visit.id }, order: { status: 'SUBMITTED' } });
  });

  it('in-flight visits keep the config version they started with', async () => {
    const t = (await makeOrg({ oneBranch: true, config: { session: { opening: 'guest_auto' } } })).one;
    const x = await resolveGuest(t.tokens[0], 'd');
    const first = await placeOrder(x.ctx, { tableId: x.table.id, input: { idempotencyKey: newKey(), lines: [line(t, t.item.chai)] }, source: 'guest_qr', device: { hash: x.device, locale: 'en' } });
    await setConfig(t, { ordering: { maxQuantityPerLine: 1 } });
    const y = await resolveGuest(t.tokens[0], 'd');
    const again = await placeOrder(y.ctx, { tableId: y.table.id, input: { idempotencyKey: newKey(), lines: [line(t, t.item.chai, 5)] }, source: 'guest_qr', device: { hash: y.device, locale: 'en' } });
    expect(again.visit.configVersion).toBe(first.visit.configVersion);
    const z = await resolveGuest(t.tokens[1], 'e');
    await expect(placeOrder(z.ctx, { tableId: z.table.id, input: { idempotencyKey: newKey(), lines: [line(t, t.item.chai, 5)] }, source: 'guest_qr', device: { hash: z.device, locale: 'en' } })).rejects.toMatchObject({ details: { rule: 'maxQuantityPerLine' } });
  });
});

describe('menu publishing', () => {
  it('draft edits never reach guests until published, and one branch never changes another', async () => {
    const o = await makeOrg();
    const one = await o.one.ctx();
    const cat = await loadCatalogue(one);
    const burger = cat.items.find((i) => i.id === o.one.item.burger)!;
    await saveItem(one, { ...burger, basePricePaisa: 99_000, modifierGroupIds: cat.itemGroups.filter((g) => g.itemId === burger.id).map((g) => g.groupId) });
    const place = async (br: TestBranch, t: number, seen: number) => {
      const x = await resolveGuest(br.tokens[t], newKey());
      return placeOrder(x.ctx, { tableId: x.table.id, input: { idempotencyKey: newKey(), lines: [line(br, br.item.burger, 1, { seen })] }, source: 'guest_qr', device: { hash: x.device, locale: 'en' } });
    };
    expect((await place(o.one, 0, 89_000)).order.itemsTotalPaisa).toBe(89_000);
    await publishMenu(one);
    await expect(place(o.one, 1, 89_000)).rejects.toMatchObject({ code: 'PRICE_CHANGED' });
    expect((await place(o.one, 1, 99_000)).order.itemsTotalPaisa).toBe(99_000);
    expect((await place(o.two, 0, 89_000)).order.itemsTotalPaisa).toBe(89_000);
    await drain();
  });
});
