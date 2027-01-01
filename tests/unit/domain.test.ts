import { readFileSync } from 'node:fs';
import fc from 'fast-check';
import { afterEach, describe, expect, it } from 'vitest';

import { canGrantRole, defaultPermissions, PERMISSION_MATRIX, ROLE_KEYS } from '@/core/auth/permissions';
import { hashSecret, verifySecret } from '@/core/auth/passwords';
import { newTotpSecret, openSecret, sealSecret, totpAt, verifyTotp } from '@/core/auth/totp';
import { FLAG_KEYS, resolveFlag } from '@/core/flags';
import { bps, divRound, formatPaisa } from '@/core/money';
import type { Machine } from '@/core/state';
import { addDays, businessDate, businessDayRange, clock, isOpenAt } from '@/core/time';
import { billMachine, calculateBill, extractTax, roundTo, statusForPaid, type CalcInput } from '@/modules/billing/client';
import { applyPatch, branchConfigSchema, branchFlagsFromConfig, DEFAULT_BRANCH_CONFIG, PRESETS, readBranchConfig } from '@/modules/config/client';
import { deriveOrderStatus, ticketMachine, urgency } from '@/modules/kitchen/client';
import { diffSnapshots, isCategoryOpen, normalise, priceLine, resolveSnapshot, resolveStation, searchItems, type Catalogue, type MenuSnapshot } from '@/modules/menu/client';
import { guestMayCancel, orderMachine, wouldBeWastage } from '@/modules/ordering/client';
import { paymentMachine } from '@/modules/payments/client';
import { chooseAssignee, escalationLevel, taskMachine, taskVisibleTo, type Candidate } from '@/modules/service/client';
import { orderingAllowed, visitMachine } from '@/modules/session/client';

afterEach(() => clock.set(undefined));

