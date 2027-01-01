import { CURRENCIES, type CurrencyCode } from './currencies';

export * from './currencies';

/**
 * Money is a whole number of the currency's smallest unit, called paisa throughout (pence, cents or fils abroad, D-89).
 * Percentages are basis points (1600 = 16.00%). Safe in the browser.
 */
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

/** Keeps the currency and its number on one line. */
const NBSP = '\u00a0';

/**
 * "Rs 1,250", "£12.50", "AED 45": the restaurant's own currency as its menus print it. Latin digits in both languages,
 * as on local menus and tills. `clear` names the country's dollar ("A$12.50") where several currencies meet.
 */
export function formatPaisa(paisa: Paisa, locale: string, currency: CurrencyCode, clear = false): string {
  const c = CURRENCIES[currency];
  const abs = Math.abs(paisa);
  const rest = abs % 100;
  const grouped = groupDigits(Math.floor(abs / 100));
  const body = rest || c.decimals === 'always' ? `${grouped}.${rest.toString().padStart(2, '0')}` : grouped;
  const sign = paisa < 0 ? '−' : '';
  if (currency === 'PKR' && locale === 'ur') return `${sign}${body}${NBSP}روپے`;
  const symbol = clear ? c.clear : c.symbol;
  return `${sign}${symbol}${/[a-z]$/i.test(symbol) ? NBSP : ''}${body}`;
}

/** A round amount in a sentence: "£5", "Rs 1,000"; pence are written only when there are some. */
export const briefMoney = (paisa: Paisa, locale: string, currency: CurrencyCode): string => formatPaisa(paisa, locale, currency).replace(/\.00(?=$|\D)/, '');

/** The currency beside a field where money is typed: "Rs", "£", "AED". */
export const currencyLabel = (currency: CurrencyCode, locale: string, clear = false): string =>
  currency === 'PKR' && locale === 'ur' ? 'روپے' : clear ? CURRENCIES[currency].clear : CURRENCIES[currency].symbol;

/** What goes into a field where money is typed: "1250", "12.50". */
export const moneyText = (paisa: Paisa): string => (paisa % 100 ? (paisa / 100).toFixed(2) : String(paisa / 100));

const groupDigits = (n: number): string => n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');

/** A chart's axis: "850", "12.5", "12.5K", "3.4M". A quiet day in pounds has steps smaller than one. */
export function shortMoney(paisa: Paisa): string {
  const n = paisa / 100;
  return n >= 1_000_000 ? `${+(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${+(n / 1000).toFixed(1)}K` : String(+n.toFixed(n < 10 ? 2 : 1));
}

/** An average or estimate without the small change: whole rupees and dirhams, but pounds and dollars keep their pence. */
export const roundish = (paisa: number, currency: CurrencyCode): Paisa => (CURRENCIES[currency].decimals === 'always' ? Math.round(paisa) : Math.round(paisa / 100) * 100);
