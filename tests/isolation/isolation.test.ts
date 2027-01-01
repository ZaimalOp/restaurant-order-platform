import { NextRequest } from 'next/server';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { rawSql, withTx } from '@/core/db';
import { signalsSince } from '@/core/realtime';
import { isEnabled } from '@/core/flags';
import { newId } from '@/core/ids';
import { saveFaq } from '@/modules/ai';
import { getConfig, saveTaxProfile, savePaymentMethod } from '@/modules/config';
import { killedFlags, setKillSwitch, setOrgStatus } from '@/modules/platform';
import { liveTasks } from '@/modules/service';
import { issuePaneToken, readPaneToken } from '@/pipeline/demo/pane';
import { staffContext } from '@/pipeline/context';
import { resolveGuest, guestState, newDevice } from '@/pipeline/guest';
import { issueBill, claimPayment } from '@/pipeline/billing';
import { placeOrder } from '@/pipeline/orders';
import { createServiceRequest } from '@/pipeline/visits';
import { POST as staffPost, GET as staffGet } from '@/app/api/staff/[org]/[branch]/[op]/route';
import { POST as guestPost, GET as guestGet } from '@/app/api/guest/[token]/[op]/route';
import { staffOps } from '@/app/api/_ops/staff';
import { guestOps } from '@/app/api/_ops/guest';
import type { AnyStaffOp, RefKind } from '@/app/api/_lib/op';
import {
  drain,
  inTx,
  line,
  makeOrg,
  META,
  newKey,
  setConfig,
  signInAs,
  type TestBranch,
  type TestOrg,
} from '../fixtures/tenants';

let A: TestOrg;
let B: TestOrg;
/** Real ids that belong to restaurant B, by kind: what an A user must never reach. */
let bIds: Record<RefKind, string>;

const ops = Object.entries(staffOps) as [string, AnyStaffOp][];
const ANY = '22222222-2222-4222-8222-222222222222';

async function call(op: string, org: string, branch: string, input: unknown) {
  const def = (staffOps as Record<string, AnyStaffOp>)[op];
  const params = { params: Promise.resolve({ org, branch, op }) };
  const base = `http://localhost/api/staff/${org}/${branch}/${op}`;
  const res =
    def.kind === 'query'
      ? await staffGet(new NextRequest(`${base}?i=${encodeURIComponent(JSON.stringify(input ?? {}))}`), params)
      : await staffPost(new NextRequest(base, { method: 'POST', body: JSON.stringify(input ?? {}) }), params);
  return { status: res.status, text: await res.text() };
}

/** Smallest valid-looking input: refs filled from `ids`, everything else a harmless value of the right shape. */
function inputFor(def: AnyStaffOp, ids: Record<string, string>): Record<string, unknown> {
  const filler: Record<string, unknown> = {
    reason: 'isolation test',
    action: 'acknowledge',
    ready: true,
    available: false,
    status: 'on_shift',
    type: 'water',
    method: 'cash',
    value: 100,
    amountPaisa: 100,
    idempotencyKey: newKey(),
    paused: true,
    blocked: true,
    areaIds: [],
    guestCount: 2,
    nameEn: 'X',
    name: 'X',
    sortOrder: 1,
    basePricePaisa: 100,
    rawPath: null,
    pricePaisa: 100,
    hidden: false,
    minSelect: 0,
    maxSelect: 1,
    required: false,
    options: [{ nameEn: 'x', priceDeltaPaisa: 0 }],
    changes: [{ itemId: ids.item, basePricePaisa: 1 }],
    prefix: 'Z',
    from: 900,
    count: 1,
    seats: 2,
    section: 'ordering',
    preset: 'cafe_simple',
    rules: { ratesBps: { default: 0 }, inclusive: true, baseIncludesServiceCharge: false },
    methodType: 'cash',
    labelEn: 'x',
    enabled: true,
    active: false,
    password: 'password-9',
    displayName: 'X',
    roleKey: 'waiter',
    username: 'x.y',
    invoiceRef: 'T1',
    lines: [{ itemId: ids.item, optionIds: [], quantity: 1, seenUnitPaisa: 1 }],
    pin: '1234',
    contentType: 'image/png',
    purpose: 'menu',
    modules: {},
    slug: 'zzz',
    stationId: ids.station,
    toTableId: ids.table,
    messageId: ids.message,
    questionEn: 'Hello there?',
    answerEn: 'Hi',
    tags: [],
    paths: ['org/x/uploads/y'],
    rows: [
      {
        key: 'r1',
        include: true,
        category: 'X',
        nameEn: 'X',
        nameUr: null,
        urduIsDraft: false,
        description: null,
        pricePaisa: 100,
        variants: [],
        lowConfidence: [],
        duplicateOf: null,
        stationId: null,
      },
    ],
    endpoint: 'https://push.example/x',
    keys: { p256dh: 'x', auth: 'y' },
  };
  if (def.refs && 'status' in filler && Object.values(def.refs).includes('request')) filler.status = 'completed';
  const out: Record<string, unknown> = { ...filler };
  for (const [field, kind] of Object.entries(def.refs ?? {})) out[field] = ids[kind];
  if (def.refs?.categoryId === 'category' && def.refs?.stationId === 'station') delete out.itemId;
  if (!def.refs?.id) delete out.id;
  return out;
}

