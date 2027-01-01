import { describe, expect, it } from 'vitest';

import { briefMoney, CURRENCIES, CURRENCY_CODES, currencyLabel, formatPaisa, moneyText, roundish, shortMoney, sizedFor } from '@/core/money';
import { COUNTRIES, COUNTRY_CODES, mobileNumber } from '@/core/region';
import { localParts } from '@/core/time';
import { whatsAppNumber } from '@/core/whatsapp';
import { budgetLimit } from '@/modules/ai/client';
import { pricesAreGrounded, priceText } from '@/modules/ai/domain/grounding';
import { coachDishes } from '@/modules/analytics/engineering';
import { DEFAULT_BRANCH_CONFIG, defaultBranchConfig, moveDefaults } from '@/modules/config/client';
import { branchConfigSchema } from '@/modules/config/domain/branchConfig';
import type { MenuSnapshot } from '@/modules/menu/client';
import { paymentProviders } from '@/modules/payments';
import { priceIn } from '@/modules/platform/client';
import en from '../../messages/en/staff.json';
import ur from '../../messages/ur/staff.json';

/** Non-breaking spaces keep "AED" and its number on one line; here they are only spaces. */
const plain = (s: string) => s.replace(/\u00a0/g, ' ');

/** A restaurant sells in its own country's money and keeps its own branch's time (D-89). */
describe('money in every currency (D-89)', () => {
  it('is written the way menus there print it', () => {
    expect(plain(formatPaisa(125_000, 'en', 'PKR'))).toBe('Rs 1,250');
    expect(plain(formatPaisa(125_000, 'ur', 'PKR'))).toBe('1,250 روپے');
    expect(formatPaisa(1250, 'en', 'GBP')).toBe('£12.50');
    expect(formatPaisa(1200, 'en', 'GBP')).toBe('£12.00');
    expect(formatPaisa(5, 'en', 'EUR')).toBe('€0.05');
    expect(formatPaisa(-500, 'en', 'USD')).toBe('−$5.00');
    expect(formatPaisa(123_456_789, 'en', 'USD')).toBe('$1,234,567.89');
    expect(plain(formatPaisa(4500, 'en', 'AED'))).toBe('AED 45');
    expect(plain(formatPaisa(4550, 'en', 'QAR'))).toBe('QAR 45.50');
    expect(plain(formatPaisa(4500, 'en', 'MYR'))).toBe('RM 45.00');
  });
  it('names the country of a dollar where several meet', () => {
    expect(['USD', 'CAD', 'AUD', 'NZD', 'SGD'].map((c) => formatPaisa(4900, 'en', c as 'USD', true))).toEqual(['US$49.00', 'C$49.00', 'A$49.00', 'NZ$49.00', 'S$49.00']);
  });
  it('fields, labels, round amounts and averages', () => {
    expect([moneyText(1250), moneyText(1200), moneyText(5)]).toEqual(['12.50', '12', '0.05']);
    expect([briefMoney(500, 'en', 'GBP'), briefMoney(550, 'en', 'GBP'), plain(briefMoney(100_000, 'en', 'PKR'))]).toEqual(['£5', '£5.50', 'Rs 1,000']);
    expect([currencyLabel('GBP', 'en'), currencyLabel('AUD', 'en', true), currencyLabel('PKR', 'ur')]).toEqual(['£', 'A$', 'روپے']);
    expect([roundish(123_456, 'PKR'), roundish(1234, 'GBP')]).toEqual([123_500, 1234]);
  });
  it('a chart’s scale is exact when amounts are small', () => {
    expect([0, 125, 1250, 2500, 85_000, 1_250_000, 340_000_000].map(shortMoney)).toEqual(['0', '1.25', '12.5', '25', '850', '12.5K', '3.4M']);
  });
  it('an amount chosen in rupees has the same weight abroad, and never changes in Pakistan', () => {
    expect([sizedFor(50_000, 'GBP'), sizedFor(50_000, 'AUD'), sizedFor(50_000, 'AED')]).toEqual([500, 1000, 2500]);
    for (const n of [1, 99, 12_345]) expect(sizedFor(n, 'PKR')).toBe(n);
    for (const c of CURRENCY_CODES) expect(Number.isInteger(sizedFor(12_345, c))).toBe(true);
  });
});

describe('countries (D-89)', () => {
  it.each(COUNTRY_CODES)('%s has a currency, real time zones, a phone example and its words in both languages', (code) => {
    const c = COUNTRIES[code];
    expect(CURRENCIES[c.currency]).toBeDefined();
    for (const z of c.timeZones) {
      expect(() => localParts(new Date(), z)).not.toThrow();
      const key = z.replaceAll('/', '_') as keyof typeof en.region.zone;
      expect(en.region.zone[key], z).toBeTruthy();
      expect(ur.region.zone[key], z).toBeTruthy();
    }
    expect(mobileNumber(c.example, code), c.example).toMatch(new RegExp(`^\\+${c.dial}\\d+$`));
    expect(en.region.country[code]).toBeTruthy();
    expect(ur.region.country[code]).toBeTruthy();
  });
  it('every spelling of a mobile number is the same number, and other countries’ numbers are refused', () => {
    for (const raw of ['07700 900123', '7700900123', '+44 7700 900123', '+44 (0)7700 900123', '00447700900123', '447700900123']) expect(mobileNumber(raw, 'GB'), raw).toBe('+447700900123');
    for (const raw of ['0491 570 156', '+61 491 570 156', '61491570156']) expect(mobileNumber(raw, 'AU'), raw).toBe('+61491570156');
    for (const raw of ['(416) 555-0123', '1-416-555-0123', '+1 416 555 0123']) expect(mobileNumber(raw, 'CA'), raw).toBe('+14165550123');
    for (const raw of ['020 7946 0000', '0300 1234567', '+92 300 1234567', '12345', 'hello', '', null]) expect(mobileNumber(raw, 'GB'), String(raw)).toBeNull();
    expect(whatsAppNumber('07700 900123', 'GB')).toBe('447700900123');
  });
  it('JazzCash and Easypaisa are offered only in Pakistan', () => {
    const keys = (c: 'PK' | 'GB' | 'AE') => paymentProviders(c).map((p) => p.key);
    expect(keys('PK')).toEqual(expect.arrayContaining(['jazzcash', 'easypaisa']));
    for (const c of ['GB', 'AE'] as const) for (const k of ['jazzcash', 'easypaisa']) expect(keys(c)).not.toContain(k);
  });
});

