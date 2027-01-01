import type { CurrencyCode } from '../money/currencies';

/**
 * Where a restaurant is (D-89): its country decides the currency, which time zones its branches may be in and how a
 * mobile number looks there. Adding a country is one line here, its name and cities in `staff.region` and nothing else.
 * Safe in the browser.
 */
interface Country {
  currency: CurrencyCode;
  timeZones: readonly [string, ...string[]];
  /** Calling code, without the plus. */
  dial: string;
  /** The digit dialled first inside the country and dropped abroad; empty where there is none. */
  trunk: string;
  /** A mobile number without calling code or trunk digit. */
  mobile: RegExp;
  /** Shown as an example in phone fields; a number nobody has, where the country reserves such numbers. */
  example: string;
  /** For instructions to the AI, never shown on a screen. */
  name: string;
}

export const COUNTRY_CODES = ['PK', 'AE', 'AU', 'CA', 'GB', 'IE', 'MY', 'NZ', 'QA', 'SA', 'SG', 'US'] as const;
export type CountryCode = (typeof COUNTRY_CODES)[number];

export const COUNTRIES: Record<CountryCode, Country> = {
  PK: { currency: 'PKR', timeZones: ['Asia/Karachi'], dial: '92', trunk: '0', mobile: /^3\d{9}$/, example: '0300 1234567', name: 'Pakistan' },
  AE: { currency: 'AED', timeZones: ['Asia/Dubai'], dial: '971', trunk: '0', mobile: /^5\d{8}$/, example: '050 123 4567', name: 'the United Arab Emirates' },
  AU: {
    currency: 'AUD',
    timeZones: ['Australia/Sydney', 'Australia/Melbourne', 'Australia/Brisbane', 'Australia/Perth', 'Australia/Adelaide', 'Australia/Hobart', 'Australia/Darwin'],
    dial: '61',
    trunk: '0',
    mobile: /^4\d{8}$/,
    example: '0491 570 156',
    name: 'Australia',
  },
  CA: {
    currency: 'CAD',
    timeZones: ['America/Toronto', 'America/Vancouver', 'America/Edmonton', 'America/Winnipeg', 'America/Regina', 'America/Halifax', 'America/St_Johns'],
    dial: '1',
    trunk: '1',
    mobile: /^[2-9]\d{9}$/,
    example: '(416) 555-0123',
    name: 'Canada',
  },
  GB: { currency: 'GBP', timeZones: ['Europe/London'], dial: '44', trunk: '0', mobile: /^7\d{9}$/, example: '07700 900123', name: 'the United Kingdom' },
  IE: { currency: 'EUR', timeZones: ['Europe/Dublin'], dial: '353', trunk: '0', mobile: /^8\d{8}$/, example: '085 012 3456', name: 'Ireland' },
  MY: { currency: 'MYR', timeZones: ['Asia/Kuala_Lumpur'], dial: '60', trunk: '0', mobile: /^1\d{8,9}$/, example: '012 345 6789', name: 'Malaysia' },
  NZ: { currency: 'NZD', timeZones: ['Pacific/Auckland'], dial: '64', trunk: '0', mobile: /^2\d{7,9}$/, example: '021 123 4567', name: 'New Zealand' },
  QA: { currency: 'QAR', timeZones: ['Asia/Qatar'], dial: '974', trunk: '', mobile: /^[3567]\d{7}$/, example: '3312 3456', name: 'Qatar' },
  SA: { currency: 'SAR', timeZones: ['Asia/Riyadh'], dial: '966', trunk: '0', mobile: /^5\d{8}$/, example: '051 234 5678', name: 'Saudi Arabia' },
  SG: { currency: 'SGD', timeZones: ['Asia/Singapore'], dial: '65', trunk: '', mobile: /^[89]\d{7}$/, example: '8123 4567', name: 'Singapore' },
  US: {
    currency: 'USD',
    timeZones: ['America/New_York', 'America/Chicago', 'America/Denver', 'America/Phoenix', 'America/Los_Angeles', 'America/Anchorage', 'Pacific/Honolulu'],
    dial: '1',
    trunk: '1',
    mobile: /^[2-9]\d{9}$/,
    example: '(201) 555-0123',
    name: 'the United States',
  },
};

export const isCountry = (v: unknown): v is CountryCode => typeof v === 'string' && (COUNTRY_CODES as readonly string[]).includes(v);

/** What a screen, a receipt or a message needs to know to write money, dates and phone numbers. */
export interface Region {
  country: CountryCode;
  currency: CurrencyCode;
  timeZone: string;
}

/** Where the platform itself runs: the founder console's clock and the prices on the website. */
export const HOME: Region = { country: 'PK', currency: 'PKR', timeZone: 'Asia/Karachi' };

/** The time zone a country starts with; the first branch of a large country usually needs another from its list. */
export const mainTimeZone = (country: CountryCode): string => COUNTRIES[country].timeZones[0];

/** "Australia/Sydney" as people say it: Sydney. */
export const zoneCity = (timeZone: string): string => (timeZone.split('/').pop() ?? timeZone).replaceAll('_', ' ');

/**
 * A mobile number in any common spelling (0300-1234567, +92 300 1234567, 0092…, 92300…) as +923001234567; null when it
 * is not a mobile number of that country. Loyalty cards are keyed on it, so two spellings must come out the same.
 */
export function mobileNumber(raw: string | null | undefined, country: CountryCode): string | null {
  const c = COUNTRIES[country];
  const typed = (raw ?? '').replace(/[\s\-().]/g, '');
  if (!/^\+?\d+$/.test(typed)) return null;
  const abroad = /^(\+|00)/.test(typed);
  const n = typed.replace(/^(\+|00)/, '');
  const drop = (s: string, prefix: string) => (prefix && s.startsWith(prefix) ? s.slice(prefix.length) : null);
  // "+44 (0)7700 …" keeps the trunk digit by mistake; "447700 …" lacks the plus.
  const withDial = drop(n, c.dial);
  const tries = abroad ? [withDial, withDial && drop(withDial, c.trunk)] : [drop(n, c.trunk), n, withDial, withDial && drop(withDial, c.trunk)];
  const found = tries.find((x): x is string => Boolean(x) && c.mobile.test(x as string));
  return found ? `+${c.dial}${found}` : null;
}