async function populate(b: TestBranch): Promise<Record<RefKind, string>> {
  const s0 = await resolveGuest(b.tokens[0], 'pop');
  const { order, visit } = await placeOrder(s0.ctx, {
    tableId: b.tables[0],
    input: { idempotencyKey: newKey(), lines: [line(b, b.item.burger, 1, { options: ['Cheese'] })] },
    source: 'guest_qr',
    device: { hash: s0.device, locale: 'en' },
  });
  const s1 = await resolveGuest(b.tokens[1], 'pop2');
  const second = await placeOrder(s1.ctx, {
    tableId: b.tables[1],
    input: { idempotencyKey: newKey(), lines: [line(b, b.item.chai)] },
    source: 'guest_qr',
    device: { hash: s1.device, locale: 'en' },
  });
  const req = await createServiceRequest(s0.ctx, {
    tableId: b.tables[0],
    visitId: visit.id,
    type: 'water',
    deviceHash: s0.device,
  });
  await drain();
  const ctx = await b.ctx();
  const qr = await inTx((tx) =>
    savePaymentMethod(tx, ctx, {
      methodType: 'static_qr',
      labelEn: 'QR',
      enabled: true,
      details: { accountTitle: 'x', qrImagePath: 'x' },
    }),
  );
  const tax = await inTx((tx) =>
    saveTaxProfile(tx, ctx, {
      name: 'T',
      rules: { ratesBps: { default: 0 }, inclusive: true, baseIncludesServiceCharge: false },
    }),
  );
  const bill = await issueBill(ctx, second.visit.id, 'cash');
  const attempt = await claimPayment(s1.ctx, { billId: bill.id, methodConfigId: qr.id, idempotencyKey: newKey() });
  await saveFaq(ctx, { questionEn: 'Private question?', answerEn: 'Private answer', branchOnly: true });
  await rawSql()`insert into menu_import_jobs (org_id, branch_id, status, extracted) values (${ctx.orgId}, ${ctx.branchId}, 'review', '[]')`;
  const [task] = await liveTasks(ctx);
  const { saveDeal } = await import('@/modules/menu');
  const { saveStockItem } = await import('@/modules/inventory');
  const stock = await saveStockItem(ctx, { nameEn: 'Private flour', unit: 'g', costPer1000Paisa: 1000 });
  const ex = await import('@/modules/expenses');
  const inv = await import('@/modules/inventory');
  const [category] = await ex.expenseCategoryList(ctx);
  const expense = await ex.addExpense(ctx, {
    categoryId: category.id,
    amountPaisa: 5000,
    spentOn: '2026-01-05',
    payWay: 'cash',
    payee: 'Private landlord',
    idempotencyKey: newKey(),
  });
  const recurring = await ex.saveRecurring(ctx, {
    categoryId: category.id,
    amountPaisa: 9000,
    dayOfMonth: 1,
    payWay: 'bank',
    startsOn: '2099-01-01',
    active: true,
  });
  const supplier = await inv.saveSupplier(ctx, { name: 'Private supplier', phone: '0300' });
  const purchase = await inv.addPurchase(ctx, {
    supplierId: supplier.id,
    purchasedOn: '2026-01-05',
    lines: [{ stockItemId: stock.id, quantity: 1000, costPaisa: 2000 }],
    paidPaisa: 500,
    payWay: 'cash',
    idempotencyKey: newKey(),
  });
  const payment = await inv.addSupplierPayment(ctx, {
    supplierId: supplier.id,
    amountPaisa: 500,
    paidOn: '2026-01-06',
    payWay: 'cash',
    idempotencyKey: newKey(),
  });
  const deal = await saveDeal(ctx, {
    nameEn: 'Private happy hour',
    rateBps: 1000,
    days: [],
    fromTime: null,
    toTime: null,
    active: true,
    itemIds: [b.item.burger],
    categoryIds: [],
  });
  const people = await import('@/modules/people');
  const waiterId = await b.user('waiter');
  const shift = await people.saveShift(ctx, {
    userId: waiterId,
    clockIn: new Date('2026-01-05T05:00:00Z'),
    clockOut: new Date('2026-01-05T13:00:00Z'),
  });
  const advance = await people.addAdvance(ctx, { userId: waiterId, amountPaisa: 100_000, givenOn: '2026-01-05' });
  const signup = await (await import('@/modules/loyalty')).signUpGuest(ctx, {
    name: 'Private guest',
    phone: `+92300${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`,
    email: 'private@example.com',
    birthday: '1990-01-01',
    deviceHash: 'isolation',
    terms: { titleEn: 'Free starter', titleUr: '', rewardPaisa: 50_000, minBillPaisa: 0, validDays: 30 },
  });
  const [unit] = await (await import('@/modules/safety')).units(ctx);
  const q = async (text: string) => (await rawSql().unsafe<{ id: string }[]>(text))[0]?.id ?? ANY;
  const item = b.menu.items.find((i) => i.id === b.item.burger)!;
  return {
    membership: await q(`select id from memberships where branch_id = '${b.id}' and role_key = 'waiter'`),
    branch: b.id,
    category: item.categoryId,
    item: item.id,
    variant: b.menu.items.find((i) => i.variants.length)!.variants[0].id,
    modifierGroup: item.groups[0].id,
    modifierOption: item.groups[0].options[0].id,
    station: item.stationId,
    area: await q(`select id from dining_areas where branch_id = '${b.id}'`),
    table: b.tables[2],
    visit: visit.id,
    guest: await q(`select id from session_guests where session_id = '${visit.id}'`),
    order: order.id,
    orderItem: order.items[0].id,
    ticket: await q(`select id from kitchen_tickets where order_id = '${order.id}'`),
    ticketItem: await q(
      `select i.id from kitchen_ticket_items i join kitchen_tickets t on t.id = i.ticket_id where t.order_id = '${order.id}'`,
    ),
    request: req.id,
    task: task.id,
    user: await b.user('waiter'),
    bill: bill.id,
    adjustment: ANY,
    attempt: attempt.id,
    taxProfile: tax.id,
    paymentMethod: qr.id,
    faq: await q(`select id from ai_faq_entries where org_id = (select org_id from branches where id = '${b.id}')`),
    importJob: await q(`select id from menu_import_jobs where branch_id = '${b.id}'`),
    deal: deal.id,
    stockItem: stock.id,
    expense: expense.id,
    expenseCategory: category.id,
    recurringExpense: recurring.id,
    supplier: supplier.id,
    purchase: purchase.id,
    supplierPayment: payment.id,
    shift: shift.id,
    advance: advance.id,
    signup: signup.id,
    safetyUnit: unit.id,
  };
}

