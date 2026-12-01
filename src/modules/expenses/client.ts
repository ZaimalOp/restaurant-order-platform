/** Expenses (D-68). Safe in the browser. */
export const PAY_WAY_KEYS = ['cash', 'bank', 'card', 'wallet', 'cheque'] as const;
export type PayWay = (typeof PAY_WAY_KEYS)[number];

export const PRESET_CATEGORY_KEYS = [
  'rent',
  'salaries',
  'electricity',
  'gas',
  'water',
  'internet',
  'fuel',
  'repairs',
  'cleaning',
  'marketing',
  'delivery',
  'fees',
  'licences',
  'other',
] as const;
export type PresetCategory = (typeof PRESET_CATEGORY_KEYS)[number];

/** English and Urdu names for the starting categories. The owner can rename them. */
export const PRESET_NAMES: Record<PresetCategory, [string, string]> = {
  rent: ['Rent', 'کرایہ'],
  salaries: ['Salaries and wages', 'تنخواہیں'],
  electricity: ['Electricity', 'بجلی'],
  gas: ['Gas', 'گیس'],
  water: ['Water', 'پانی'],
  internet: ['Internet and phone', 'انٹرنیٹ اور فون'],
  fuel: ['Generator fuel', 'جنریٹر کا ایندھن'],
  repairs: ['Repairs and maintenance', 'مرمت'],
  cleaning: ['Cleaning supplies', 'صفائی کا سامان'],
  marketing: ['Marketing', 'تشہیر'],
  delivery: ['Transport and delivery', 'ٹرانسپورٹ'],
  fees: ['Bank and card fees', 'بینک اور کارڈ فیس'],
  licences: ['Taxes and licences', 'ٹیکس اور لائسنس'],
  other: ['Other', 'دیگر'],
};

/** "2026-11" → the first and last day of that month. */
export function monthRange(month: string): { from: string; to: string } {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` };
}

/** The day a monthly bill falls on in a given month ("2026-11", 5 → "2026-11-05"). */
export const dueDay = (month: string, day: number): string => `${month}-${String(day).padStart(2, '0')}`;

/** The month before ("2026-01" → "2025-12"). */
export function prevMonth(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

/**
 * Days on which a monthly bill is owed and not posted yet, up to today: this month's and last month's,
 * never before it starts. The sweeper posts each one once (a unique key makes a second post a no-op).
 */
export function dueDates(r: { dayOfMonth: number; startsOn: string }, today: string): string[] {
  const month = today.slice(0, 7);
  return [dueDay(prevMonth(month), r.dayOfMonth), dueDay(month, r.dayOfMonth)].filter(
    (d) => d >= r.startsOn && d <= today,
  );
}

/** How much of a monthly budget is used, in basis points; null when there is no budget. */
export const budgetUsedBps = (spentPaisa: number, budgetPaisa: number): number | null =>
  budgetPaisa > 0 ? Math.round((spentPaisa * 10_000) / budgetPaisa) : null;
