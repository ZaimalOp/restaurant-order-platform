/**
 * The currencies a restaurant can sell in (D-89). Every amount is a whole number of the currency's smallest unit
 * (paisa, pence, cents, fils), 100 to one. Currencies with three decimals (OMR, KWD, BHD) or none (JPY) are not here
 * on purpose: every `…Paisa` column means hundredths. Safe in the browser.
 */
export const CURRENCY_CODES = ['PKR', 'GBP', 'EUR', 'USD', 'CAD', 'AUD', 'NZD', 'AED', 'QAR', 'SAR', 'MYR', 'SGD'] as const;
export type CurrencyCode = (typeof CURRENCY_CODES)[number];

export interface Currency {
  /** What a menu there prints before the amount. */
  symbol: string;
  /** The same where the country is not clear from the screen ("A$"): the founder console. */
  clear: string;
  /** `any`: decimals only when there are some (Rs 1,250). `always`: two decimals every time (£12.50). */
  decimals: 'any' | 'always';
  /**
   * One small note, in the smallest unit: Rs 100, £1, A$2, AED 5. Everything that was sized in rupees (alert levels,
   * suggested rewards, price steps, the starter menu) is sized in these, so it makes sense in every country.
   */
  step: number;
  /** Notes a guest pays with, for the cashier's quick buttons, in the smallest unit. */
  notes: readonly number[];
  /** For instructions to the AI, never shown on a screen. */
  name: string;
}

const whole = (...n: number[]) => n.map((x) => x * 100);

export const CURRENCIES: Record<CurrencyCode, Currency> = {
  PKR: { symbol: 'Rs', clear: 'Rs', decimals: 'any', step: 10_000, notes: whole(500, 1000, 5000), name: 'Pakistani rupees' },
  GBP: { symbol: '£', clear: '£', decimals: 'always', step: 100, notes: whole(5, 10, 20, 50), name: 'British pounds' },
  EUR: { symbol: '€', clear: '€', decimals: 'always', step: 100, notes: whole(5, 10, 20, 50), name: 'euros' },
  USD: { symbol: '$', clear: 'US$', decimals: 'always', step: 100, notes: whole(5, 10, 20, 50, 100), name: 'US dollars' },
  CAD: { symbol: '$', clear: 'C$', decimals: 'always', step: 200, notes: whole(5, 10, 20, 50, 100), name: 'Canadian dollars' },
  AUD: { symbol: '$', clear: 'A$', decimals: 'always', step: 200, notes: whole(5, 10, 20, 50, 100), name: 'Australian dollars' },
  NZD: { symbol: '$', clear: 'NZ$', decimals: 'always', step: 200, notes: whole(5, 10, 20, 50, 100), name: 'New Zealand dollars' },
  AED: { symbol: 'AED', clear: 'AED', decimals: 'any', step: 500, notes: whole(10, 20, 50, 100, 200), name: 'UAE dirhams' },
  QAR: { symbol: 'QAR', clear: 'QAR', decimals: 'any', step: 500, notes: whole(10, 50, 100, 200), name: 'Qatari riyals' },
  SAR: { symbol: 'SAR', clear: 'SAR', decimals: 'any', step: 500, notes: whole(10, 50, 100, 200), name: 'Saudi riyals' },
  MYR: { symbol: 'RM', clear: 'RM', decimals: 'always', step: 500, notes: whole(10, 20, 50, 100), name: 'Malaysian ringgit' },
  SGD: { symbol: '$', clear: 'S$', decimals: 'always', step: 200, notes: whole(5, 10, 50, 100), name: 'Singapore dollars' },
};

export const isCurrency = (v: unknown): v is CurrencyCode => typeof v === 'string' && (CURRENCY_CODES as readonly string[]).includes(v);

/** An amount chosen in rupees, at the same weight in another currency: Rs 500 is £5, A$10, AED 25. */
export function sizedFor(rupeePaisa: number, currency: CurrencyCode): number {
  if (currency === 'PKR') return rupeePaisa;
  const { step } = CURRENCIES[currency];
  const fine = step / 10;
  return Math.round((rupeePaisa * step) / CURRENCIES.PKR.step / fine) * fine;
}
