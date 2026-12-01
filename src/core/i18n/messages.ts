import type { Locale } from './index';

export type Messages = Record<string, Record<string, unknown>>;

/** One file per namespace per language under messages/. A unit test keeps both languages in step. */
export const NAMESPACES = [
  'common',
  'errors',
  'guest',
  'staff',
  'kitchen',
  'waiter',
  'cashier',
  'floor',
  'admin',
  'platform',
  'demo',
  'marketing',
  'analytics',
  'office',
] as const;
export type Namespace = (typeof NAMESPACES)[number];

async function load(locale: Locale, ns: Namespace): Promise<Record<string, unknown>> {
  return (await import(`../../../messages/${locale}/${ns}.json`)).default as Record<string, unknown>;
}

export async function loadMessages(locale: Locale): Promise<Messages> {
  return pickMessages(locale, NAMESPACES);
}

/** Sends a page only the namespaces it uses, so the guest bundle never carries admin text. */
export async function pickMessages(locale: Locale, namespaces: readonly Namespace[]): Promise<Messages> {
  const entries = await Promise.all(namespaces.map(async (n) => [n, await load(locale, n)] as const));
  return Object.fromEntries(entries);
}