const CONFIG = { session: { opening: 'guest_auto' as const } };
beforeAll(async () => {
  A = await makeOrg({ config: CONFIG });
  B = await makeOrg({ config: CONFIG });
  await populate(A.one);
  await populate(A.two);
  bIds = await populate(B.one);
});

/** Everything B owns, so we can prove a refused call changed nothing. */
async function fingerprint(orgId: string): Promise<string> {
  const rows = await rawSql()<
    { t: string }[]
  >`select table_name as t from information_schema.columns where table_schema = 'public' and column_name = 'org_id' and table_name not in ('rate_limit_counters') order by 1`;
  const out: string[] = [];
  for (const { t } of rows) {
    const [r] = await rawSql().unsafe<{ h: string | null }[]>(
      `select md5(string_agg(x::text, '|' order by x::text)) as h from (select * from "${t}" where org_id = '${orgId}') x`,
    );
    out.push(`${t}:${r.h}`);
  }
  return out.join('\n');
}

describe('every staff operation, called by an A owner with B identifiers', () => {
  beforeEach(async () => signInAs(await A.one.user('org_owner')));

  it.each(ops.map(([name]) => name))('%s refuses B paths', async (name) => {
    const def = (staffOps as Record<string, AnyStaffOp>)[name];
    const r = await call(name, B.slug, def.scope === 'org' ? '_' : 'one', inputFor(def, bIds));
    expect([403, 404]).toContain(r.status);
    expect(r.text).not.toContain(B.id);
  });

  it('refuses B entity ids on A paths, and B is untouched', async () => {
    const before = await fingerprint(B.id);
    const leaks: string[] = [];
    for (const [name, def] of ops) {
      if (!def.refs || name === 'kitchen.board') continue;
      const r = await call(name, A.slug, def.scope === 'org' ? '_' : 'one', inputFor(def, bIds));
      if (![400, 403, 404, 409].includes(r.status)) leaks.push(`${name}: ${r.status} ${r.text.slice(0, 160)}`);
      if (r.text.includes(B.id) || r.text.includes(B.slug)) leaks.push(`${name}: leaked B data`);
    }
    expect(leaks).toEqual([]);
    expect(await fingerprint(B.id)).toBe(before);
  });

  it('a foreign station on the kitchen board shows nothing', async () => {
    const r = await call('kitchen.board', A.slug, 'one', { stationId: bIds.station });
    expect(r.status).toBe(200);
    expect(JSON.parse(r.text).data.tickets).toEqual([]);
  });

  it('anonymous and deactivated users get nothing', async () => {
    (globalThis as unknown as { __cookies: Map<string, string> }).__cookies.clear();
    expect((await call('me.org', A.slug, '_', {})).status).toBe(401);
    const userId = await A.two.user('cashier');
    await signInAs(userId);
    expect((await call('cashier.board', A.slug, 'two', {})).status).toBe(200);
    await rawSql()`update memberships set status = 'disabled' where user_id = ${userId}`;
    expect((await call('cashier.board', A.slug, 'two', {})).status).toBe(404);
    await rawSql()`update memberships set status = 'active' where user_id = ${userId}`;
  });
});

