import { assertPaisa, bps, divRound } from '@/core/money';

/** Bill calculation (§14.1). Pure, integer paisa, one fixed order of operations. */
export type Rounding = 'none' | 'nearest_1' | 'nearest_5' | 'nearest_10';

export interface CalcLine {
  id: string;
  unitPaisa: number;
  quantity: number;
}
export interface CalcAdjustment {
  type: 'discount_percent' | 'discount_amount' | 'comp';
  /** Basis points for a percentage, paisa otherwise. */
  value: number;
}
export interface CalcTax {
  rateBps: number;
  /** Prices already include tax: extract it. Otherwise add it on top. */
  inclusive: boolean;
  baseIncludesServiceCharge: boolean;
}
export interface CalcInput {
  lines: CalcLine[];
  adjustments: CalcAdjustment[];
  serviceChargeBps: number;
  tax: CalcTax | null;
  rounding: Rounding;
}
export interface CalcResult {
  lineTotals: Record<string, number>;
  subtotalPaisa: number;
  adjustmentAmounts: number[];
  discountPaisa: number;
  discountedPaisa: number;
  serviceChargePaisa: number;
  taxPaisa: number;
  /** For inclusive tax: how much of the price is tax (already inside the total). */
  taxIsIncluded: boolean;
  roundingPaisa: number;
  totalPaisa: number;
}

const STEP: Record<Rounding, number> = { none: 1, nearest_1: 100, nearest_5: 500, nearest_10: 1000 };

export function roundTo(amount: number, rounding: Rounding): number {
  const step = STEP[rounding];
  return divRound(amount, step) * step;
}

/** Tax already inside a price: amount × rate / (1 + rate). */
export function extractTax(inclusiveAmount: number, rateBps: number): number {
  return divRound(assertPaisa(inclusiveAmount * rateBps, 'tax product'), 10_000 + rateBps);
}

export function calculateBill(input: CalcInput): CalcResult {
  // 1. Line totals
  const lineTotals: Record<string, number> = {};
  let subtotal = 0;
  for (const l of input.lines) {
    if (!Number.isInteger(l.quantity) || l.quantity <= 0) throw new RangeError('quantity must be a positive whole number');
    if (l.unitPaisa < 0) throw new RangeError('unit price cannot be negative');
    const total = assertPaisa(assertPaisa(l.unitPaisa, 'unit price') * l.quantity, 'line total');
    lineTotals[l.id] = total;
    subtotal += total; // 2. Subtotal
  }
  assertPaisa(subtotal, 'subtotal');

  // 3. Discounts: percentages first, then fixed amounts; never below zero.
  const amounts: number[] = new Array(input.adjustments.length).fill(0);
  let left = subtotal;
  const take = (i: number, wanted: number) => {
    const amount = Math.min(left, Math.max(0, wanted));
    amounts[i] = amount;
    left -= amount;
  };
  input.adjustments.forEach((a, i) => {
    if (a.type === 'discount_percent') take(i, bps(subtotal, Math.min(10_000, Math.max(0, a.value))));
  });
  input.adjustments.forEach((a, i) => {
    if (a.type !== 'discount_percent') take(i, assertPaisa(a.value, 'discount'));
  });
  const discount = subtotal - left;

  // 4. Service charge on the discounted subtotal
  const serviceCharge = bps(left, Math.max(0, input.serviceChargeBps));

  // 5. Tax
  let tax = 0;
  const inclusive = Boolean(input.tax?.inclusive);
  if (input.tax && input.tax.rateBps > 0) {
    const base = left + (input.tax.baseIncludesServiceCharge ? serviceCharge : 0);
    tax = inclusive ? extractTax(base, input.tax.rateBps) : bps(base, input.tax.rateBps);
  }

  // 6. Rounding, 7. Total
  const before = left + serviceCharge + (inclusive ? 0 : tax);
  const total = roundTo(before, input.rounding);
  return {
    lineTotals,
    subtotalPaisa: subtotal,
    adjustmentAmounts: amounts,
    discountPaisa: discount,
    discountedPaisa: left,
    serviceChargePaisa: serviceCharge,
    taxPaisa: tax,
    taxIsIncluded: inclusive,
    roundingPaisa: total - before,
    totalPaisa: total,
  };
}
