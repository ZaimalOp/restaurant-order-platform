/** Staff attendance and pay (D-77). Safe in the browser. */
export const PAY_WAYS = ['cash', 'bank', 'card', 'wallet', 'cheque'] as const;
export type SalaryPayWay = (typeof PAY_WAYS)[number];

/** A shift longer than this is almost certainly a forgotten clock-out; the screen flags it. */
export const LONG_SHIFT_MINUTES = 14 * 60;

/** "2026-11" → its first and last day. */
export function monthDays(month: string): { from: string; to: string } {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` };
}

/**
 * A month's salary for the days worked: the monthly amount divided by the working days in the month, times the
 * days worked, never more than the full amount. 26 working days is one day off a week.
 */
export function salaryForDays(monthlyPaisa: number, workingDays: number, daysWorked: number): number {
  if (workingDays <= 0) return 0;
  const days = Math.min(Math.max(daysWorked, 0), workingDays);
  return Math.round((monthlyPaisa * days) / workingDays);
}

/** What is handed over on payday: salary − deductions + bonus − advances already given. */
export function netPay(p: { salaryPaisa: number; deductionPaisa: number; bonusPaisa: number; advancesPaisa: number }) {
  return p.salaryPaisa - p.deductionPaisa + p.bonusPaisa - p.advancesPaisa;
}

/** Minutes between two instants, whole minutes. */
export const minutesBetween = (from: Date | string, to: Date | string): number =>
  Math.max(0, Math.round((new Date(to).getTime() - new Date(from).getTime()) / 60_000));

/** 545 → "9h 05m" style parts; the screen formats them. */
export const hoursAndMinutes = (minutes: number): { h: number; m: number } => ({
  h: Math.floor(minutes / 60),
  m: minutes % 60,
});