describe('a new restaurant starts with settings for its country (D-89)', () => {
  it('Pakistan keeps exactly the defaults it always had', () => {
    expect(defaultBranchConfig({ currency: 'PKR', timeZone: 'Asia/Karachi' })).toEqual(DEFAULT_BRANCH_CONFIG);
  });
  it('abroad: its clock, no rounding, rewards in its own money, and every default is valid', () => {
    const uk = defaultBranchConfig({ currency: 'GBP', timeZone: 'Europe/London' });
    expect(uk.businessDay.timezone).toBe('Europe/London');
    expect(uk.billing.rounding).toBe('none');
    expect(uk.loyalty).toMatchObject({ rupeesPerPoint: 1, minBillPaisa: 500 });
    for (const c of CURRENCY_CODES) expect(branchConfigSchema.safeParse(defaultBranchConfig({ currency: c, timeZone: 'Europe/London' })).success, c).toBe(true);
  });
  it('moving country takes the new defaults and keeps what somebody chose', () => {
    const pk = defaultBranchConfig({ currency: 'PKR', timeZone: 'Asia/Karachi' });
    const uk = defaultBranchConfig({ currency: 'GBP', timeZone: 'Europe/London' });
    const chosen = { ...pk, kitchen: { ...pk.kitchen, overdueAfterMinutes: 33 }, loyalty: { ...pk.loyalty, rewardPaisa: 77 } };
    const moved = moveDefaults(chosen, pk, uk);
    expect(moved.kitchen.overdueAfterMinutes).toBe(33);
    expect(moved.loyalty).toMatchObject({ rewardPaisa: 77, minBillPaisa: 500, rupeesPerPoint: 1 });
    expect(moved.billing.rounding).toBe('none');
  });
});

describe('plan prices abroad (D-89)', () => {
  const plan = { monthlyFeePaisa: 999_900, setupFeePaisa: 0, branchFeePaisa: 399_900, includedBranches: 1, setupPerBranch: false, prices: { GBP: { monthlyFeePaisa: 3900, setupFeePaisa: 9900, branchFeePaisa: 2500 } } };
  it('is the price set for that currency, or none at all: rupees are never shown as pounds', () => {
    expect(priceIn(plan, 'PKR')).toMatchObject({ monthlyFeePaisa: 999_900 });
    expect(priceIn(plan, 'GBP')).toMatchObject({ monthlyFeePaisa: 3900, setupFeePaisa: 9900, includedBranches: 1 });
    expect(priceIn(plan, 'AUD')).toBeNull();
  });
});

describe('the assistant and the menu coach abroad (D-89)', () => {
  const item = (pricePaisa: number) => ({ id: 'x', nameEn: 'Burger', nameUr: null, pricePaisa, variants: [], groups: [] });
  const menu = { v: 1, categories: [], items: [item(890), item(1200)] } as unknown as MenuSnapshot;
  it('may only say prices that are on the menu, in any way of writing them', () => {
    for (const ok of ['The burger is £8.90.', 'It costs £12', 'That one is £12.00.']) expect(pricesAreGrounded(ok, menu, 'GBP'), ok).toBe(true);
    for (const bad of ['The burger is £7.90.', 'Only £9!', 'About Rs 890', '$8.90 each']) expect(pricesAreGrounded(bad, menu, 'GBP'), bad).toBe(false);
  });
  it('writes prices and the budget button in the restaurant’s money', () => {
    expect(priceText(890, 'GBP')).toBe('£8.90');
    expect([budgetLimit('PKR'), budgetLimit('GBP'), budgetLimit('AUD'), budgetLimit('AED')]).toEqual([100_000, 1000, 2000, 5000]);
  });
  it('suggests prices people would print: whole 10 rupees in Pakistan, 10 pence in London', () => {
    const dish = { id: 'karahi', quantity: 60, revenuePaisa: 60 * 1000, costPaisa: 450, pricePaisa: 1000, hasSizes: false };
    const other = { id: 'chai', quantity: 60, revenuePaisa: 60 * 300, costPaisa: 60, pricePaisa: 300, hasSizes: false };
    const [a] = coachDishes([dish, other], 30, 'GBP').filter((x) => x.id === 'karahi');
    expect(a).toMatchObject({ kind: 'raise_price', suggestedPaisa: 1150 });
  });
});