describe('state machines', () => {
  function allows<S extends string, A extends string>(m: Machine<S, A>, states: readonly S[], actors: readonly A[]) {
    const ok = new Set<string>();
    for (const f of states) for (const t of states) for (const a of actors) if (m.can(f, t, a)) ok.add(`${f}>${t}:${a}`);
    for (const t of m.transitions) for (const a of t.actors) expect(m.transition(t.from, t.to, a)).toBe(t.to);
    // Everything not listed is refused, and nothing leaves a terminal state.
    for (const f of states) for (const t of states) for (const a of actors) if (!ok.has(`${f}>${t}:${a}`)) expect(() => m.transition(f, t, a)).toThrow(/not allowed/);
    return ok;
  }
  it('order', () => {
    const states = ['PENDING_APPROVAL', 'SUBMITTED', 'ACCEPTED', 'PREPARING', 'READY', 'PICKED_UP', 'SERVED', 'REJECTED', 'CANCELLED'] as const;
    const ok = allows(orderMachine, states, ['guest', 'staff', 'kitchen', 'system']);
    expect(ok.has('SUBMITTED>ACCEPTED:kitchen')).toBe(true);
    expect(ok.has('SUBMITTED>READY:kitchen')).toBe(false);
    expect(ok.has('PREPARING>CANCELLED:guest')).toBe(false);
    expect(ok.has('READY>SERVED:guest')).toBe(false);
    for (const end of ['SERVED', 'REJECTED', 'CANCELLED']) expect([...ok].some((x) => x.startsWith(`${end}>`))).toBe(false);
    expect(states.filter(guestMayCancel)).toEqual(['PENDING_APPROVAL', 'SUBMITTED']);
    expect(states.filter(wouldBeWastage)).toEqual(['PREPARING', 'READY', 'PICKED_UP']);
  });
  it('visit', () => {
    const states = ['PENDING_APPROVAL', 'OPEN', 'BILL_REQUESTED', 'BILL_OPEN', 'PAID', 'CLOSED', 'CANCELLED'] as const;
    const ok = allows(visitMachine, states, ['guest', 'staff', 'system']);
    expect(ok.has('PENDING_APPROVAL>OPEN:guest')).toBe(false);
    expect(ok.has('BILL_OPEN>PAID:guest')).toBe(false);
    expect(ok.has('OPEN>CLOSED:guest')).toBe(false);
    expect(orderingAllowed('BILL_REQUESTED', false)).toBe('bill_requested');
    expect(orderingAllowed('BILL_REQUESTED', true)).toBe('ok');
    expect(orderingAllowed('PAID', true)).toBe('bill_open');
    expect(orderingAllowed('CLOSED', true)).toBe('closed');
  });
  it('ticket, task, bill, payment', () => {
    allows(ticketMachine, ['NEW', 'ACKNOWLEDGED', 'IN_PROGRESS', 'READY', 'HANDED_OFF', 'CANCELLED'], ['kitchen', 'staff', 'system']);
    allows(taskMachine, ['OPEN', 'ASSIGNED', 'ACCEPTED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'], ['staff', 'system']);
    allows(billMachine, ['DRAFT', 'ISSUED', 'PARTIALLY_PAID', 'PAID', 'VOIDED'], ['staff', 'system']);
    const pay = allows(paymentMachine, ['CREATED', 'CLAIMED', 'PENDING', 'SUCCEEDED', 'REJECTED', 'FAILED', 'EXPIRED', 'CANCELLED'], ['staff', 'guest', 'provider', 'system']);
    // Hard rule 7, proven over the whole machine: a guest never reaches SUCCEEDED, and neither does "the system".
    expect([...pay].filter((x) => x.includes('>SUCCEEDED:')).sort()).toEqual(['CLAIMED>SUCCEEDED:staff', 'CREATED>SUCCEEDED:staff', 'PENDING>SUCCEEDED:provider']);
  });
  it('derives the order from its tickets', () => {
    expect(deriveOrderStatus(['NEW', 'NEW'])).toBeNull();
    expect(deriveOrderStatus(['ACKNOWLEDGED', 'NEW'])).toBeNull();
    expect(deriveOrderStatus(['IN_PROGRESS', 'NEW'])).toBe('PREPARING');
    expect(deriveOrderStatus(['READY', 'NEW'])).toBe('PREPARING');
    expect(deriveOrderStatus(['READY', 'CANCELLED'])).toBe('READY');
    expect(deriveOrderStatus(['READY', 'HANDED_OFF'])).toBe('READY');
    expect(deriveOrderStatus(['CANCELLED'])).toBeNull();
    expect([urgency(0, 15), urgency(629, 15), urgency(630, 15), urgency(900, 15)]).toEqual(['ok', 'ok', 'soon', 'overdue']);
  });
});

