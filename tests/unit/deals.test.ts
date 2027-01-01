import { describe, expect, it } from 'vitest';

import { mobileNumber } from '@/core/region';
import { cardOf } from '@/modules/loyalty/client';
import { dealFor, dealsOn, isDealOn, priceLine, resolveSnapshot, shownPrice, type Catalogue } from '@/modules/menu/client';

/** Timed deals, meal-deal prices and pairings (D-58). Karachi is UTC+5 all year. */
const at = (local: string) => new Date(`${local}+05:00`);
const item = (id: string, categoryId: string, price: number, extra: Partial<Catalogue['items'][number]> = {}): Catalogue['items'][number] => ({
  id,
  branchId: null,
  categoryId,
  nameEn: id,
  nameUr: null,
  descriptionEn: null,
  descriptionUr: null,
  basePricePaisa: price,
  imagePath: null,
  spiceLevel: null,
  isVegetarian: null,
  containsEn: null,
  containsUr: null,
  tags: [],
  aliases: [],
  prepMinutesEstimate: null,
  sortOrder: 0,
  ...extra,
});
const deal = (id: string, rateBps: number, w: { days?: string[]; from?: string | null; to?: string | null; active?: boolean; branchId?: string | null }) => ({
  id,
  branchId: w.branchId ?? null,
  nameEn: id,
  nameUr: null,
  rateBps,
  days: w.days ?? [],
  fromTime: w.from ?? null,
  toTime: w.to ?? null,
  active: w.active ?? true,
  sortOrder: 0,
});
const cat: Catalogue = {
  categories: [
    { id: 'shakes', branchId: null, nameEn: 'Shakes', nameUr: null, sortOrder: 1, schedule: null },
    { id: 'food', branchId: null, nameEn: 'Food', nameUr: null, sortOrder: 2, schedule: null },
  ],
  items: [item('mango', 'shakes', 52_000), item('oreo', 'shakes', 60_000), item('zinger', 'food', 89_000), item('meal', 'food', 139_000, { compareAtPaisa: 170_000 }), item('fries', 'food', 39_000)],
  variants: [],
  groups: [],
  options: [],
  itemGroups: [],
  overrides: [],
  stations: [{ id: 's1', isDefault: true, sortOrder: 1 }],
  routes: [],
  pairings: [
    { itemId: 'zinger', pairedItemId: 'fries', sortOrder: 0 },
    { itemId: 'zinger', pairedItemId: 'gone', sortOrder: 1 },
  ],
  deals: [deal('happy', 2000, { from: '15:00', to: '18:00' }), deal('late', 1500, { days: ['fri'], from: '23:00', to: '02:00' }), deal('off', 5000, { active: false }), deal('other-branch', 5000, { branchId: 'b2' })],
  dealTargets: [
    { dealId: 'happy', itemId: null, categoryId: 'shakes' },
    { dealId: 'late', itemId: 'zinger', categoryId: null },
    { dealId: 'off', itemId: 'fries', categoryId: null },
    { dealId: 'other-branch', itemId: 'fries', categoryId: null },
  ],
};
const menu = resolveSnapshot(cat, 'b1', 'Asia/Karachi');
const mango = menu.items.find((i) => i.id === 'mango')!;
const zinger = menu.items.find((i) => i.id === 'zinger')!;

describe('timed deals', () => {
  it('only active deals of this branch are published, with their hours', () => {
    expect(menu.deals?.map((d) => d.id)).toEqual(['happy', 'late']);
    expect(menu.tz).toBe('Asia/Karachi');
  });

  it('a window is half-open and in branch time', () => {
    expect(isDealOn({ days: [], from: '15:00', to: '18:00' }, at('2026-11-27T14:59'), 'Asia/Karachi')).toBe(false);
    expect(isDealOn({ days: [], from: '15:00', to: '18:00' }, at('2026-11-27T15:00'), 'Asia/Karachi')).toBe(true);
    expect(isDealOn({ days: [], from: '15:00', to: '18:00' }, at('2026-11-27T18:00'), 'Asia/Karachi')).toBe(false);
    expect(isDealOn({ days: ['sat'], from: null, to: null }, at('2026-11-28T09:00'), 'Asia/Karachi')).toBe(true);
    expect(isDealOn({ days: ['sat'], from: null, to: null }, at('2026-11-27T09:00'), 'Asia/Karachi')).toBe(false);
  });

  it('a window past midnight belongs to the day it started', () => {
    const late = { days: ['fri' as const], from: '23:00', to: '02:00' };
    expect(isDealOn(late, at('2026-11-27T23:30'), 'Asia/Karachi')).toBe(true); // Friday night
    expect(isDealOn(late, at('2026-11-28T01:30'), 'Asia/Karachi')).toBe(true); // still Friday's deal
    expect(isDealOn(late, at('2026-11-28T02:00'), 'Asia/Karachi')).toBe(false);
    expect(isDealOn(late, at('2026-11-28T23:30'), 'Asia/Karachi')).toBe(false); // Saturday night
  });

  it('prices a line with the deal only when given the moment', () => {
    const r = priceLine(menu, { itemId: 'mango', variantId: null, optionIds: [] }, at('2026-11-27T16:00'));
    expect(r.ok && r.line).toMatchObject({ unitPaisa: 41_600, listUnitPaisa: 52_000, deal: { id: 'happy' } });
    const plain = priceLine(menu, { itemId: 'mango', variantId: null, optionIds: [] });
    expect(plain.ok && plain.line).toMatchObject({ unitPaisa: 52_000, listUnitPaisa: null, deal: null });
    const after = priceLine(menu, { itemId: 'mango', variantId: null, optionIds: [] }, at('2026-11-27T19:00'));
    expect(after.ok && after.line.unitPaisa).toBe(52_000);
  });

  it('the best deal wins and cards show the struck-through price', () => {
    expect(dealFor(menu, zinger, at('2026-11-27T23:30'))?.id).toBe('late');
    expect(dealsOn(menu, at('2026-11-27T16:00')).map((d) => d.id)).toEqual(['happy']);
    expect(shownPrice(menu, mango, at('2026-11-27T16:00'))).toMatchObject({ paisa: 41_600, wasPaisa: 52_000 });
  });
});

