import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { clock } from '@/core/time';
import { expenseCategoryList, listExpenses } from '@/modules/expenses';
import { setOwnPin } from '@/modules/identity';
import { ticketsOfOrder } from '@/modules/kitchen';
import { addAdvance, clockIn, clockOut, clockWithPin, payroll, saveShift, setPayRate } from '@/modules/people';
import { issueBill, prepareBill, recordPayment, redeemOfferCode, undoDiscount } from '@/pipeline/billing';
import { guestState, resolveGuest } from '@/pipeline/guest';
import { ticketAction } from '@/pipeline/kitchen';
import { joinLoyalty, loyaltyOfVisit, signUpForOffer } from '@/pipeline/loyalty';
import { placeOrder } from '@/pipeline/orders';
import { paySalary } from '@/pipeline/payroll';
import { markServed } from '@/pipeline/visits';
import { drain, line, makeOrg, newKey, setConfig, type TestBranch } from '../fixtures/tenants';

/** Wi-Fi, points, sign-up codes (D-79) and staff attendance and pay (D-77). */
let b: TestBranch;
beforeEach(async () => {
  b = (await makeOrg({ oneBranch: true, config: { session: { opening: 'guest_auto' } } })).one;
});
afterEach(() => clock.set(undefined));

const cashier = () => b.ctx('cashier');
const guest = (t = 0) => resolveGuest(b.tokens[t], `d${t}`);
async function order(t = 0) {
  const s = await guest(t);
  return placeOrder(s.ctx, { tableId: s.table.id, input: { idempotencyKey: newKey(), lines: [line(b, b.item.burger)] }, source: 'guest_qr', device: { hash: s.device, locale: 'en' } });
}
async function serve(orderId: string) {
  const k = await b.ctx('kitchen');
  for (const t of await ticketsOfOrder(k, orderId)) for (const a of ['acknowledge', 'start', 'ready'] as const) await ticketAction(k, t.id, a);
  await markServed(await b.ctx('waiter'), orderId);
}

describe('guest Wi-Fi (D-79)', () => {
  it('shows only to a table that is open now, and only when switched on', async () => {
    expect((await guestState(await guest())).wifi).toBeNull();
    await setConfig(b, { wifi: { enabled: true, network: 'Cafe Guest', password: 'chai1234' } });
    expect((await guestState(await guest())).wifi).toBeNull(); // scanned, nothing ordered: no table open
    await order();
    expect((await guestState(await guest())).wifi).toEqual({ network: 'Cafe Guest', password: 'chai1234' });
    await setConfig(b, { wifi: { enabled: false } });
    expect((await guestState(await guest())).wifi).toBeNull();
  });
});

describe('loyalty points (D-79)', () => {
  it('a paid bill earns one point per so many rupees; the reward costs the points set', async () => {
    await setConfig(b, { loyalty: { enabled: true, mode: 'points', rupeesPerPoint: 100, pointsForReward: 10, minBillPaisa: 0, rewardPaisa: 20_000 } });
    const { visit, order: o } = await order();
    const s = await guest();
    await joinLoyalty(s.ctx, { visit: s.visit!, phone: '03001234567', consent: true });
    await serve(o.id);
    const bill = await issueBill(await cashier(), visit.id, 'cash');
    await recordPayment(await cashier(), { billId: bill.id, method: 'cash', amountPaisa: bill.totalPaisa, idempotencyKey: newKey() });
    await drain();
    const card = (await loyaltyOfVisit(await cashier(), visit.id)).card!;
    expect(card.mode).toBe('points');
    expect(card.stamps).toBe(Math.floor(bill.totalPaisa / 10_000));
    expect(card.needed).toBe(10);
  });
});

