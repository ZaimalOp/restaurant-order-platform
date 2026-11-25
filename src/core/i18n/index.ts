/** Locale helpers. Safe in the browser. */
export const LOCALES = ['en', 'ur'] as const;
export type Locale = (typeof LOCALES)[number];
export const LOCALE_COOKIE = 'ui_locale';

export const isLocale = (v: unknown): v is Locale => v === 'en' || v === 'ur';
export const dirOf = (l: string): 'ltr' | 'rtl' => (l === 'ur' ? 'rtl' : 'ltr');

/** Picks the Urdu text when asked for and present, otherwise English. */
export function pick(locale: string, en: string | null | undefined, ur: string | null | undefined): string {
  return (locale === 'ur' ? ur || en : en) ?? '';
}
