import { beforeEach, describe, expect, it } from 'vitest';

import { addDays, businessDate, clock } from '@/core/time';
import { profit } from '@/modules/analytics';
import {
  addExpense,
  budgetUsedBps,
  dueDates,
  expenseCategoryList,
  listExpenses,
  postDueRecurring,
  saveRecurring,
  updateExpense,
  voidExpense,
} from '@/modules/expenses';
import * as inv from '@/modules/inventory';
import { toReorder, runningBalance } from '@/modules/inventory';
import { issueBill, recordPayment } from '@/pipeline/billing';
import { resolveGuest } from '@/pipeline/guest';
import { ticketsOfOrder } from '@/modules/kitchen';
import { ticketAction } from '@/pipeline/kitchen';
import { placeOrder } from '@/pipeline/orders';
import { markServed } from '@/pipeline/visits';
import { drain, line, makeOrg, newKey, setConfig, type TestBranch } from '../fixtures/tenants';

/** The back office (D-68): expenses, monthly bills, suppliers and their bills, counts, and profit. */
let b: TestBranch;
beforeEach(async () => {
  b = (await makeOrg({ oneBranch: true, config: { session: { opening: 'guest_auto' } } })).one;
});
const owner = () => b.ctx();
const todayOf = async () => {
  const c = await owner();
  return businessDate(clock.now(), c.branch.businessDayStartsAt, c.branch.timezone);
};