describe('sign-up offer codes (D-79)', () => {
  const details = { name: 'Sana', phone: '0300 7654321', email: 'Sana@Example.com', birthday: '1995-04-12' };
  beforeEach(() => setConfig(b, { welcomeOffer: { enabled: true, rewardPaisa: 60_000, minBillPaisa: 0, validDays: 30 } }));

  it('one sign-up per number; the code works from the next day, once, and comes back if taken off', async () => {
    clock.set(new Date('2026-11-10T13:00:00+05:00'));
    const s = await guest();
    const r = await signUpForOffer(s.ctx, { ...details, deviceHash: s.device });
    expect(r.code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(r).toMatchObject({ validFrom: '2026-11-11', validTo: '2026-12-10' });
    await expect(signUpForOffer(s.ctx, { ...details, deviceHash: 'other' })).rejects.toMatchObject({ code: 'DUPLICATE' });

    const { visit } = await order();
    const c = await cashier();
    const draft = await prepareBill(c, visit.id, 'cash');
    await expect(redeemOfferCode(c, draft.id, r.code)).rejects.toMatchObject({ details: { reason: 'early' } });
    await expect(redeemOfferCode(c, draft.id, 'ZZZZ-ZZZZ')).rejects.toMatchObject({ details: { reason: 'unknown' } });

    clock.set(new Date('2026-11-11T13:00:00+05:00'));
    const used = await redeemOfferCode(c, draft.id, r.code.toLowerCase().replace('-', ' '));
    expect(used.name).toBe('Sana');
    const adj = used.bill.adjustments.find((a) => a.source === 'offer')!;
    expect(adj.amountPaisa).toBe(Math.min(60_000, draft.totalPaisa));
    await expect(redeemOfferCode(c, draft.id, r.code)).rejects.toMatchObject({ details: { reason: 'used' } });

    await undoDiscount(c, draft.id, adj.id);
    await redeemOfferCode(c, draft.id, r.code); // works again after being taken off

    clock.set(new Date('2026-12-11T13:00:00+05:00'));
    const late = await signUpForOffer((await guest(1)).ctx, { ...details, phone: '03001112222', deviceHash: 'x' });
    expect(late.validFrom).toBe('2026-12-12');
  });

  it('switched off, nobody can sign up', async () => {
    await setConfig(b, { welcomeOffer: { enabled: false } });
    const s = await guest();
    await expect(signUpForOffer(s.ctx, { ...details, deviceHash: s.device })).rejects.toMatchObject({ code: 'MODULE_DISABLED' });
  });
});

describe('attendance and payroll (D-77)', () => {
  it('clocking in twice is one shift; a wrong PIN is refused; a month is paid once and booked under Salaries', async () => {
    const owner = await b.ctx();
    const waiter = await b.ctx('waiter');
    const waiterId = await b.user('waiter');
    clock.set(new Date('2026-11-10T09:00:00+05:00'));
    const a = await clockIn(owner, waiterId, 'self');
    expect((await clockIn(owner, waiterId, 'self')).id).toBe(a.id);
    clock.set(new Date('2026-11-10T17:30:00+05:00'));
    expect((await clockOut(owner, waiterId, 'self'))?.clockOut).toBeTruthy();
    expect(await clockOut(owner, waiterId, 'self')).toBeNull();

    await setOwnPin(waiter, '4321');
    await expect(clockWithPin(owner, waiterId, '0000')).rejects.toMatchObject({ code: 'WRONG_PIN' });
    clock.set(new Date('2026-11-11T09:00:00+05:00'));
    expect((await clockWithPin(owner, waiterId, '4321')).state).toBe('in');
    clock.set(new Date('2026-11-11T16:00:00+05:00'));
    expect((await clockWithPin(owner, waiterId, '4321')).state).toBe('out');
    clock.set(new Date('2026-11-30T20:00:00+05:00'));
    // A forgotten day, added by the manager.
    await saveShift(owner, { userId: waiterId, clockIn: new Date('2026-11-12T09:00:00+05:00'), clockOut: new Date('2026-11-12T15:00:00+05:00') });
    await setPayRate(owner, { userId: waiterId, monthlyPaisa: 3_900_000, workingDays: 26 });
    await addAdvance(owner, { userId: waiterId, amountPaisa: 100_000, givenOn: '2026-11-15' });
    const line0 = (await payroll(owner, '2026-11')).find((l) => l.userId === waiterId)!;
    expect(line0).toMatchObject({ daysWorked: 3, minutesWorked: 8.5 * 60 + 7 * 60 + 6 * 60, salaryPaisa: 450_000, advancesPaisa: 100_000 });

    const slip = await paySalary(owner, { userId: waiterId, month: '2026-11', deductionPaisa: 0, bonusPaisa: 50_000, payWay: 'cash' });
    expect(slip.netPaisa).toBe(450_000 + 50_000 - 100_000);
    await expect(paySalary(owner, { userId: waiterId, month: '2026-11', deductionPaisa: 0, bonusPaisa: 0, payWay: 'cash' })).rejects.toMatchObject({ code: 'CONFLICT' });
    const salaries = (await expenseCategoryList(owner)).find((c) => c.presetKey === 'salaries')!;
    const booked = (await listExpenses(owner, '2026-11-01', '2026-11-30')).filter((e) => e.categoryId === salaries.id);
    expect(booked.map((e) => e.amountPaisa)).toEqual([500_000]);
    const after = (await payroll(owner, '2026-11')).find((l) => l.userId === waiterId)!;
    expect(after.payslip?.id).toBe(slip.id);
    expect(after.advances).toHaveLength(1); // the advance now belongs to this payslip
  });

  it('a month in the future cannot be paid, nor someone without a salary', async () => {
    const owner = await b.ctx();
    const waiterId = await b.user('waiter');
    clock.set(new Date('2026-11-10T09:00:00+05:00'));
    await expect(paySalary(owner, { userId: waiterId, month: '2026-12', deductionPaisa: 0, bonusPaisa: 0, payWay: 'cash' })).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(paySalary(owner, { userId: waiterId, month: '2026-11', deductionPaisa: 0, bonusPaisa: 0, payWay: 'cash' })).rejects.toMatchObject({ code: 'VALIDATION' });
  });
});

describe('food safety (D-78)', () => {
  it('a checklist is done once a day; unsafe readings need a note; missed checks show in things to check', async () => {
    const safety = await import('@/modules/safety');
    const { alertsFor } = await import('@/modules/analytics');
    const kitchen = await b.ctx('kitchen');
    clock.set(new Date('2026-11-10T10:00:00+05:00'));
    const [opening] = await safety.checklists(kitchen);
    const answers = opening.items.map((i, n) => ({ key: i.key, ok: n !== 0, note: n === 0 ? 'Soap ran out, refilled' : null }));
    await expect(safety.doCheck(kitchen, { slot: 'opening', results: answers.slice(1) })).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(safety.doCheck(kitchen, { slot: 'opening', results: answers.map((a) => ({ ...a, note: null })) })).rejects.toMatchObject({ code: 'VALIDATION' });
    expect((await safety.doCheck(kitchen, { slot: 'opening', results: answers })).problems).toBe(1);
    await expect(safety.doCheck(kitchen, { slot: 'opening', results: answers })).rejects.toMatchObject({ code: 'DUPLICATE' });

    const fridge = (await safety.units(kitchen)).find((u) => u.kind === 'fridge')!;
    expect((await safety.logTemperature(kitchen, { unitId: fridge.id, tenths: 40 })).ok).toBe(true);
    await expect(safety.logTemperature(kitchen, { unitId: fridge.id, tenths: 90 })).rejects.toMatchObject({ code: 'VALIDATION' });
    expect((await safety.logTemperature(kitchen, { unitId: fridge.id, tenths: 90, note: 'Door left open; closed it' })).ok).toBe(false);

    clock.set(new Date('2026-11-12T10:00:00+05:00'));
    const alert = (await alertsFor(await b.ctx(), '2026-11-10', '2026-11-11')).find((a) => a.kind === 'safety');
    expect(alert).toMatchObject({ count: 3, detail: '1', severity: 'warning' }); // closing on the 10th, both on the 11th
  });
});

describe('brand colours from a logo (D-86)', () => {
  it('finds the logo’s strong colours and skips white, black and grey', async () => {
    const sharp = (await import('sharp')).default;
    const { storage } = await import('@/core/storage');
    const { logoColors } = await import('@/core/storage/images');
    const owner = await b.ctx();
    // Red on the left, blue on the right, a white border and black text-like bar.
    const png = await sharp({ create: { width: 120, height: 60, channels: 4, background: '#ffffff' } })
      .composite([
        { input: await sharp({ create: { width: 60, height: 40, channels: 4, background: '#c0392b' } }).png().toBuffer(), left: 0, top: 10 },
        { input: await sharp({ create: { width: 40, height: 40, channels: 4, background: '#1766d6' } }).png().toBuffer(), left: 70, top: 10 },
        { input: await sharp({ create: { width: 120, height: 6, channels: 4, background: '#000000' } }).png().toBuffer(), left: 0, top: 54 },
      ])
      .png()
      .toBuffer();
    const path = `org/${owner.orgId}/uploads/logo/test-logo`;
    await storage().write('private', path, png, 'image/png');
    const colors = await logoColors(owner.orgId, path, false);
    expect(colors.length).toBeGreaterThanOrEqual(2);
    const near = (hex: string, target: string) =>
      Math.hypot(...[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) - parseInt(target.slice(i, i + 2), 16))) < 40;
    expect(near(colors[0], '#c0392b')).toBe(true); // the larger area first
    expect(colors.some((c) => near(c, '#1766d6'))).toBe(true);
    await expect(logoColors(owner.orgId, 'org/someone-else/uploads/logo/x', false)).rejects.toBeTruthy();
  });
});
