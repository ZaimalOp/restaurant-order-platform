import { createHmac } from 'node:crypto';

import { expect, type Browser, type BrowserContext, type Page } from '@playwright/test';

const SECRET = process.env.GUEST_COOKIE_SECRET ?? 'e2e-cookie-secret-not-for-production';
const hmac = (v: string) => createHmac('sha256', SECRET).update(v).digest('base64url');

/** The same derivations the demo seed uses, so tests need no shared state. */
export const demoPassword = `demo-${hmac('demo-password').replace(/[^a-z0-9]/gi, '').slice(0, 8).toLowerCase()}`;
export const qrToken = (branch: string, label: string): string => `demo${hmac(`demo-qr:${branch}:${label}`).slice(0, 24)}`;
export const DEMO_CODE = process.env.DEMO_ACCESS_CODE ?? 'e2e-demo';

export const SIZES = { phone: { width: 390, height: 844 }, tablet: { width: 1024, height: 768 }, desktop: { width: 1440, height: 900 } } as const;
export type Size = keyof typeof SIZES;
export type Lang = 'en' | 'ur';

export async function setLang(ctx: BrowserContext, base: string, lang: Lang): Promise<void> {
  await ctx.addCookies([{ name: 'ui_locale', value: lang, url: base }]);
}

/** A page that fails the test on any uncaught browser error. */
function strict(page: Page, errors: string[]): void {
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && /Content Security Policy|Hydration|hydrat/i.test(m.text())) errors.push(m.text());
  });
}

export interface Seat {
  page: Page;
  ctx: BrowserContext;
  errors: string[];
}

export async function staff(browser: Browser, base: string, username: string, size: Size = 'desktop', lang: Lang = 'en'): Promise<Seat> {
  const ctx = await browser.newContext({ baseURL: base, viewport: SIZES[size] });
  await setLang(ctx, base, lang);
  const res = await ctx.request.post('/api/auth/login', { data: { org: 'demo-cafe', username, password: demoPassword }, headers: { origin: base } });
  expect(res.ok(), `login ${username}`).toBeTruthy();
  const page = await ctx.newPage();
  const errors: string[] = [];
  strict(page, errors);
  return { page, ctx, errors };
}

export async function guest(browser: Browser, base: string, branch: string, label: string, lang: Lang = 'en', size: Size = 'phone'): Promise<Seat> {
  const ctx = await browser.newContext({ baseURL: base, viewport: SIZES[size], hasTouch: true, isMobile: size === 'phone', deviceScaleFactor: size === 'phone' ? 2 : 1 });
  await setLang(ctx, base, lang);
  const page = await ctx.newPage();
  const errors: string[] = [];
  strict(page, errors);
  await page.goto(`/t/${qrToken(branch, label)}`);
  return { page, ctx, errors };
}

/** A waiter says yes to one phone's order: everything a table shows needs that, or the table code (D-90). */
export async function approve(browser: Browser, base: string, label: string, item: string): Promise<void> {
  const w = await staff(browser, base, 'gulberg.waiter2', 'phone');
  await w.page.goto('/app/demo-cafe/gulberg/waiter');
  await w.page.getByRole('tab', { name: /Approve/ }).click();
  await w.page.locator('[data-flip]').filter({ hasText: `Table ${label}` }).filter({ hasText: item }).last().getByRole('button', { name: 'Approve' }).click();
  await expect(w.page.getByText(new RegExp(`Table ${label} approved|Order added to table ${label}`))).toBeVisible();
  await w.ctx.close();
}

/** Adds one item from the menu with its default choices. */
export async function addItem(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name: new RegExp(`^${name}`) }).first().click();
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('button', { name: /^Add/ }).click();
  await expect(sheet).toBeHidden();
}

export const noErrors = (...seats: Seat[]): void => {
  for (const s of seats) expect(s.errors, s.page.url()).toEqual([]);
};