describe('meal deals and pairings', () => {
  it('a meal deal shows its normal price and the saving', () => {
    const meal = menu.items.find((i) => i.id === 'meal')!;
    expect(shownPrice(menu, meal, at('2026-11-27T12:00'))).toMatchObject({ paisa: 139_000, wasPaisa: 170_000, deal: null });
    expect(shownPrice(menu, zinger, at('2026-11-27T12:00')).wasPaisa).toBeNull();
  });

  it('pairings keep only dishes that are on the menu', () => {
    expect(zinger.pairs).toEqual(['fries']);
  });
});

describe('stamp card phone numbers (D-59)', () => {
  it('every common spelling of a Pakistani mobile number is the same number', () => {
    for (const raw of ['03001234567', '0300-1234567', '0300 123 4567', '+92 300 1234567', '+923001234567', '00923001234567', '923001234567', '(0300) 1234567']) expect(mobileNumber(raw, 'PK')).toBe('+923001234567');
  });
  it('landlines, short numbers and letters are refused', () => {
    for (const raw of ['042-35761234', '0300123456', '030012345678', '0300-12a4567', '', '+44 7700 900123']) expect(mobileNumber(raw, 'PK')).toBeNull();
  });
  it('a card is ready at the number of stamps the rules ask for', () => {
    const rules = { stampsForReward: 8, minBillPaisa: 50_000, rewardPaisa: 30_000 };
    expect(cardOf({ name: 'Ayesha', phoneLast4: '4567', stamps: 7 }, rules)).toMatchObject({ ready: false, needed: 8 });
    expect(cardOf({ name: null, phoneLast4: '4567', stamps: 9 }, rules).ready).toBe(true);
  });
});

describe('JazzCash and Easypaisa signing (D-61)', () => {
  it('the JazzCash hash covers non-empty pp fields in name order, keyed and prefixed with the salt', async () => {
    const { createHmac } = await import('node:crypto');
    const { jazzcashHash } = await import('@/modules/payments/providers-pk');
    const f = { pp_TxnRefNo: 'T1', pp_Amount: '89000', pp_BankID: '', ppmpf_1: '', pp_MerchantID: 'MC1', pp_SecureHash: 'ignored' };
    const expected = createHmac('sha256', 's').update('s&89000&MC1&T1').digest('hex').toUpperCase();
    expect(jazzcashHash(f, 's')).toBe(expected);
  });
  it('the Easypaisa request hash is the sorted request, AES-encrypted with the hash key', async () => {
    const { createDecipheriv } = await import('node:crypto');
    const { easypaisaHash } = await import('@/modules/payments/providers-pk');
    const key = '0123456789abcdef';
    const h = easypaisaHash({ storeId: '1', amount: '890.0', orderRefNum: 'E1' }, key);
    const d = createDecipheriv('aes-128-ecb', Buffer.from(key), null);
    expect(Buffer.concat([d.update(Buffer.from(h, 'base64')), d.final()]).toString()).toBe('amount=890.0&orderRefNum=E1&storeId=1');
  });
});

describe('menu engineering (D-63)', () => {
  it('sorts dishes into stars, plowhorses, puzzles and dogs', async () => {
    const { classifyDishes } = await import('@/modules/analytics/engineering');
    const out = classifyDishes([
      { id: 'star', quantity: 100, revenuePaisa: 100 * 100_000, costPaisa: 30_000 }, // sells a lot, earns 700
      { id: 'plow', quantity: 100, revenuePaisa: 100 * 30_000, costPaisa: 20_000 }, // sells a lot, earns 100
      { id: 'puzzle', quantity: 10, revenuePaisa: 10 * 150_000, costPaisa: 40_000 }, // sells little, earns 1,100
      { id: 'dog', quantity: 10, revenuePaisa: 10 * 25_000, costPaisa: 20_000 }, // sells little, earns 50
      { id: 'unsold', quantity: 0, revenuePaisa: 0, costPaisa: null },
    ]);
    expect(Object.fromEntries(out.map((x) => [x.id, x.class]))).toEqual({ star: 'star', plow: 'plowhorse', puzzle: 'puzzle', dog: 'dog' });
    expect(out.find((x) => x.id === 'star')?.marginPaisa).toBe(70_000);
  });
  it('without recipes the price stands in for the margin', async () => {
    const { classifyDishes } = await import('@/modules/analytics/engineering');
    expect(classifyDishes([{ id: 'a', quantity: 5, revenuePaisa: 5000, costPaisa: null }])[0]).toMatchObject({ marginPaisa: 1000, costKnown: false });
  });
});