describe('bill calculation', () => {
  const base: CalcInput = { lines: [{ id: 'a', unitPaisa: 100_000, quantity: 1 }], adjustments: [], serviceChargeBps: 0, tax: null, rounding: 'none' };
  const cases: [string, Partial<CalcInput>, Partial<ReturnType<typeof calculateBill>>][] = [
    ['plain', {}, { subtotalPaisa: 100_000, totalPaisa: 100_000 }],
    ['several lines', { lines: [{ id: 'a', unitPaisa: 25_000, quantity: 3 }, { id: 'b', unitPaisa: 89_050, quantity: 2 }] }, { subtotalPaisa: 253_100, totalPaisa: 253_100 }],
    ['percent discount', { adjustments: [{ type: 'discount_percent', value: 1000 }] }, { discountPaisa: 10_000, totalPaisa: 90_000 }],
    ['percent before fixed, whatever the order given', { adjustments: [{ type: 'discount_amount', value: 20_000 }, { type: 'discount_percent', value: 5000 }] }, { adjustmentAmounts: [20_000, 50_000], totalPaisa: 30_000 }],
    ['discount never below zero', { adjustments: [{ type: 'discount_amount', value: 900_000 }] }, { discountPaisa: 100_000, totalPaisa: 0 }],
    ['comp', { adjustments: [{ type: 'comp', value: 100_000 }] }, { totalPaisa: 0 }],
    ['service charge on the discounted subtotal', { adjustments: [{ type: 'discount_percent', value: 1000 }], serviceChargeBps: 500 }, { serviceChargePaisa: 4_500, totalPaisa: 94_500 }],
    ['exclusive tax', { tax: { rateBps: 1600, inclusive: false, baseIncludesServiceCharge: false } }, { taxPaisa: 16_000, totalPaisa: 116_000 }],
    ['exclusive tax over service charge', { serviceChargeBps: 1000, tax: { rateBps: 1600, inclusive: false, baseIncludesServiceCharge: true } }, { taxPaisa: 17_600, totalPaisa: 127_600 }],
    ['inclusive tax is extracted, not added', { tax: { rateBps: 1600, inclusive: true, baseIncludesServiceCharge: false } }, { taxPaisa: 13_793, totalPaisa: 100_000, taxIsIncluded: true }],
    ['rounds to a rupee', { lines: [{ id: 'a', unitPaisa: 99_950, quantity: 1 }], rounding: 'nearest_1' }, { totalPaisa: 100_000, roundingPaisa: 50 }],
    ['rounds to five', { lines: [{ id: 'a', unitPaisa: 99_700, quantity: 1 }], rounding: 'nearest_5' }, { totalPaisa: 99_500, roundingPaisa: -200 }],
    ['rounds to ten', { lines: [{ id: 'a', unitPaisa: 99_700, quantity: 1 }], rounding: 'nearest_10' }, { totalPaisa: 100_000, roundingPaisa: 300 }],
    ['empty bill', { lines: [] }, { subtotalPaisa: 0, totalPaisa: 0 }],
  ];
  it.each(cases)('%s', (_n, over, expected) => expect(calculateBill({ ...base, ...over })).toMatchObject(expected));

  it('refuses nonsense', () => {
    expect(() => calculateBill({ ...base, lines: [{ id: 'a', unitPaisa: 1.5, quantity: 1 }] })).toThrow();
    expect(() => calculateBill({ ...base, lines: [{ id: 'a', unitPaisa: 100, quantity: 0 }] })).toThrow();
    expect(() => calculateBill({ ...base, lines: [{ id: 'a', unitPaisa: -1, quantity: 1 }] })).toThrow();
  });

  const arb = fc.record({
    lines: fc.array(fc.record({ id: fc.uuid(), unitPaisa: fc.integer({ min: 0, max: 5_000_000 }), quantity: fc.integer({ min: 1, max: 50 }) }), { maxLength: 25 }),
    adjustments: fc.array(
      fc.oneof(
        fc.record({ type: fc.constant('discount_percent' as const), value: fc.integer({ min: 0, max: 10_000 }) }),
        fc.record({ type: fc.constantFrom('discount_amount' as const, 'comp' as const), value: fc.integer({ min: 0, max: 10_000_000 }) }),
      ),
      { maxLength: 4 },
    ),
    serviceChargeBps: fc.integer({ min: 0, max: 5000 }),
    tax: fc.option(fc.record({ rateBps: fc.integer({ min: 0, max: 5000 }), inclusive: fc.boolean(), baseIncludesServiceCharge: fc.boolean() })),
    rounding: fc.constantFrom('none' as const, 'nearest_1' as const, 'nearest_5' as const, 'nearest_10' as const),
  });
  it('properties: never negative, whole paisa, rounding within bounds, sums consistent', () => {
    const step = { none: 1, nearest_1: 100, nearest_5: 500, nearest_10: 1000 };
    fc.assert(
      fc.property(arb, (input) => {
        const r = calculateBill(input);
        for (const v of Object.values(r)) if (typeof v === 'number') expect(Number.isSafeInteger(v)).toBe(true);
        expect(r.totalPaisa).toBeGreaterThanOrEqual(0);
        expect(r.discountPaisa).toBeLessThanOrEqual(r.subtotalPaisa);
        expect(r.adjustmentAmounts.reduce((s, x) => s + x, 0)).toBe(r.discountPaisa);
        expect(Math.abs(r.roundingPaisa)).toBeLessThanOrEqual(step[input.rounding] / 2);
        expect(r.totalPaisa % step[input.rounding]).toBe(0);
        const added = r.taxIsIncluded ? 0 : r.taxPaisa;
        expect(r.subtotalPaisa - r.discountPaisa + r.serviceChargePaisa + added + r.roundingPaisa).toBe(r.totalPaisa);
        expect(Object.values(r.lineTotals).reduce((s, x) => s + x, 0)).toBe(r.subtotalPaisa);
      }),
      { numRuns: 500 },
    );
  });
  it('inclusive extraction is consistent: net + tax on net gives the price back', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 50_000_000 }), fc.integer({ min: 0, max: 5000 }), (amount, rate) => {
        const tax = extractTax(amount, rate);
        expect(Math.abs(bps(amount - tax, rate) - tax)).toBeLessThanOrEqual(1);
      }),
    );
  });
  it('helpers', () => {
    expect([divRound(5, 2), divRound(-5, 2), divRound(4, 3), divRound(0, 7)]).toEqual([3, -3, 1, 0]);
    expect([roundTo(149, 'nearest_1'), roundTo(150, 'nearest_1')]).toEqual([100, 200]);
    expect([statusForPaid(0, 100), statusForPaid(40, 100), statusForPaid(100, 100), statusForPaid(0, 0)]).toEqual(['ISSUED', 'PARTIALLY_PAID', 'PAID', 'PAID']);
    expect(formatPaisa(125_000, 'en', 'PKR')).toBe('Rs 1,250');
    expect(formatPaisa(125_050, 'en', 'PKR')).toBe('Rs 1,250.50');
    expect(formatPaisa(-500, 'en', 'PKR')).toBe('−Rs 5');
    expect(formatPaisa(125_000, 'ur', 'PKR')).toBe('1,250 روپے');
  });
});