describe('branches of one restaurant', () => {
  it('branch staff cannot open another branch, by path or by id', async () => {
    await signInAs(await A.one.user('branch_manager'));
    const leaks: string[] = [];
    const two = {} as Record<RefKind, string>;
    for (const k of ['visit', 'order', 'ticket', 'bill', 'task'] as RefKind[]) {
      const tables: Record<string, string> = {
        visit: 'table_sessions',
        order: 'orders',
        ticket: 'kitchen_tickets',
        bill: 'bills',
        task: 'staff_tasks',
      };
      two[k] = (
        await rawSql().unsafe<{ id: string }[]>(`select id from ${tables[k]} where branch_id = '${A.two.id}' limit 1`)
      )[0].id;
    }
    two.table = A.two.tables[0];
    two.station = ANY;
    two.item = A.two.item.burger;
    for (const [name, def] of ops) {
      if (def.scope !== 'branch') continue;
      const byPath = await call(name, A.slug, 'two', inputFor(def, { ...bIds, ...two }));
      if (byPath.status !== 404) leaks.push(`path ${name}: ${byPath.status}`);
      if (
        name !== 'kitchen.board' &&
        def.refs &&
        Object.values(def.refs).some((k) => k in two) &&
        !Object.values(def.refs).includes('item')
      ) {
        const byId = await call(name, A.slug, 'one', inputFor(def, { ...bIds, ...two }));
        if (![400, 403, 404, 409].includes(byId.status))
          leaks.push(`id ${name}: ${byId.status} ${byId.text.slice(0, 120)}`);
      }
    }
    expect(leaks).toEqual([]);
  });

  it('changing one branch config changes nothing anywhere else', async () => {
    const before = [
      JSON.stringify((await getConfig(await A.two.ctx())).config),
      JSON.stringify((await getConfig(await B.one.ctx())).config),
    ];
    await setConfig(A.one, { ordering: { maxItemsPerOrder: 7 }, kitchen: { overdueAfterMinutes: 9 } });
    expect((await getConfig(await A.one.ctx())).config.ordering.maxItemsPerOrder).toBe(7);
    expect([
      JSON.stringify((await getConfig(await A.two.ctx())).config),
      JSON.stringify((await getConfig(await B.one.ctx())).config),
    ]).toEqual(before);
  });

  it('corrupt config in one branch falls back to defaults there and is invisible elsewhere', async () => {
    await rawSql()`update branch_settings set config = '{"ordering": {"maxItemsPerOrder": "lots"}, "kitchen": 5, "session": {"opening": "guest_auto"}}' where branch_id = ${A.one.id} and is_current`;
    const { config } = await getConfig(await A.one.ctx());
    expect(config.ordering.maxItemsPerOrder).toBe(30);
    expect(config.kitchen.overdueAfterMinutes).toBe(15);
    expect(config.session.opening).toBe('guest_auto');
    expect((await getConfig(await A.two.ctx())).config.session.opening).toBe('guest_auto');
    await setConfig(A.one, {});
  });

  it('a manager cannot raise anyone to their own level or above, or manage another branch', async () => {
    await signInAs(await A.one.user('branch_manager'));
    for (const roleKey of ['org_owner', 'org_admin', 'branch_manager']) {
      const r = await call('staff.create', A.slug, 'one', {
        displayName: 'X',
        roleKey,
        username: `esc.${roleKey}`,
        password: 'password-1',
      });
      expect(r.status).toBe(403);
    }
    expect(
      (
        await call('staff.create', A.slug, 'one', {
          displayName: 'Ok',
          roleKey: 'waiter',
          username: 'new.waiter',
          password: 'password-1',
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await call('staff.create', A.slug, 'one', {
          displayName: 'X',
          roleKey: 'waiter',
          allBranches: true,
          username: 'wide.waiter',
          password: 'password-1',
        })
      ).status,
    ).toBe(403);
    const list = JSON.parse((await call('staff.list', A.slug, 'one', {})).text).data as { branchId: string }[];
    expect(new Set(list.map((x) => x.branchId))).toEqual(new Set([A.one.id]));
  });

  it('roles hold: a waiter cannot void, a kitchen screen cannot see bills, a cashier cannot change settings', async () => {
    await signInAs(await A.one.user('waiter'));
    expect((await call('bill.void', A.slug, 'one', { billId: ANY, reason: 'nope nope' })).status).toBe(403);
    expect((await call('floor.view', A.slug, 'one', {})).status).toBe(403);
    await signInAs(await A.one.user('kitchen_device'));
    expect((await call('kitchen.board', A.slug, 'one', {})).status).toBe(200);
    expect((await call('cashier.board', A.slug, 'one', {})).status).toBe(403);
    await signInAs(await A.one.user('cashier'));
    expect((await call('settings.save', A.slug, 'one', { section: 'ordering', value: {} })).status).toBe(403);
    expect(
      (await call('payment.refund', A.slug, 'one', { attemptId: ANY, amountPaisa: 1, reason: 'nope nope' })).status,
    ).toBe(403);
    await signInAs(await A.one.user('branch_manager'));
    expect((await call('settings.save', A.slug, 'one', { section: 'billing', value: {} })).status).toBe(403);
    expect((await call('settings.save', A.slug, 'one', { section: 'payments', value: {} })).status).toBe(403);
  });
});

describe('guests', () => {
  const jar = () => (globalThis as unknown as { __cookies: Map<string, string> }).__cookies;
  async function g(token: string, op: string, body?: unknown) {
    const params = { params: Promise.resolve({ token, op }) };
    const url = `http://localhost/api/guest/${token}/${op}`;
    const kind = (guestOps as Record<string, { kind: string }>)[op].kind;
    const res =
      kind === 'query'
        ? await guestGet(new NextRequest(url), params)
        : await guestPost(new NextRequest(url, { method: 'POST', body: JSON.stringify(body ?? {}) }), params);
    return { status: res.status, text: await res.text() };
  }

  it('a guest at one table cannot read or touch another table, branch or restaurant', async () => {
    jar().set('guest_device', newDevice());
    const bVisit = (await resolveGuest(B.one.tokens[0], 'pop')).visit!;
    const mine = await g(A.one.tokens[2], 'state');
    expect(mine.status).toBe(200);
    for (const secret of [bVisit.id, bIds.order, bIds.bill, B.slug]) expect(mine.text).not.toContain(secret);
    expect(JSON.parse(mine.text).data.orders).toEqual([]);
    expect((await g(A.one.tokens[2], 'cancelOrder', { orderId: bIds.order })).status).toBe(409); // no visit here
    expect((await g(A.one.tokens[1], 'cancelOrder', { orderId: bIds.order })).status).toBe(409); // open, but not for this phone (D-90)
    expect(
      (await g(A.one.tokens[2], 'claimPayment', { methodConfigId: bIds.paymentMethod, idempotencyKey: newKey() }))
        .status,
    ).toBeGreaterThanOrEqual(400);
    expect(
      (await g(A.one.tokens[1], 'claimPayment', { methodConfigId: bIds.paymentMethod, idempotencyKey: newKey() }))
        .status,
    ).toBeGreaterThanOrEqual(400);
    const other = await placeOrder((await resolveGuest(A.one.tokens[3], 'x9')).ctx, {
      tableId: A.one.tables[3],
      input: { idempotencyKey: newKey(), lines: [line(A.one, A.one.item.chai)] },
      source: 'guest_qr',
    });
    expect((await g(A.one.tokens[2], 'state')).text).not.toContain(other.order.id);
    const foreignItem = await g(A.one.tokens[2], 'order', {
      idempotencyKey: newKey(),
      lines: [{ itemId: bIds.item, optionIds: [], quantity: 1, seenUnitPaisa: 1 }],
    });
    expect(foreignItem.status).toBe(409);
    expect(foreignItem.text).toContain('NOT_ON_MENU');
  });

  it('a phone that scans an open table sees nothing of it and cannot act in it until it is let in', async () => {
    jar().set('guest_device', newDevice());
    const open = (await resolveGuest(A.one.tokens[1], 'pop2')).visit!;
    const [order] = await rawSql()`select id from orders where session_id = ${open.id}`;
    const seen = await g(A.one.tokens[1], 'state');
    expect(seen.status).toBe(200);
    for (const secret of [open.id, order.id]) expect(seen.text).not.toContain(secret);
    expect(JSON.parse(seen.text).data).toMatchObject({ visit: null, orders: [], bill: null, tableCode: null, canJoin: true });
    expect((await g(A.one.tokens[1], 'cancelOrder', { orderId: order.id })).status).toBe(409);
    expect((await g(A.one.tokens[1], 'requestBill', {})).status).toBe(409);
    const wrong = String((Number(open.joinCode) + 1) % 10_000).padStart(4, '0');
    expect((await g(A.one.tokens[1], 'join', { code: wrong })).text).toContain('WRONG_CODE');
    // The code of one table opens no other table.
    expect((await g(A.one.tokens[2], 'join', { code: open.joinCode })).status).toBe(409);
    expect((await g(A.one.tokens[1], 'join', { code: open.joinCode })).status).toBe(200);
    expect(JSON.parse((await g(A.one.tokens[1], 'state')).text).data.orders).toHaveLength(1);
    // Let in at this table, it still cannot touch an order of another restaurant.
    expect((await g(A.one.tokens[1], 'cancelOrder', { orderId: bIds.order })).status).toBe(404);
  });

  it('unknown, guessed and revoked tokens look the same and reveal nothing', async () => {
    for (const t of ['x', 'AAAAAAAAAAAAAAAAAAAAAAAA', `${A.one.tokens[0].slice(0, -1)}_`, A.one.tables[0]]) {
      const r = await g(t, 'state');
      expect(r.status).toBe(404);
      expect(r.text).toContain('QR_INACTIVE');
    }
  });

  it('the same phone has unrelated identities in two restaurants', async () => {
    const raw = newDevice();
    const x = await resolveGuest(A.one.tokens[0], raw);
    const y = await resolveGuest(B.one.tokens[0], raw);
    expect(x.device).not.toBe(y.device);
    const stored = await rawSql()`select count(*)::int as n from session_guests where device_token_hash = ${raw}`;
    expect(stored[0].n).toBe(0);
  });

  it('a blocked phone cannot order or call', async () => {
    const raw = newDevice();
    jar().set('guest_device', raw);
    await g(A.two.tokens[2], 'order', { idempotencyKey: newKey(), lines: [line(A.two, A.two.item.chai)] });
    const s = await resolveGuest(A.two.tokens[2], raw);
    const guest = await rawSql()`select id from session_guests where device_token_hash = ${s.device}`;
    await signInAs(await A.two.user('branch_manager'));
    expect((await call('floor.blockGuest', A.slug, 'two', { guestId: guest[0].id, blocked: true })).status).toBe(200);
    jar().set('guest_device', raw);
    expect(
      (await g(A.two.tokens[2], 'order', { idempotencyKey: newKey(), lines: [line(A.two, A.two.item.chai)] })).text,
    ).toContain('GUEST_BLOCKED');
    expect((await g(A.two.tokens[2], 'request', { type: 'water' })).text).toContain('GUEST_BLOCKED');
  });

  it('a guest cannot mark a bill paid through any operation', async () => {
    const paid = Object.keys(guestOps).filter((k) => /pay|bill|claim|provider/i.test(k));
    expect(paid.sort()).toEqual(['claimPayment', 'requestBill', 'startProvider']);
    const [row] = await rawSql()`select status from payment_attempts where id = ${bIds.attempt}`;
    expect(row.status).toBe('CLAIMED');
    const [bill] = await rawSql()`select status, paid_paisa from bills where id = ${bIds.bill}`;
    expect(bill).toMatchObject({ status: 'ISSUED', paid_paisa: '0' });
  });
});

describe('database', () => {
  async function tenantTables() {
    return (
      await rawSql()<
        { t: string }[]
      >`select distinct table_name as t from information_schema.columns where table_schema = 'public' and column_name = 'org_id' order by 1`
    ).map((r) => r.t);
  }
  async function asUser<T>(
    userId: string,
    fn: (q: (text: string) => Promise<{ n: number } | 'denied'>) => Promise<T>,
  ): Promise<T> {
    return rawSql().begin(async (sql) => {
      const run = async (text: string) => {
        try {
          return await sql.savepoint(async (sp) => {
            await sp.unsafe(`set local role authenticated`);
            await sp.unsafe(
              `set local request.jwt.claims = '${JSON.stringify({ sub: userId, role: 'authenticated' })}'`,
            );
            const [r] = await sp.unsafe<{ n: number }[]>(text);
            await sp.unsafe('reset role');
            return { n: Number(r.n) };
          });
        } catch (e) {
          if ((e as { code?: string }).code === '42501') return 'denied' as const;
          throw e;
        }
      };
      return fn(run);
    }) as Promise<T>;
  }

  it('RLS is on for every table in the public schema', async () => {
    const off =
      await rawSql()`select relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`;
    expect(off.map((r) => r.relname)).toEqual([]);
  });

  it('an A user reads zero B rows from every tenant table, and no secrets of their own', async () => {
    const userId = await A.one.user('waiter');
    const tables = await tenantTables();
    expect(tables.length).toBeGreaterThan(55);
    const readable: string[] = [];
    await asUser(userId, async (q) => {
      for (const t of tables) {
        const r = await q(`select count(*)::int as n from "${t}" where org_id = '${B.id}'`);
        if (r !== 'denied') {
          readable.push(t);
          expect(r.n, t).toBe(0);
        }
      }
    });
    // Positive control: the allowlist is readable, and nothing else is.
    expect(readable.sort()).toEqual(['branches', 'memberships', 'realtime_signals']);
    await asUser(userId, async (q) => {
      expect(await q(`select count(*)::int as n from realtime_signals where branch_id = '${A.one.id}'`)).not.toEqual({
        n: 0,
      });
      expect(await q(`select count(*)::int as n from realtime_signals where branch_id = '${A.two.id}'`)).toEqual({
        n: 0,
      });
      expect(await q(`select count(*)::int as n from staff_pins`)).toBe('denied');
      expect(await q(`select count(*)::int as n from audit_logs`)).toBe('denied');
      expect(await q(`select count(*)::int as n from organizations`)).toEqual({ n: 1 });
      expect(
        await q(`with w as (update branches set name = 'hacked' returning 1) select count(*)::int as n from w`),
      ).toBe('denied');
    });
  });

  it('every tenant table has UNIQUE (org_id, id) or a tenant primary key, and tenant foreign keys', async () => {
    const loose: string[] = [];
    for (const t of await tenantTables()) {
      if (['audit_logs', 'platform_flags', 'payment_webhook_events'].includes(t)) continue;
      const keys = await rawSql()<{ cols: string[] }[]>`
        select array_agg(a.attname::text order by a.attnum) as cols from pg_constraint c
        join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
        where c.conrelid = ${t}::regclass and c.contype in ('u','p') group by c.oid`;
      const hasId =
        (
          await rawSql()`select 1 from information_schema.columns where table_schema='public' and table_name=${t} and column_name='id'`
        ).length > 0;
      if (hasId && !keys.some((k) => k.cols.includes('org_id') && k.cols.includes('id') && k.cols.length === 2))
        loose.push(`${t}: no unique (org_id, id)`);
    }
    // Any foreign key between two tenant tables must carry org_id or branch_id.
    const fks = await rawSql()<{ name: string; child: string; cols: string[] }[]>`
      select c.conname as name, c.conrelid::regclass::text as child, array_agg(a.attname::text) as cols
      from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
      where c.contype = 'f' and c.connamespace = 'public'::regnamespace
        and exists (select 1 from pg_attribute x where x.attrelid = c.conrelid and x.attname = 'org_id')
        and exists (select 1 from pg_attribute x where x.attrelid = c.confrelid and x.attname = 'org_id')
      group by c.oid`;
    for (const f of fks)
      if (!f.cols.includes('org_id') && !f.cols.includes('branch_id') && f.name !== 'branches_menu_version_fk')
        loose.push(`${f.child}.${f.name} has no tenant column`);
    expect(loose).toEqual([]);
  });

  it('composite foreign keys reject rows that point at another tenant', async () => {
    const [o] = await rawSql()`select * from orders where branch_id = ${A.one.id} limit 1`;
    const insert = (over: Record<string, string>) => {
      const v = {
        org_id: A.id,
        branch_id: A.one.id,
        session_id: o.session_id,
        table_id: o.table_id,
        menu_version_id: o.menu_version_id,
        ...over,
      };
      return rawSql()`insert into orders (org_id, branch_id, session_id, table_id, menu_version_id, order_number, business_date, source, status, config_version, idempotency_key, items_total_paisa)
        values (${v.org_id}, ${v.branch_id}, ${v.session_id}, ${v.table_id}, ${v.menu_version_id}, ${Math.floor(Math.random() * 1e6)}, '2020-01-01', 'staff', 'SUBMITTED', 1, ${newKey()}, 0)`;
    };
    await expect(insert({ table_id: bIds.table })).rejects.toThrow(/orders_table_fk/);
    await expect(insert({ table_id: A.two.tables[0] })).rejects.toThrow(/orders_table_fk/);
    await expect(insert({ session_id: bIds.visit })).rejects.toThrow(/orders_session_fk/);
    await expect(insert({ org_id: B.id })).rejects.toThrow(/foreign key/);
    await expect(
      rawSql()`insert into memberships (org_id, user_id, branch_id, role_key) values (${A.id}, ${ANY}, ${B.one.id}, 'waiter')`,
    ).rejects.toThrow(/memberships_branch_fk/);
    await expect(
      rawSql()`update branches set current_menu_version_id = (select current_menu_version_id from branches where id = ${B.one.id}) where id = ${A.one.id}`,
    ).rejects.toThrow(/branches_menu_version_fk/);
  });

  it('audit is append-only and is_demo never changes', async () => {
    await expect(rawSql()`update audit_logs set reason = 'x' where org_id = ${A.id}`).rejects.toThrow(/append-only/);
    await expect(rawSql()`delete from audit_logs where org_id = ${A.id}`).rejects.toThrow(/append-only/);
    await expect(rawSql()`update organizations set is_demo = true where id = ${A.id}`).rejects.toThrow(
      /is_demo cannot be changed/,
    );
    await expect(rawSql()`select app.wipe_demo_org(${A.id})`).rejects.toThrow(/REFUSED/);
    await expect(rawSql()`select app.delete_cancelled_org(${A.id})`).rejects.toThrow(/REFUSED/);
  });
});

describe('realtime, suspension, flags, demo', () => {
  it("signals of one branch never reach another branch's staff", async () => {
    const since = new Date(Date.now() - 60_000);
    const before = (await signalsSince(await B.one.ctx(), since)).length;
    await createServiceRequest((await resolveGuest(A.one.tokens[2], 'rt')).ctx, {
      tableId: A.one.tables[2],
      visitId: null,
      type: 'napkins',
    });
    expect((await signalsSince(await A.one.ctx(), since)).length).toBeGreaterThan(0);
    expect((await signalsSince(await B.one.ctx(), since)).length).toBe(before);
  });

  it('suspending A blocks A guests and staff writes; B is unaffected; data stays', async () => {
    const founder = { userId: ANY, name: 'Founder', email: 'f@x', role: 'platform_admin' as const };
    await setOrgStatus(founder, A.id, 'suspended', 'unpaid');
    const place = async (b: TestBranch) => {
      const s = await resolveGuest(b.tokens[2], newDevice());
      return placeOrder(s.ctx, {
        tableId: s.table.id,
        input: { idempotencyKey: newKey(), lines: [line(b, b.item.chai)] },
        source: 'guest_qr',
      });
    };
    await expect(place(A.two)).rejects.toMatchObject({ code: 'ORG_SUSPENDED' });
    expect((await place(B.one)).order.status).toBe('SUBMITTED');
    const state = await guestState(await resolveGuest(A.one.tokens[2], 'z'));
    expect(state.ordering).toMatchObject({ allowed: false, reason: 'suspended' });
    await signInAs(await A.one.user('org_owner'));
    expect((await call('cashier.board', A.slug, 'one', {})).status).toBe(200);
    const write = await call('floor.pauseBranch', A.slug, 'one', { paused: true });
    expect(write.status).toBe(403);
    expect(write.text).toContain('ORG_SUSPENDED');
    await setOrgStatus(founder, A.id, 'active', 'paid');
    // Another phone's visit is open at this table, so this new one waits for a yes (D-90): the order itself is in.
    expect((await place(A.two)).order.status).toBe('PENDING_APPROVAL');
  });

  it('a disabled module returns MODULE_DISABLED for that branch only; kill switches are per restaurant', async () => {
    await setConfig(A.one, { billing: { enabled: false } });
    await signInAs(await A.one.user('org_owner'));
    const r = await call('bill.issue', A.slug, 'one', { visitId: ANY });
    expect(r.status).toBe(403);
    expect(r.text).toContain('MODULE_DISABLED');
    expect((await call('bill.issue', A.slug, 'two', { visitId: ANY })).text).not.toContain('MODULE_DISABLED');
    await setConfig(A.one, { billing: { enabled: true } });
    const founder = { userId: ANY, name: 'F', email: 'f@x', role: 'platform_admin' as const };
    await setKillSwitch(founder, { orgId: A.id, flagKey: 'ordering.qr', on: true, reason: 'test' });
    expect(await isEnabled(await A.one.ctx(), 'ordering.qr')).toBe(false);
    expect(await isEnabled(await B.one.ctx(), 'ordering.qr')).toBe(true);
    await setKillSwitch(founder, { orgId: A.id, flagKey: 'ordering.qr', on: false, reason: 'test' });
    expect((await killedFlags(A.id)).size).toBe(0);
  });

  it('demo pane tokens work only in the demo restaurant they name', async () => {
    const demo = await makeOrg({ isDemo: true, oneBranch: true, config: CONFIG });
    const claims = { orgId: demo.id, branchId: demo.one.id, userId: await demo.one.user('kitchen'), role: 'kitchen' };
    const token = issuePaneToken(claims);
    const pane = readPaneToken(token)!;
    expect((await staffContext({ userId: pane.userId, pane }, demo.slug, 'one', META)).viaDemo).toBe(true);
    await expect(staffContext({ userId: pane.userId, pane }, A.slug, 'one', META)).rejects.toMatchObject({
      code: 'DEMO_ONLY',
    });
    // Even a correctly signed token naming a real restaurant is refused.
    const real = readPaneToken(
      issuePaneToken({ orgId: A.id, branchId: A.one.id, userId: await A.one.user('org_owner'), role: 'org_owner' }),
    )!;
    await expect(staffContext({ userId: real.userId, pane: real }, A.slug, 'one', META)).rejects.toMatchObject({
      code: 'DEMO_ONLY',
    });
    expect(readPaneToken(`${token}x`)).toBeNull();
    expect(readPaneToken(issuePaneToken(claims, -1))).toBeNull();
    const params = { params: Promise.resolve({ org: A.slug, branch: 'one', op: 'kitchen.board' }) };
    const res = await staffGet(
      new NextRequest(`http://localhost/api/staff/${A.slug}/one/kitchen.board`, {
        headers: { 'x-pane-token': issuePaneToken({ ...claims, orgId: A.id }) },
      }),
      params,
    );
    expect(res.status).toBe(403);
  });

  it('wiping the demo removes the demo and nothing else', async () => {
    const demo = await makeOrg({ isDemo: true, oneBranch: true, config: CONFIG });
    await populate(demo.one);
    const before = await fingerprint(B.id);
    await withTx(async (tx) => void (await tx.execute(`select app.wipe_demo_org('${demo.id}')`)));
    const left = await rawSql()`select 1 from organizations where id = ${demo.id}`;
    expect(left).toHaveLength(0);
    expect(await fingerprint(B.id)).toBe(before);
  });

  it('deleting a cancelled restaurant removes its orders, bills and stock log, and nothing else', async () => {
    const gone = await makeOrg({ oneBranch: true, config: CONFIG });
    await populate(gone.one);
    await rawSql()`insert into stock_moves (org_id, branch_id, stock_item_id, kind, quantity, cost_paisa, order_id, order_item_id)
      select o.org_id, o.branch_id, s.id, 'sale', -1, 1, o.id, i.id from orders o join order_items i on i.org_id = o.org_id and i.order_id = o.id
      cross join lateral (select id from stock_items where org_id = o.org_id limit 1) s where o.org_id = ${gone.id} on conflict do nothing`;
    const count = async () => {
      const [r] = await rawSql()<{ moves: number; lines: number; orders: number; audit: number }[]>`
        select (select count(*)::int from stock_moves where org_id = ${gone.id}) as moves, (select count(*)::int from bill_lines where org_id = ${gone.id}) as lines,
               (select count(*)::int from orders where org_id = ${gone.id}) as orders, (select count(*)::int from audit_logs where org_id = ${gone.id}) as audit`;
      return r;
    };
    for (const n of Object.values(await count())) expect(n).toBeGreaterThan(0);
    await rawSql()`update organizations set status = 'cancelled' where id = ${gone.id}`;
    const before = await fingerprint(B.id);
    await rawSql()`select app.delete_cancelled_org(${gone.id})`;
    expect(await count()).toEqual({ moves: 0, lines: 0, orders: 0, audit: 0 });
    expect(await rawSql()`select 1 from organizations where id = ${gone.id}`).toHaveLength(0);
    expect(await fingerprint(B.id)).toBe(before);
  });

  it('wiping refuses every restaurant it is not meant for, and a refusal changes nothing', async () => {
    const demo = await makeOrg({ isDemo: true, oneBranch: true, config: CONFIG });
    const cancelled = await makeOrg({ oneBranch: true, config: CONFIG });
    await rawSql()`update organizations set status = 'cancelled' where id = ${cancelled.id}`;
    const ids = [A.id, demo.id, cancelled.id];
    const before = await Promise.all(ids.map(fingerprint));
    // A real restaurant stays safe from the demo reset even after it has left.
    for (const id of [A.id, cancelled.id, newId()]) await expect(rawSql()`select app.wipe_demo_org(${id})`).rejects.toThrow(/REFUSED/);
    for (const id of [A.id, demo.id, newId()]) await expect(rawSql()`select app.delete_cancelled_org(${id})`).rejects.toThrow(/REFUSED/);
    expect(await Promise.all(ids.map(fingerprint))).toEqual(before);
  });

  it('the wipe functions keep their rights, and the audit log is locked again straight after a wipe', async () => {
    const functions = await rawSql()<{ name: string; definer: boolean; config: string[]; anyone: boolean; browser: boolean }[]>`
      select p.proname as name, p.prosecdef as definer, p.proconfig as config,
             exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where a.grantee = 0 and a.privilege_type = 'EXECUTE') as anyone,
             has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute') as browser
      from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname in ('wipe_demo_org', 'delete_cancelled_org') order by 1`;
    const safe = { definer: true, config: ['search_path=""'], anyone: false, browser: false };
    expect(functions.map((f) => ({ ...f }))).toEqual([{ name: 'delete_cancelled_org', ...safe }, { name: 'wipe_demo_org', ...safe }]);
    const demo = await makeOrg({ isDemo: true, oneBranch: true, config: CONFIG });
    await expect(
      rawSql().begin(async (tx) => {
        await tx`select app.wipe_demo_org(${demo.id})`;
        await tx`delete from audit_logs where org_id = ${A.id}`;
      }),
    ).rejects.toThrow(/append-only/);
  });
});
