import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { platformOps } from '@/app/api/_ops/platform';
import type { AnyStaffOp } from '@/app/api/_lib/op';
import { staffOps } from '@/app/api/_ops/staff';
import { rawSql } from '@/core/db';
import { newId } from '@/core/ids';
import { businessDate, clock } from '@/core/time';
import { dailyDigest, exportCsv } from '@/modules/analytics';
import { DEFAULT_BRANCH_CONFIG, getConfig } from '@/modules/config';
import { currentMenu, dealsOn, saveDeal } from '@/modules/menu';
import { listBranches, type PlatformActor } from '@/modules/platform';
import { issueBill, recordPayment } from '@/pipeline/billing';
import { digestText } from '@/pipeline/digest';
import { guestState, receiptView, resolveGuest } from '@/pipeline/guest';
import { joinLoyalty } from '@/pipeline/loyalty';
import { placeOrder } from '@/pipeline/orders';
import { applyCafeTemplate } from '@/pipeline/platform';
import { changeCountry, createBranch, founderBranchContext, publishMenu } from '@/pipeline/setup';
import { selfSignup } from '@/pipeline/signup';
import { makeInvite } from '@/pipeline/invite';
import { line, makeOrg, META, newKey, setConfig, type TestBranch, type TestOrg } from '../fixtures/tenants';

/** Restaurants outside Pakistan: their own money, their own clock, and nothing of Pakistan's (D-89). */
const founder: PlatformActor = { userId: newId(), name: 'founder@test', email: 'founder@test', role: 'platform_admin' };
const auto = { session: { opening: 'guest_auto' as const } };
let london: TestOrg;
let sydney: TestOrg;
beforeAll(async () => {
  [london, sydney] = await Promise.all([makeOrg({ oneBranch: true, country: 'GB', config: auto }), makeOrg({ oneBranch: true, country: 'AU', config: auto })]);
});
afterEach(() => clock.set(undefined));

const place = async (b: TestBranch, lines: ReturnType<typeof line>[], t = 0) => {
  const s = await resolveGuest(b.tokens[t], `d${t}`);
  return placeOrder(s.ctx, { tableId: s.table.id, input: { idempotencyKey: newKey(), lines }, source: 'guest_qr', device: { hash: s.device, locale: 'en' } });
};
const staffOp = async (b: TestBranch, name: string, input: unknown) => {
  const def = (staffOps as Record<string, AnyStaffOp>)[name];
  return (def.run as (ctx: unknown, i: unknown) => Promise<unknown>)(await b.ctx(), input);
};

