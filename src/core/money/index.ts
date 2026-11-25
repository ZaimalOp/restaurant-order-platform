/** Money is integer paisa. Percentages are basis points (1600 = 16.00%). Safe in the browser. */
export type Paisa = number;

export function assertPaisa(n: number, what = 'amount'): number {
  if (!Number.isSafeInteger(n)) throw new RangeError(`${what} must be a whole number of paisa, got ${n}`);
  return n;
}

/** Half-up division, symmetric around zero. */
export function divRound(numerator: number, denominator: number): number {
  const sign = numerator < 0 ? -1 : 1;
  const abs = Math.abs(numerator);
  const r = sign * Math.floor((abs * 2 + denominator) / (denominator * 2));
  return r === 0 ? 0 : r;
}

export function bps(amount: Paisa, rateBps: number): Paisa {
  return divRound(assertPaisa(amount * rateBps, 'bps product'), 10_000);
}

export function rupeesToPaisa(rupees: number): Paisa {
  return Math.round(rupees * 100);
}

/** "Rs 1,250" — decimals only when there are any. Latin digits in both languages, as on local menus and tills. */
export function formatPaisa(paisa: Paisa, locale: string = 'en'): string {
  const abs = Math.abs(paisa);
  const rupees = Math.floor(abs / 100);
  const rest = abs % 100;
  const grouped = rupees.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const body = rest ? `${grouped}.${rest.toString().padStart(2, '0')}` : grouped;
  const sign = paisa < 0 ? '−' : '';
  return locale === 'ur' ? `${sign}${body} روپے` : `${sign}Rs ${body}`;
}