describe('expenses (D-68)', () => {
  it('categories start from the presets; an expense is recorded once per key; a voided one leaves the totals', async () => {
    const ctx = await owner();
    const cats = await expenseCategoryList(ctx);
    expect(cats.map((c) => c.presetKey)).toContain('rent');
    expect((await expenseCategoryList(ctx)).length).toBe(cats.length); // no second copy
    const rent = cats.find((c) => c.presetKey === 'rent')!;
    const today = await todayOf();
    const key = newKey();
    const a = await addExpense(ctx, {
      categoryId: rent.id,
      amountPaisa: 25_000_000,
      spentOn: today,
      payWay: 'bank',
      idempotencyKey: key,
    });
    const again = await addExpense(ctx, {
      categoryId: rent.id,
      amountPaisa: 25_000_000,
      spentOn: today,
      payWay: 'bank',
      idempotencyKey: key,
    });
    expect(again.id).toBe(a.id);
    expect((await listExpenses(ctx, today, today)).length).toBe(1);
    await updateExpense(ctx, a.id, { categoryId: rent.id, amountPaisa: 24_000_000, spentOn: today, payWay: 'cash' });
    expect((await profit(ctx, today, today)).totals.expensesPaisa).toBe(24_000_000);
    await voidExpense(ctx, a.id, 'Entered twice');
    expect((await profit(ctx, today, today)).totals.expensesPaisa).toBe(0);
    await expect(voidExpense(ctx, a.id, 'again')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      addExpense(ctx, {
        categoryId: rent.id,
        amountPaisa: 100,
        spentOn: addDays(today, 2),
        payWay: 'cash',
        idempotencyKey: newKey(),
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
  });

  it('a monthly bill posts on its day, this month and last, never before it starts, and only once', async () => {
    expect(dueDates({ dayOfMonth: 5, startsOn: '2026-10-01' }, '2026-11-03')).toEqual(['2026-10-05']);
    expect(dueDates({ dayOfMonth: 1, startsOn: '2026-11-02' }, '2026-12-02')).toEqual(['2026-12-01']);
    expect(dueDates({ dayOfMonth: 1, startsOn: '2027-01-01' }, '2026-12-02')).toEqual([]);
    const ctx = await owner();
    const salaries = (await expenseCategoryList(ctx)).find((c) => c.presetKey === 'salaries')!;
    const today = await todayOf();
    await saveRecurring(ctx, {
      categoryId: salaries.id,
      amountPaisa: 50_000_000,
      dayOfMonth: 1,
      payWay: 'bank',
      startsOn: addDays(today, -70),
      active: true,
    });
    const first = await postDueRecurring(ctx);
    expect(first).toBe(2);
    expect(await postDueRecurring(ctx)).toBe(0);
    expect(budgetUsedBps(5_000, 10_000)).toBe(5_000);
  });
});

describe('suppliers and their bills (D-68)', () => {
  async function setup() {
    await setConfig(b, { inventory: { enabled: true } });
    const ctx = await owner();
    const chicken = await inv.saveStockItem(ctx, {
      nameEn: 'Chicken',
      unit: 'g',
      costPer1000Paisa: 90_000,
      lowAt: 2_000,
    });
    const supplier = await inv.saveSupplier(ctx, { name: 'Bilal Poultry', phone: '03001234567' });
    return { ctx, chicken, supplier };
  }
  const level = async (id: string) => (await inv.stockOverview(await owner())).items.find((i) => i.id === id)!;

  it('a bill brings stock in at its cost; what was not paid is owed until a payment; the server adds it up', async () => {
    const { ctx, chicken, supplier } = await setup();
    const today = await todayOf();
    const key = newKey();
    const bill = await inv.addPurchase(ctx, {
      supplierId: supplier.id,
      billNo: '881',
      purchasedOn: today,
      lines: [{ stockItemId: chicken.id, quantity: 10_000, costPaisa: 1_000_000 }],
      paidPaisa: 400_000,
      payWay: 'cash',
      idempotencyKey: key,
    });
    expect(bill.totalPaisa).toBe(1_000_000);
    expect(
      (
        await inv.addPurchase(ctx, {
          supplierId: supplier.id,
          purchasedOn: today,
          lines: [{ stockItemId: chicken.id, quantity: 10_000, costPaisa: 1_000_000 }],
          paidPaisa: 0,
          idempotencyKey: key,
        })
      ).id,
    ).toBe(bill.id);
    expect((await level(chicken.id)).onHand).toBe(10_000);
    expect((await level(chicken.id)).costPer1000Paisa).toBe(100_000); // Rs 10,000 for 10 kg
    expect((await level(chicken.id)).supplierId).toBe(supplier.id); // became its usual supplier
    expect((await inv.supplierBalances(ctx)).get(supplier.id)?.owedPaisa).toBe(600_000);
    await inv.addSupplierPayment(ctx, {
      supplierId: supplier.id,
      amountPaisa: 500_000,
      paidOn: today,
      payWay: 'bank',
      idempotencyKey: newKey(),
    });
    const statement = await inv.supplierStatement(ctx, supplier.id);
    expect(statement.map((e) => e.balancePaisa)).toEqual([600_000, 100_000]);
    // Without a supplier, a bill is paid in full; paying more than the bill is refused.
    await expect(
      inv.addPurchase(ctx, {
        supplierId: supplier.id,
        purchasedOn: today,
        lines: [{ stockItemId: chicken.id, quantity: 1, costPaisa: 100 }],
        paidPaisa: 200,
        idempotencyKey: newKey(),
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
    const cash = await inv.addPurchase(ctx, {
      supplierId: null,
      purchasedOn: today,
      lines: [{ stockItemId: chicken.id, quantity: 1_000, costPaisa: 100_000 }],
      paidPaisa: 0,
      idempotencyKey: newKey(),
    });
    expect((await inv.listPurchases(ctx, today, today)).find((p) => p.id === cash.id)?.paidPaisa).toBe(100_000);
  });

  it('voiding a bill takes its stock back out and stops it counting towards what is owed', async () => {
    const { ctx, chicken, supplier } = await setup();
    const today = await todayOf();
    const bill = await inv.addPurchase(ctx, {
      supplierId: supplier.id,
      purchasedOn: today,
      lines: [{ stockItemId: chicken.id, quantity: 5_000, costPaisa: 500_000 }],
      paidPaisa: 0,
      idempotencyKey: newKey(),
    });
    await inv.voidPurchase(ctx, bill.id, 'Wrong supplier');
    expect((await level(chicken.id)).onHand).toBe(0);
    expect((await inv.supplierBalances(ctx)).get(supplier.id)?.owedPaisa ?? 0).toBe(0);
    await expect(inv.voidPurchase(ctx, bill.id, 'again')).rejects.toMatchObject({ code: 'CONFLICT' });
    expect((await profit(ctx, today, today)).totals.boughtPaisa).toBe(0);
  });

  it('a full count reports what went missing at cost; waste keeps its reason; the reorder list fills back to the level', async () => {
    const { ctx, chicken } = await setup();
    await inv.moveStock(ctx, { stockItemId: chicken.id, kind: 'count', quantity: 5_000 });
    const today = await todayOf();
    const before = (await profit(ctx, today, today)).totals.countLossPaisa;
    const [change] = await inv.countStock(ctx, [{ stockItemId: chicken.id, counted: 4_000 }], 'Night count');
    expect(change).toMatchObject({ delta: -1_000, valuePaisa: -90_000 });
    await inv.moveStock(ctx, { stockItemId: chicken.id, kind: 'waste', quantity: 500, reason: 'expired' });
    const p = await profit(ctx, today, today);
    expect(p.totals.countLossPaisa - before).toBe(90_000);
    expect(p.waste).toEqual([{ reason: 'expired', costPaisa: 45_000 }]);
    const ledger = await inv.stockLedger(ctx, {
      from: new Date(Date.now() - 3_600_000),
      to: new Date(Date.now() + 3_600_000),
      kinds: ['waste'],
    });
    expect(ledger.map((m) => m.reason)).toEqual(['expired']);
    expect(toReorder(3_500, 10_000, 2_000)).toBe(6_500);
    expect(toReorder(3_500, 0, 2_000)).toBe(500);
    expect(toReorder(3_500, 0, 0)).toBe(0);
    expect(runningBalance([{ owedPaisa: 5 }, { owedPaisa: -3 }]).map((x) => x.balancePaisa)).toEqual([5, 2]);
  });
});

describe('profit (D-68)', () => {
  it('sales leave out tax; stock used comes from the recipes; expenses come off; net = sales − used − expenses', async () => {
    await setConfig(b, { inventory: { enabled: true } });
    const ctx = await owner();
    const chicken = await inv.saveStockItem(ctx, { nameEn: 'Chicken', unit: 'g', costPer1000Paisa: 100_000 });
    await inv.saveRecipe(ctx, b.item.burger, [{ variantId: null, stockItemId: chicken.id, quantity: 200 }]);
    await inv.moveStock(ctx, { stockItemId: chicken.id, kind: 'count', quantity: 10_000 });
    const s = await resolveGuest(b.tokens[0], 'p0');
    const { visit, order } = await placeOrder(s.ctx, {
      tableId: s.table.id,
      input: { idempotencyKey: newKey(), lines: [line(b, b.item.burger, 2)] },
      source: 'guest_qr',
      device: { hash: s.device, locale: 'en' },
    });
    await drain();
    const k = await b.ctx('kitchen');
    for (const t of await ticketsOfOrder(k, order.id))
      for (const a of ['acknowledge', 'start', 'ready'] as const) await ticketAction(k, t.id, a);
    await markServed(await b.ctx('waiter'), order.id);
    const cashier = await b.ctx('cashier');
    const bill = await issueBill(cashier, visit.id, 'cash');
    await recordPayment(cashier, {
      billId: bill.id,
      method: 'cash',
      amountPaisa: bill.totalPaisa,
      idempotencyKey: newKey(),
    });
    const today = await todayOf();
    const other = (await expenseCategoryList(ctx)).find((c) => c.presetKey === 'other')!;
    await addExpense(ctx, {
      categoryId: other.id,
      amountPaisa: 10_000,
      spentOn: today,
      payWay: 'cash',
      idempotencyKey: newKey(),
    });
    const p = await profit(ctx, today, today);
    expect(p.totals.salesPaisa).toBe(bill.totalPaisa - bill.taxPaisa);
    expect(p.totals.saleUsePaisa).toBe(40_000); // 400 g at Rs 1,000/kg
    expect(p.totals.netProfitPaisa).toBe(p.totals.salesPaisa - p.totals.stockUsedPaisa - 10_000);
    expect(p.days.find((d) => d.date === today)?.salesPaisa).toBe(p.totals.salesPaisa);
    expect(p.categories.find((c) => c.id === other.id)?.totalPaisa).toBe(10_000);
  });
});

describe('receipt photos (D-69)', () => {
  it('a receipt is re-encoded into private storage without its location data, kept with the expense, and read by the AI', async () => {
    const sharp = (await import('sharp')).default;
    const { storage } = await import('@/core/storage');
    const { storeReceiptImage } = await import('@/core/storage/images');
    const { readReceipt } = await import('@/modules/ai');
    const { getExpense } = await import('@/modules/expenses');
    const ctx = await owner();
    const photo = await sharp({ create: { width: 1200, height: 1800, channels: 3, background: '#ffffff' } })
      .jpeg()
      .withExif({ IFD0: { Make: 'TestPhone' }, GPS: { GPSLatitude: '31/1 31/1 0/1' } } as never)
      .toBuffer();
    const raw = `org/${ctx.orgId}/uploads/receipt/test${Date.now()}`;
    await storage().write('private', raw, photo, 'image/jpeg');
    const kept = await storeReceiptImage(ctx.orgId, raw);
    expect(kept).toMatch(new RegExp(`^org/${ctx.orgId}/receipts/.+\.jpg$`));
    const meta = await sharp(await storage().read('private', kept)).metadata();
    expect(meta.exif).toBeUndefined();
    expect(Math.max(meta.width!, meta.height!)).toBeLessThanOrEqual(1600);
    await expect(storage().read('private', raw)).rejects.toBeTruthy(); // the raw upload is gone
    // Another restaurant's path is refused.
    await expect(
      storeReceiptImage(ctx.orgId, `org/00000000-0000-0000-0000-000000000000/uploads/receipt/x`),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });

    const other = (await expenseCategoryList(ctx)).find((c) => c.presetKey === 'other')!;
    const e = await addExpense(ctx, {
      categoryId: other.id,
      amountPaisa: 50_000,
      spentOn: await todayOf(),
      payWay: 'cash',
      receiptPath: kept,
      idempotencyKey: newKey(),
    });
    expect((await getExpense(ctx, e.id)).receiptPath).toBe(kept);
    await updateExpense(ctx, e.id, {
      categoryId: other.id,
      amountPaisa: 50_000,
      spentOn: await todayOf(),
      payWay: 'cash',
    });
    expect((await getExpense(ctx, e.id)).receiptPath).toBe(kept); // an edit without a photo keeps it

    const r = await readReceipt(ctx, { data: photo, mediaType: 'image/jpeg' });
    expect(r).toMatchObject({ demo: true, amountPaisa: 485_000, category: 'repairs' }); // the mock says it is a sample
  });
});

describe('things to check and the morning summary (D-71)', () => {
  async function servedVisit(t: number) {
    const s = await resolveGuest(b.tokens[t], `a${t}`);
    const { visit, order } = await placeOrder(s.ctx, {
      tableId: s.table.id,
      input: { idempotencyKey: newKey(), lines: [line(b, b.item.burger, 2)] },
      source: 'guest_qr',
      device: { hash: s.device, locale: 'en' },
    });
    await drain();
    const k = await b.ctx('kitchen');
    for (const tk of await ticketsOfOrder(k, order.id))
      for (const a of ['acknowledge', 'start', 'ready'] as const) await ticketAction(k, tk.id, a);
    await markServed(await b.ctx('waiter'), order.id);
    return { visit, order };
  }

  it('a table closed unpaid, a void and a discount are named, with who did them and how much', async () => {
    const { alertsFor } = await import('@/modules/analytics');
    const { closeVisit } = await import('@/pipeline/visits');
    const { discountBill, voidBill } = await import('@/pipeline/billing');
    const cashier = await b.ctx('cashier');
    const manager = await b.ctx('branch_manager');
    // 1. Served, never billed, closed by the manager.
    const one = await servedVisit(0);
    await closeVisit(manager, one.visit.id, { override: true, reason: 'Guest left', billingEnabled: true });
    // 2. Billed and voided.
    const two = await servedVisit(1);
    const voided = await issueBill(cashier, two.visit.id, 'cash');
    await voidBill(manager, voided.id, 'Entered on the wrong table');
    // 3. Discounted and paid.
    const three = await servedVisit(2);
    const { prepareBill } = await import('@/pipeline/billing');
    const bill = await prepareBill(cashier, three.visit.id, 'cash');
    await discountBill(cashier, bill.id, { type: 'discount_percent', value: 1000, reason: 'Regular guest' });
    const today = await todayOf();
    const alerts = await alertsFor(manager, today, today);
    const kinds = alerts.map((a) => a.kind);
    expect(kinds[0]).toBe('closed_unpaid'); // most serious first
    expect(alerts[0]).toMatchObject({ severity: 'critical', count: 1, amountPaisa: one.order.itemsTotalPaisa });
    expect(alerts[0].people[0].name).toBeTruthy();
    expect(alerts.find((a) => a.kind === 'void')).toMatchObject({
      count: 1,
      amountPaisa: voided.totalPaisa,
      detail: 'Entered on the wrong table',
    });
    expect(alerts.find((a) => a.kind === 'discount')?.count).toBe(1);
  });

  it('the summary is sent once a day, skips an empty day, and reads as words', async () => {
    const { dailyDigest } = await import('@/modules/analytics');
    const { digestText, sendDigest } = await import('@/pipeline/digest');
    const manager = await b.ctx('branch_manager');
    const today = await todayOf();
    expect(await sendDigest(manager, addDays(today, -30))).toMatchObject({ sent: false }); // nothing happened that day
    const { visit } = await servedVisit(0);
    const cashier = await b.ctx('cashier');
    const bill = await issueBill(cashier, visit.id, 'cash');
    await recordPayment(cashier, {
      billId: bill.id,
      method: 'cash',
      amountPaisa: bill.totalPaisa,
      idempotencyKey: newKey(),
    });
    const d = await dailyDigest(manager, today);
    expect(d).toMatchObject({ bills: 1, salesPaisa: bill.totalPaisa - bill.taxPaisa });
    expect(d.topDishes[0].quantity).toBe(2);
    const text = await digestText(d, { restaurant: 'Test', branch: 'Main', product: 'QRServing', currency: 'PKR' });
    // Money is written with a non-breaking space after "Rs", so the line never splits between them.
    expect(text.push).toMatch(/^Sales Rs\s[\d,]+, food cost \d+%/);
    expect(text.push).toContain(', 1 bill');
    expect(text.push).toContain('Nothing unusual');
    expect(text.email).toContain('Best sellers:');
    expect((await sendDigest(manager, today)).sent).toBe(true);
    expect((await sendDigest(manager, today)).sent).toBe(false); // once
  });
});

describe('plan ahead (D-73)', () => {
  it('expects from the same weekday, turns dishes into ingredients, and says what is short', async () => {
    const { forecast } = await import('@/modules/analytics');
    const { rawSql } = await import('@/core/db');
    await setConfig(b, { inventory: { enabled: true } });
    const ctx = await owner();
    const chicken = await inv.saveStockItem(ctx, {
      nameEn: 'Chicken',
      unit: 'g',
      costPer1000Paisa: 100_000,
      lowAt: 500,
    });
    await inv.saveRecipe(ctx, b.item.burger, [{ variantId: null, stockItemId: chicken.id, quantity: 150 }]);
    await inv.moveStock(ctx, { stockItemId: chicken.id, kind: 'count', quantity: 1000 });
    // Three burgers sold "a week ago today".
    const s = await resolveGuest(b.tokens[0], 'f0');
    const { order } = await placeOrder(s.ctx, {
      tableId: s.table.id,
      input: { idempotencyKey: newKey(), lines: [line(b, b.item.burger, 3)] },
      source: 'guest_qr',
      device: { hash: s.device, locale: 'en' },
    });
    await drain();
    const today = await todayOf();
    await rawSql()`update orders set business_date = ${addDays(today, -7)}::date where id = ${order.id}`;
    const f = await forecast(ctx, today, 1);
    // Weighted average over four weeks: 3 × 0.4 = 1.2 portions, trend 1 (nothing in the two weeks before).
    expect(f.dishes[0]).toMatchObject({ id: b.item.burger, expected: 1 });
    const c = f.ingredients.find((x) => x.id === chicken.id)!;
    expect(c.needed).toBe(180); // 1.2 × 150 g
    expect(c.leftBefore).toBe(550); // 1,000 g − 450 g used by the three
    expect(c.short).toBe(130); // 180 needed + 500 cushion − 550 left
    expect(c.costPaisa).toBe(13_000);
  });
});

describe('supplier prices (D-74)', () => {
  it('tracks the price per kg on each bill, flags a rise of 10% or more, and names the cheapest supplier', async () => {
    const { priceHistory, alertsFor } = await import('@/modules/analytics');
    const { readSupplierBill } = await import('@/modules/ai');
    await setConfig(b, { inventory: { enabled: true } });
    const ctx = await owner();
    const chicken = await inv.saveStockItem(ctx, { nameEn: 'Chicken', unit: 'g', costPer1000Paisa: 90_000 });
    const a = await inv.saveSupplier(ctx, { name: 'Bilal Poultry' });
    const c = await inv.saveSupplier(ctx, { name: 'City Poultry' });
    const today = await todayOf();
    const bill = (supplierId: string, on: string, kg: number, rupees: number) =>
      inv.addPurchase(ctx, {
        supplierId,
        purchasedOn: on,
        lines: [{ stockItemId: chicken.id, quantity: kg * 1000, costPaisa: rupees * 100 }],
        paidPaisa: rupees * 100,
        payWay: 'cash',
        idempotencyKey: newKey(),
      });
    await bill(c.id, addDays(today, -10), 10, 8_800); // Rs 880/kg
    await bill(a.id, addDays(today, -5), 10, 9_000); // Rs 900/kg
    await bill(a.id, today, 10, 10_000); // Rs 1,000/kg: +11%
    const [p] = await priceHistory(ctx, 90);
    expect(p).toMatchObject({ id: chicken.id, changeBps: 1111, lowPaisa: 88_000, highPaisa: 100_000 });
    expect(p.last).toMatchObject({ per1000Paisa: 100_000, supplier: 'Bilal Poultry' });
    expect(p.suppliers[0]).toMatchObject({ supplier: 'City Poultry', averagePaisa: 88_000 });
    const rise = (await alertsFor(ctx, today, today)).find((x) => x.kind === 'price_rise');
    expect(rise).toMatchObject({ severity: 'warning', count: 1 });
    expect(rise?.detail).toContain('Chicken +11% (Bilal Poultry)');
    // A bill photo is read against the restaurant's own ingredients; the mock says it is a sample.
    const read = await readSupplierBill(ctx, { data: Buffer.from('x'), mediaType: 'image/jpeg' }, [
      { id: chicken.id, name: 'Chicken', unit: 'g' },
    ]);
    expect(read.demo).toBe(true);
    expect(read.lines[0]).toMatchObject({ stockItemId: chicken.id, quantity: 5000, costPaisa: 250_000 });
    expect(read.lines[1].stockItemId).toBeNull(); // index 1 is not in a one-item list
  });
});