describe('a restaurant in London', () => {
  it('sells, bills and prints receipts in pounds and pence', async () => {
    const b = london.one;
    const ctx = await b.ctx();
    expect(ctx.org).toMatchObject({ country: 'GB', currency: 'GBP' });
    expect(ctx.branch.timezone).toBe('Europe/London');

    // A burger at £8.90 twice and a tea at £2.50: £20.30, with no rounding to whole pounds.
    const { visit, order } = await place(b, [line(b, b.item.burger, 2), line(b, b.item.chai)]);
    expect(order.itemsTotalPaisa).toBe(2030);
    const state = await guestState(await resolveGuest(b.tokens[0], 'd0'));
    expect(state.restaurant.region).toEqual({ country: 'GB', currency: 'GBP', timeZone: 'Europe/London' });

    const cashier = await b.ctx('cashier');
    const bill = await issueBill(cashier, visit.id, 'cash');
    expect(bill).toMatchObject({ totalPaisa: 2030, roundingPaisa: 0, currency: 'GBP' });
    await recordPayment(cashier, { billId: bill.id, method: 'cash', amountPaisa: 2030, cashTenderedPaisa: 5000, idempotencyKey: newKey() });
    const [paid] = await rawSql()`select currency, amount_paisa from payment_attempts where bill_id = ${bill.id}`;
    expect(paid).toMatchObject({ currency: 'GBP' });
    expect((await receiptView(ctx.orgId, ctx.branchId, bill.id)).region).toEqual({ country: 'GB', currency: 'GBP', timeZone: 'Europe/London' });

    const today = businessDate(clock.now(), ctx.branch.businessDayStartsAt, ctx.branch.timezone);
    const csv = await exportCsv(ctx, 'days', today, today);
    expect(csv.split('\n')[0]).toContain('GBP');
    expect(csv).not.toMatch(/PKR|Rs/);
    const text = await digestText(await dailyDigest(ctx, today), { restaurant: 'Test', branch: 'One', product: 'P', currency: ctx.org.currency });
    expect(text.push).toMatch(/^Sales £20\.30/);
    expect(text.email).not.toMatch(/\bRs\b/);
  });

  it('cannot switch on JazzCash or Easypaisa', async () => {
    for (const providerKey of ['jazzcash', 'easypaisa'])
      await expect(staffOp(london.one, 'payments.saveMethod', { methodType: 'provider', providerKey, labelEn: 'Pay online', enabled: true, details: {} })).rejects.toMatchObject({ code: 'VALIDATION' });
  });

  it('stamp cards take a British mobile number and no other', async () => {
    const b = london.one;
    await setConfig(b, { loyalty: { enabled: true } });
    await place(b, [line(b, b.item.chai)], 1);
    const s = await resolveGuest(b.tokens[1], 'd1');
    await expect(joinLoyalty(s.ctx, { visit: s.visit!, phone: '0300 1234567', consent: true })).rejects.toMatchObject({ code: 'VALIDATION' });
    await joinLoyalty(s.ctx, { visit: s.visit!, phone: '07700 900123', consent: true });
    const members = await rawSql()`select phone_last4 from loyalty_members where org_id = ${london.id}`;
    expect(members.map((m) => m.phone_last4)).toEqual(['0123']);
  });

  it('sees no rupee price for its plan until the founder has set one in pounds', async () => {
    const orgOp = async (name: string) => ((staffOps as Record<string, AnyStaffOp>)[name].run as (ctx: unknown, i: unknown) => Promise<Record<string, unknown>>)(await london.orgCtx(), undefined);
    expect(await orgOp('org.subscription')).toMatchObject({ monthlyFeePaisa: null, setupFeePaisa: null });
    const plans = await platformOps['platform.plans'].run(founder as never, undefined as never, META as never);
    const p = plans.find((x) => x.code === 'demo')!;
    const fees = { monthlyFeePaisa: 3900, setupFeePaisa: 9900, branchFeePaisa: 2500 };
    try {
      await platformOps['platform.savePlan'].run(founder as never, { ...p, prices: { GBP: fees } } as never, META as never);
      expect(await orgOp('org.subscription')).toMatchObject({ monthlyFeePaisa: 3900 });
    } finally {
      await platformOps['platform.savePlan'].run(founder as never, { ...p, prices: {} } as never, META as never);
    }
  });
});

describe('a restaurant in Sydney', () => {
  it('its business day, order numbers and deals follow its own clock', async () => {
    const b = sydney.one;
    // 18:30 on the 14th in London and 23:30 in Karachi is already 05:30 on the 15th in Sydney: a new business day.
    clock.set(new Date('2027-01-14T18:30:00Z'));
    const { order } = await place(b, [line(b, b.item.chai)], 2);
    const [row] = await rawSql()`select business_date::text as d from orders where id = ${order.id}`;
    expect(row.d).toBe('2027-01-15');
    expect(order.itemsTotalPaisa).toBe(500); // A$5.00

    await saveDeal(await b.ctx(), { nameEn: 'Early bird', nameUr: null, rateBps: 1000, itemIds: [b.item.chai], categoryIds: [], days: [], fromTime: '05:00', toTime: '06:00', active: true } as never);
    await publishMenu(await b.ctx());
    const menu = (await currentMenu(await b.ctx()))!.snapshot;
    expect(dealsOn(menu, clock.now())).toHaveLength(1);
    expect(dealsOn(menu, new Date('2027-01-15T00:30:00Z'))).toHaveLength(0); // 11:30 in Sydney, 05:30 in Karachi
  });

  it('a branch in Perth keeps Perth time, and a time zone of another country is refused', async () => {
    const ctx = await sydney.orgCtx();
    const perth = await createBranch(ctx, { slug: 'perth', name: 'Perth', timeZone: 'Australia/Perth' });
    expect(perth.timezone).toBe('Australia/Perth');
    expect((await createBranch(ctx, { slug: 'bondi', name: 'Bondi' })).timezone).toBe('Australia/Sydney');
    await expect(createBranch(ctx, { slug: 'lahore', name: 'Lahore', timeZone: 'Asia/Karachi' })).rejects.toMatchObject({ code: 'VALIDATION' });
  });

  it('a new time zone reaches deals on the menu that is already live', async () => {
    const b = sydney.one;
    await setConfig(b, { businessDay: { timezone: 'Australia/Perth' } });
    const menu = (await currentMenu(await b.ctx()))!.snapshot;
    expect(menu.tz).toBe('Australia/Perth');
    expect(dealsOn(menu, new Date('2027-01-14T21:30:00Z'))).toHaveLength(1); // 05:30 in Perth
    await setConfig(b, { businessDay: { timezone: 'Australia/Sydney' } });
  });
});