describe('business day', () => {
  const tz = 'Asia/Karachi';
  it.each([
    ['2026-11-21T20:30:00Z', '2026-11-21'], // 01:30 local
    ['2026-11-21T23:59:59Z', '2026-11-21'], // 04:59:59
    ['2026-11-22T00:00:00Z', '2026-11-22'], // 05:00 exactly
    ['2026-11-22T12:00:00Z', '2026-11-22'],
  ])('%s → %s', (at, day) => expect(businessDate(new Date(at), '05:00', tz)).toBe(day));
  it('ranges join up without gaps, also across a DST change', () => {
    for (const [zone, start] of [[tz, '05:00'], ['Europe/London', '04:00']] as const) {
      let day = '2026-10-20';
      for (let i = 0; i < 15; i++) {
        const { from, to } = businessDayRange(day, start, zone);
        expect(businessDate(from, start, zone)).toBe(day);
        expect(businessDate(new Date(to.getTime() - 1000), start, zone)).toBe(day);
        day = addDays(day, 1);
        expect(businessDayRange(day, start, zone).from.getTime()).toBe(to.getTime());
      }
    }
  });
  it('opening hours may run past midnight', () => {
    const hours = { fri: [{ open: '18:00', close: '02:00' }] };
    expect(isOpenAt(hours, new Date('2026-11-27T14:00:00Z'), tz)).toBe(true); // Fri 19:00
    expect(isOpenAt(hours, new Date('2026-11-27T20:30:00Z'), tz)).toBe(true); // Sat 01:30
    expect(isOpenAt(hours, new Date('2026-11-27T21:30:00Z'), tz)).toBe(false); // Sat 02:30
    expect(isOpenAt({}, new Date(), tz)).toBe(true);
  });
});

describe('configuration', () => {
  it('defaults are valid and match Appendix A of the masterplan', () => {
    expect(branchConfigSchema.safeParse(DEFAULT_BRANCH_CONFIG).success).toBe(true);
    const plan = readFileSync('PRODUCT_MASTERPLAN.md', 'utf8');
    const json = JSON.parse(/# APPENDIX A[\s\S]*?```json\n([\s\S]*?)```/.exec(plan.replace(/\r/g, ''))![1]) as Record<string, Record<string, unknown>>;
    const ours = DEFAULT_BRANCH_CONFIG as unknown as Record<string, Record<string, unknown>>;
    for (const [section, value] of Object.entries(json)) {
      if (typeof value !== 'object') expect(ours[section]).toEqual(value);
      else for (const [k, v] of Object.entries(value)) expect(ours[section][k], `${section}.${k}`).toEqual(v);
    }
  });
  it('each bad field falls back on its own and is reported', () => {
    const { config, problems } = readBranchConfig({ ordering: { maxItemsPerOrder: -4, allowItemNotes: false }, kitchen: 'broken', payments: { staticQrRequiresStaffVerification: false } });
    expect(config.ordering).toMatchObject({ maxItemsPerOrder: 30, allowItemNotes: false });
    expect(config.kitchen).toEqual(DEFAULT_BRANCH_CONFIG.kitchen);
    expect(config.payments.staticQrRequiresStaffVerification).toBe(true);
    expect(problems.sort()).toEqual(['kitchen', 'ordering.maxItemsPerOrder', 'payments.staticQrRequiresStaffVerification']);
    for (const junk of [null, undefined, 5, [], 'x', { a: 1 }]) expect(readBranchConfig(junk).config).toEqual(DEFAULT_BRANCH_CONFIG);
  });
  it('the locked payment rule cannot be written', () => {
    expect(branchConfigSchema.safeParse({ ...DEFAULT_BRANCH_CONFIG, payments: { ...DEFAULT_BRANCH_CONFIG.payments, staticQrRequiresStaffVerification: false } }).success).toBe(false);
  });
  it('presets give valid configs', () => {
    for (const p of Object.values(PRESETS)) expect(branchConfigSchema.safeParse(applyPatch(DEFAULT_BRANCH_CONFIG, p as never)).success).toBe(true);
    expect(applyPatch(DEFAULT_BRANCH_CONFIG, PRESETS.cafe_simple as never).kitchen).toMatchObject({ acceptStep: false, overdueAfterMinutes: 15 });
  });
  it('flags need all four levels', () => {
    const on = { plan: { 'ai.assistant': true }, org: {}, branch: {}, killed: new Set<string>() };
    expect(resolveFlag('ai.assistant', on)).toBe(true);
    expect(resolveFlag('ai.assistant', { ...on, plan: {} })).toBe(false);
    expect(resolveFlag('ai.assistant', { ...on, org: { 'ai.assistant': false } })).toBe(false);
    expect(resolveFlag('ai.assistant', { ...on, branch: { 'ai.assistant': false } })).toBe(false);
    expect(resolveFlag('ai.assistant', { ...on, killed: new Set(['ai.assistant']) })).toBe(false);
    expect(Object.keys(branchFlagsFromConfig(DEFAULT_BRANCH_CONFIG)).every((k) => (FLAG_KEYS as readonly string[]).includes(k))).toBe(true);
  });
});

describe('permissions', () => {
  it('match the matrix in Appendix B of the masterplan, cell by cell', () => {
    const plan = readFileSync('PRODUCT_MASTERPLAN.md', 'utf8').replace(/\r/g, '');
    const rows = [...plan.slice(plan.indexOf('# APPENDIX B'), plan.indexOf('# APPENDIX C')).matchAll(/^\| `([a-z._]+)`[^|]*\|(.+)\|$/gm)];
    expect(rows).toHaveLength(Object.keys(PERMISSION_MATRIX).length);
    for (const [, key, cells] of rows) {
      const granted = cells.split('|').flatMap((c, i) => (c.includes('●') ? [ROLE_KEYS[i]] : []));
      expect([...PERMISSION_MATRIX[key as keyof typeof PERMISSION_MATRIX]].sort(), key).toEqual(granted.sort());
    }
  });
  it('nobody grants their own level or higher', () => {
    expect(canGrantRole('branch_manager', 'cashier')).toBe(true);
    for (const r of ['branch_manager', 'org_admin', 'org_owner'] as const) expect(canGrantRole('branch_manager', r)).toBe(false);
    expect(canGrantRole('org_admin', 'org_admin')).toBe(false);
    expect(canGrantRole('waiter', 'waiter')).toBe(false);
    expect(canGrantRole('org_owner', 'org_owner')).toBe(true);
    expect(defaultPermissions('kitchen_device')).not.toContain('bill.view');
  });
});

describe('menu', () => {
  const cat: Catalogue = {
    categories: [
      { id: 'c1', branchId: null, nameEn: 'Chai', nameUr: 'چائے', sortOrder: 1, schedule: null },
      { id: 'c2', branchId: 'b2', nameEn: 'Only B2', nameUr: null, sortOrder: 2, schedule: null },
    ],
    items: [
      { id: 'i1', branchId: null, categoryId: 'c1', nameEn: 'Karak Chai', nameUr: 'کڑک چائے', descriptionEn: 'Strong', descriptionUr: null, basePricePaisa: 20_000, imagePath: null, spiceLevel: null, isVegetarian: true, containsEn: null, containsUr: null, tags: ['signature'], aliases: ['tea', 'doodh patti'], prepMinutesEstimate: 5, sortOrder: 2 },
      { id: 'i2', branchId: null, categoryId: 'c1', nameEn: 'Coffee', nameUr: null, descriptionEn: null, descriptionUr: null, basePricePaisa: 30_000, imagePath: null, spiceLevel: null, isVegetarian: null, containsEn: null, containsUr: null, tags: [], aliases: [], prepMinutesEstimate: null, sortOrder: 1 },
      { id: 'i3', branchId: 'b2', categoryId: 'c2', nameEn: 'B2 Special', nameUr: null, descriptionEn: null, descriptionUr: null, basePricePaisa: 1, imagePath: null, spiceLevel: 3, isVegetarian: null, containsEn: null, containsUr: null, tags: [], aliases: [], prepMinutesEstimate: null, sortOrder: 1 },
    ],
    variants: [
      { id: 'v1', itemId: 'i2', nameEn: 'Regular', nameUr: null, pricePaisa: 30_000, isDefault: false, sortOrder: 1 },
      { id: 'v2', itemId: 'i2', nameEn: 'Large', nameUr: null, pricePaisa: 40_000, isDefault: false, sortOrder: 2 },
    ],
    groups: [{ id: 'g1', nameEn: 'Sugar', nameUr: null, minSelect: 0, maxSelect: 1, required: true }],
    options: [
      { id: 'o1', groupId: 'g1', nameEn: 'No', nameUr: null, priceDeltaPaisa: 0, isDefault: false, sortOrder: 1 },
      { id: 'o2', groupId: 'g1', nameEn: 'Gur', nameUr: null, priceDeltaPaisa: 2_000, isDefault: false, sortOrder: 2 },
    ],
    itemGroups: [{ itemId: 'i1', groupId: 'g1', sortOrder: 1 }],
    overrides: [{ itemId: 'i1', pricePaisa: 22_000, variantPrices: null, hidden: false }],
    stations: [
      { id: 's1', isDefault: true, sortOrder: 1 },
      { id: 's2', isDefault: false, sortOrder: 2 },
    ],
    routes: [
      { categoryId: 'c1', itemId: null, stationId: 's2' },
      { categoryId: null, itemId: 'i2', stationId: 's1' },
    ],
  };
  const menu = resolveSnapshot(cat, 'b1');
  it('resolves one branch: overrides applied, other branches left out, sorted', () => {
    expect(menu.items.map((i) => i.id)).toEqual(['i2', 'i1']);
    expect(menu.items[1].pricePaisa).toBe(22_000);
    expect(menu.categories.map((c) => c.id)).toEqual(['c1']);
    expect(resolveSnapshot({ ...cat, overrides: [] }, 'b2').items.map((i) => i.id)).toContain('i3');
    expect(resolveSnapshot({ ...cat, overrides: [{ itemId: 'i1', pricePaisa: null, variantPrices: null, hidden: true }] }, 'b1').items.map((i) => i.id)).toEqual(['i2']);
    expect(resolveSnapshot({ ...cat, stations: [] }, 'b1').items).toEqual([]);
  });
  it('routes item → category → default, ignoring archived stations', () => {
    expect(resolveStation(cat, 'i2', 'c1')).toBe('s1');
    expect(resolveStation(cat, 'i1', 'c1')).toBe('s2');
    expect(resolveStation(cat, 'i3', 'c2')).toBe('s1');
    expect(resolveStation({ ...cat, stations: [cat.stations[0]] }, 'i1', 'c1')).toBe('s1');
    expect(resolveStation({ ...cat, stations: [] }, 'i1', 'c1')).toBeNull();
  });
  it('prices a line and enforces its rules', () => {
    expect(priceLine(menu, { itemId: 'i1', optionIds: ['o2'] })).toMatchObject({ ok: true, line: { unitPaisa: 24_000 } });
    expect(priceLine(menu, { itemId: 'i1', optionIds: [] })).toMatchObject({ ok: false, problem: 'TOO_FEW_OPTIONS' });
    expect(priceLine(menu, { itemId: 'i1', optionIds: ['o1', 'o2'] })).toMatchObject({ ok: false, problem: 'TOO_MANY_OPTIONS' });
    expect(priceLine(menu, { itemId: 'i2', optionIds: [] })).toMatchObject({ ok: false, problem: 'VARIANT_REQUIRED' });
    expect(priceLine(menu, { itemId: 'i2', variantId: 'v2', optionIds: [] })).toMatchObject({ ok: true, line: { unitPaisa: 40_000 } });
    expect(priceLine(menu, { itemId: 'i1', variantId: 'v1', optionIds: ['o1'] })).toMatchObject({ ok: false, problem: 'VARIANT_UNKNOWN' });
    expect(priceLine(menu, { itemId: 'nope', optionIds: [] })).toMatchObject({ ok: false, problem: 'NOT_ON_MENU' });
  });
  it('diffs what publishing would change', () => {
    const next: MenuSnapshot = { ...menu, items: [{ ...menu.items[0], variants: menu.items[0].variants.map((v) => ({ ...v, pricePaisa: v.pricePaisa + 1 })) }, { ...menu.items[1], descriptionEn: 'New words' }, { ...menu.items[1], id: 'new', nameEn: 'New' }] };
    const d = diffSnapshots(menu, next);
    expect([d.added.length, d.removed.length, d.priceChanged.length, d.edited.length]).toEqual([1, 0, 1, 1]);
    expect(diffSnapshots(null, menu).added).toHaveLength(2);
    expect(diffSnapshots(menu, menu)).toEqual({ added: [], removed: [], priceChanged: [], edited: [] });
  });
  it('finds items in English, Urdu and Roman Urdu', () => {
    for (const q of ['chai', 'chaye', 'CHAAY', 'tea', 'doodh patti', 'dudh patti', 'چائے', 'kadak']) expect(searchItems(menu, q).map((i) => i.id), q).toContain('i1');
    expect(searchItems(menu, 'kofee').map((i) => i.id)).toEqual(['i2']);
    expect(searchItems(menu, 'pizza')).toEqual([]);
    expect(normalise('  Karrak   CHAYE!! ')).toBe('karak chai');
  });
  it('respects category schedules, also past midnight', () => {
    const at = (t: string) => new Date(`2026-11-25T${t}:00+05:00`);
    const breakfast = { schedule: { from: '08:00', to: '12:00' } };
    expect([isCategoryOpen(breakfast, at('07:59'), 'Asia/Karachi'), isCategoryOpen(breakfast, at('08:00'), 'Asia/Karachi'), isCategoryOpen(breakfast, at('12:00'), 'Asia/Karachi')]).toEqual([false, true, false]);
    expect(isCategoryOpen({ schedule: { from: '22:00', to: '02:00' } }, at('01:00'), 'Asia/Karachi')).toBe(true);
  });
});

describe('tasks', () => {
  const c = (userId: string, o: Partial<Candidate> = {}): Candidate => ({ userId, roleKey: 'waiter', onShift: true, areaIds: [], openTasks: 0, lastAssignedAt: 0, ...o });
  it('assignment modes', () => {
    const staff = [c('a', { openTasks: 2, areaIds: ['g'] }), c('b', { openTasks: 1, lastAssignedAt: 9 }), c('d', { openTasks: 1, lastAssignedAt: 3 }), c('off', { onShift: false }), c('m', { roleKey: 'branch_manager' })];
    expect(chooseAssignee('broadcast', 'g', staff)).toBeNull();
    expect(chooseAssignee('manual', 'g', staff)).toBeNull();
    expect(chooseAssignee('section', 'g', staff)).toBe('a');
    expect(chooseAssignee('section', 'roof', staff)).toBeNull();
    expect(chooseAssignee('round_robin', null, staff)).toBe('d');
    expect(chooseAssignee('round_robin', null, [])).toBeNull();
  });
  it('escalation and visibility', () => {
    const cfg = { firstAfterSeconds: 90, managerAfterSeconds: 240 };
    expect([89, 90, 239, 240].map((s) => escalationLevel(s, cfg))).toEqual([0, 1, 1, 2]);
    expect(taskVisibleTo({ assignedTo: 'x', escalationLevel: 0 }, 'me', false, 'section')).toBe(false);
    expect(taskVisibleTo({ assignedTo: 'x', escalationLevel: 1 }, 'me', false, 'section')).toBe(true);
    expect(taskVisibleTo({ assignedTo: null, escalationLevel: 0 }, 'me', false, 'manual')).toBe(false);
    expect(taskVisibleTo({ assignedTo: null, escalationLevel: 0 }, 'me', false, 'broadcast')).toBe(true);
    expect(taskVisibleTo({ assignedTo: 'x', escalationLevel: 0 }, 'me', true, 'manual')).toBe(true);
  });
});

describe('secrets', () => {
  it('hashes and verifies', async () => {
    const h = await hashSecret('1234');
    expect(h).not.toContain('1234');
    expect(await verifySecret('1234', h)).toBe(true);
    expect(await verifySecret('1235', h)).toBe(false);
    expect(await verifySecret('1234', null)).toBe(false);
  });
  it('TOTP matches RFC 6238 and each code works once', () => {
    const rfc = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
    expect(totpAt(rfc, Math.floor(59 / 30))).toBe('287082');
    expect(totpAt(rfc, Math.floor(1111111109 / 30))).toBe('081804');
    const s = newTotpSecret();
    const now = new Date('2026-11-25T10:00:00Z');
    const step = Math.floor(now.getTime() / 30_000);
    expect(verifyTotp(s, totpAt(s, step), now, null)).toBe(step);
    expect(verifyTotp(s, totpAt(s, step), now, step)).toBeNull();
    expect(verifyTotp(s, totpAt(s, step - 5), now, null)).toBeNull();
    expect(openSecret('k', sealSecret('k', s))).toBe(s);
    expect(() => openSecret('other', sealSecret('k', s))).toThrow();
  });
});