describe('correcting the country of a new restaurant', () => {
  it('moves its currency, clock and untouched settings until the first order, and never after it', async () => {
    const org = await makeOrg({ oneBranch: true, config: auto });
    const b = org.one;
    await setConfig(b, { kitchen: { overdueAfterMinutes: 33 } });
    await expect(changeCountry(founder, META, { orgId: org.id, country: 'GB', timeZone: 'Asia/Karachi' })).rejects.toMatchObject({ code: 'VALIDATION' });
    await changeCountry(founder, META, { orgId: org.id, country: 'CA', timeZone: 'America/Vancouver' });
    const ctx = await b.ctx();
    expect(ctx.org).toMatchObject({ country: 'CA', currency: 'CAD' });
    expect(ctx.branch.timezone).toBe('America/Vancouver');
    const { config } = await getConfig(ctx);
    expect(config.kitchen.overdueAfterMinutes).toBe(33);
    expect(config.session.opening).toBe('guest_auto');
    expect(config.billing.rounding).toBe('none');
    expect((await currentMenu(ctx))!.snapshot.tz).toBe('America/Vancouver');
    const [log] = await rawSql()`select count(*)::int as n from audit_logs where org_id = ${org.id} and action like 'org.country%'`;
    expect(log.n).toBe(1);

    await place(b, [line(b, b.item.chai)]);
    await expect(changeCountry(founder, META, { orgId: org.id, country: 'GB', timeZone: 'Europe/London' })).rejects.toMatchObject({ code: 'CONFLICT' });
    expect((await b.ctx()).org.currency).toBe('CAD');
  });
});

describe('new restaurants', () => {
  it('an invited owner in Dubai starts in dirhams, with the starter menu priced for Dubai', async () => {
    const email = `dubai-${Date.now()}@example.test`;
    const made = await selfSignup(META, { restaurant: 'Marina Grill', branch: 'Marina', ownerName: 'A', email, password: 'a-long-password-1', phone: '050 123 4567', country: 'AE', tables: 2, kind: 'cafe_simple', invite: makeInvite(email).token });
    const [{ id }] = await rawSql()`select id from organizations where slug = ${made.orgSlug}`;
    const [branch] = await listBranches(id);
    expect(branch.timezone).toBe('Asia/Dubai');
    const ctx = await founderBranchContext(founder, id, branch.id, META);
    expect(ctx.org.currency).toBe('AED');
    await applyCafeTemplate(ctx);
    const [{ lo, hi }] = await rawSql()`select min(base_price_paisa)::int as lo, max(base_price_paisa)::int as hi from menu_items where org_id = ${id}`;
    expect(lo).toBeGreaterThanOrEqual(300); // AED 3
    expect(hi).toBeLessThanOrEqual(20_000); // AED 200, not thousands
  });
  it('a restaurant in Pakistan is exactly as it always was', async () => {
    const ctx = await (await makeOrg({ oneBranch: true })).one.ctx();
    expect(ctx.org).toMatchObject({ country: 'PK', currency: 'PKR' });
    expect((await getConfig(ctx)).config).toEqual(DEFAULT_BRANCH_CONFIG);
  });
});
