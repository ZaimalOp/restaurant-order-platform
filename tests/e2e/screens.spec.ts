import { mkdirSync } from 'node:fs';

import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type Page } from '@playwright/test';
import sharp from 'sharp';

import { DEMO_CODE, guest, setLang, SIZES, staff, type Lang, type Size } from './helpers';

/**
 * Screens in both languages and the sizes they are used at (§19.6), plus an accessibility scan of each.
 * Pictures go to docs/screenshots/<folder>; set SHOTS=1 to refresh the pictures on the marketing page too.
 */
const DIR = `docs/screenshots/${process.env.SCREENS_DIR ?? 'm10'}`;
mkdirSync(DIR, { recursive: true });

async function capture(page: Page, name: string, lang: Lang, size: Size, opts: { full?: boolean; axe?: boolean } = {}): Promise<void> {
  await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {});
  await page.waitForTimeout(350);
  if (opts.full) {
    // Pictures further down load when they come near.
    for (let y = 0; y < (await page.evaluate(() => document.body.scrollHeight)); y += 600) {
      await page.evaluate((to) => window.scrollTo(0, to), y);
      await page.waitForTimeout(120);
    }
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(200);
  }
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect.soft(wide, `${name} ${lang} ${size}: sideways scroll`).toBeLessThanOrEqual(1);
  await page.screenshot({ path: `${DIR}/${name}-${lang}-${size}.jpg`, type: 'jpeg', quality: 72, fullPage: opts.full, scale: 'css' });
  if (opts.axe !== false && lang === 'en') {
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    const bad = r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`);
    expect.soft(bad, `${name} ${size}: accessibility`).toEqual([]);
  }
}

async function shot(page: Page, name: string, lang: Lang): Promise<void> {
  if (!process.env.SHOTS) return;
  mkdirSync('public/images/shots', { recursive: true });
  await page.waitForTimeout(400);
  const png = await page.screenshot({ type: 'png' });
  await sharp(png).resize({ width: name === 'guest' || name === 'waiter' ? 780 : 1600, withoutEnlargement: true }).webp({ quality: 82 }).toFile(`public/images/shots/${name}-${lang}.webp`);
}


/** Moves the café on, so a picture shows tickets in every column. */
async function tick(browser: Browser, base: string, times: number, gapMs: number): Promise<void> {
  const ctx = await browser.newContext({ baseURL: base });
  await ctx.request.post('/api/demo/unlock', { data: { code: DEMO_CODE }, headers: { origin: base } });
  for (let i = 0; i < times; i++) {
    await ctx.request.post('/api/demo/simulate', { headers: { origin: base } });
    await new Promise((r) => setTimeout(r, gapMs));
  }
  await ctx.close();
}

test.afterEach(async ({ browser }) => {
  for (const c of browser.contexts()) await c.close();
});

test('a busy café to photograph', async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ baseURL });
  const unlock = await ctx.request.post('/api/demo/unlock', { data: { code: DEMO_CODE }, headers: { origin: baseURL! } });
  expect(unlock.ok()).toBeTruthy();
  await ctx.request.post('/api/demo/reset', { headers: { origin: baseURL! }, timeout: 60_000 });
  await tick(browser, baseURL!, 22, 1500);
});

for (const lang of ['en', 'ur'] as const) {
  test(`guest phone (${lang})`, async ({ browser, baseURL }) => {
    const label = lang === 'en' ? '2' : '1';
    const g = await guest(browser, baseURL!, 'gulberg', label, lang);
    await capture(g.page, 'guest-menu', lang, 'phone');
    await shot(g.page, 'guest', lang);
    const first = lang === 'en' ? 'Karak Chai' : 'کڑک چائے';
    const second = lang === 'en' ? 'Zinger Burger' : 'زنگر برگر';
    await g.page.getByRole('button', { name: new RegExp(`^${second}`) }).first().click();
    await g.page.waitForTimeout(400);
    await capture(g.page, 'guest-item', lang, 'phone');
    await g.page.keyboard.press('Escape');
    for (const n of [first, second]) {
      await g.page.getByRole('button', { name: new RegExp(`^${n}`) }).first().click();
      await g.page.getByRole('dialog').getByRole('button', { name: lang === 'en' ? /^Add/ : /^ڈالیں/ }).click();
      await expect(g.page.getByRole('dialog')).toBeHidden();
    }
    await g.page.getByRole('button', { name: lang === 'en' ? /View cart/ : /ٹوکری دیکھیں/ }).click();
    await g.page.waitForTimeout(400);
    await capture(g.page, 'guest-cart', lang, 'phone');
    await g.page.getByRole('dialog').getByRole('button', { name: lang === 'en' ? 'Place order' : 'آرڈر کریں' }).click();
    await g.page.waitForTimeout(1500);
    await capture(g.page, 'guest-orders', lang, 'phone');
    await g.page.getByRole('button', { name: lang === 'en' ? 'Call waiter' : /ویٹر/ }).first().click();
    await g.page.waitForTimeout(400);
    await capture(g.page, 'guest-assist', lang, 'phone');
    await g.page.keyboard.press('Escape');
    await g.page.getByRole('button', { name: lang === 'en' ? 'Menu' : 'مینو', exact: true }).click();
    await g.page.getByRole('button', { name: lang === 'en' ? 'Ask about the menu' : /پوچھیں/ }).first().click();
    const chat = g.page.getByRole('dialog');
    await chat.getByRole('textbox').fill(lang === 'en' ? 'kuch spicy dikhao 900 tak, chicken' : 'کچھ مرچ والا دکھائیں 900 تک');
    await chat.getByRole('button').last().click();
    await g.page.waitForTimeout(1500);
    await capture(g.page, 'guest-chat', lang, 'phone');
    for (const size of ['tablet', 'desktop'] as const) {
      const big = await guest(browser, baseURL!, 'gulberg', label, lang, size);
      await capture(big.page, 'guest-menu', lang, size, { axe: false });
      await big.ctx.close();
    }
    await g.ctx.close();
  });

  test(`staff screens (${lang})`, async ({ browser, baseURL }) => {
    await tick(browser, baseURL!, 14, 1500);
    for (const size of ['tablet', 'desktop', 'phone'] as const) {
      const k = await staff(browser, baseURL!, 'gulberg.kitchen', size, lang);
      await k.page.goto('/app/demo-cafe/gulberg/kitchen');
      await capture(k.page, 'kitchen', lang, size);
      if (size === 'desktop') {
        await k.page.setViewportSize({ width: 1280, height: 860 });
        await shot(k.page, 'kitchen', lang);
      }
      await k.ctx.close();
    }
    const w = await staff(browser, baseURL!, 'gulberg.waiter1', 'phone', lang);
    await w.page.goto('/app/demo-cafe/gulberg/waiter');
    await capture(w.page, 'waiter-tasks', lang, 'phone');
    await shot(w.page, 'waiter', lang);
    const tabs = w.page.getByRole('tab');
    for (const [i, n] of [
      [4, 'waiter-serve'],
      [5, 'waiter-approve'],
      [6, 'waiter-tables'],
    ] as const) {
      await tabs.nth(i).click();
      await capture(w.page, n, lang, 'phone');
    }
    await w.ctx.close();
    for (const size of ['desktop', 'tablet'] as const) {
      const c = await staff(browser, baseURL!, 'gulberg.cashier', size, lang);
      await c.page.goto('/app/demo-cafe/gulberg/cashier');
      await c.page.getByRole('button', { name: /Rs|روپے/ }).first().click();
      await capture(c.page, 'cashier-visit', lang, size);
      if (size === 'desktop') {
        await c.page.setViewportSize({ width: 1280, height: 860 });
        await shot(c.page, 'cashier', lang);
        await c.page.setViewportSize(SIZES.desktop);
      }
      await c.page.getByRole('tab').nth(1).click().catch(() => {});
      await capture(c.page, 'cashier-day', lang, size, { axe: size === 'desktop' });
      await c.ctx.close();
    }
    for (const size of ['desktop', 'tablet', 'phone'] as const) {
      const m = await staff(browser, baseURL!, 'gulberg.manager', size, lang);
      await m.page.goto('/app/demo-cafe/gulberg/floor');
      await capture(m.page, 'floor', lang, size, { axe: size === 'desktop' });
      await m.ctx.close();
    }
  });

  test(`owner and admin (${lang})`, async ({ browser, baseURL }) => {
    for (const size of ['desktop', 'phone'] as const) {
      const o = await staff(browser, baseURL!, 'owner', size, lang);
      for (const s of ['menu', 'availability', 'import', 'tables', 'stations', 'settings', 'hours', 'taxes', 'payments', 'ai', 'team']) {
        await o.page.goto(`/app/demo-cafe/gulberg/admin/${s}`);
        await capture(o.page, `admin-${s}`, lang, size, { axe: size === 'desktop' });
      }
      await o.page.goto('/app/demo-cafe/gulberg/admin/menu');
      await o.page.getByRole('button', { name: lang === 'en' ? 'Edit: Karak Chai' : /کڑک چائے/ }).first().click();
      await capture(o.page, 'admin-item', lang, size, { axe: size === 'desktop' });
      await o.page.goto('/app/demo-cafe/gulberg/reports');
      await o.page.waitForTimeout(1200);
      await capture(o.page, 'reports', lang, size, { full: true, axe: size === 'desktop' });
      if (size === 'desktop') {
        await o.page.setViewportSize({ width: 1280, height: 860 });
        await o.page.mouse.wheel(0, 260);
        await shot(o.page, 'reports', lang);
        await o.page.setViewportSize(SIZES.desktop);
      }
      for (const s of ['overview', 'branches', 'branding', 'modules', 'subscription', 'audit']) {
        await o.page.goto(`/app/demo-cafe/admin/${s}`);
        await capture(o.page, `org-${s}`, lang, size, { axe: size === 'desktop' });
      }
      await o.ctx.close();
    }
  });

  test(`new screens: team, guests, food safety, guest extras (${lang})`, async ({ browser, baseURL }) => {
    const en = lang === 'en';
    // Guest: after ordering, the Wi-Fi, the sign-up offer and the games (D-79, D-80).
    const g = await guest(browser, baseURL!, 'gulberg', '6', lang);
    await g.page.getByRole('button', { name: en ? /^Doodh Patti/ : /^دودھ پتی/ }).first().click();
    await g.page.getByRole('dialog').getByRole('button', { name: en ? /^Add/ : /^ڈالیں/ }).click();
    await g.page.getByRole('button', { name: en ? /View cart/ : /ٹوکری دیکھیں/ }).click();
    await g.page.getByRole('dialog').getByRole('button', { name: en ? 'Place order' : 'آرڈر کریں' }).click();
    await expect(g.page.getByText('Demo-Gulberg-Guest')).toBeVisible();
    await g.page.waitForTimeout(4500); // the "order received" moment passes
    await capture(g.page, 'guest-extras', lang, 'phone', { full: true });
    await g.page.getByRole('button', { name: en ? 'Get my code' : 'میرا کوڈ لیں' }).click();
    await capture(g.page, 'guest-offer-form', lang, 'phone', { full: true });
    await g.page.getByRole('button', { name: en ? 'Play a game' : 'گیم کھیلیں' }).click();
    const games = g.page.getByRole('tab');
    await g.page.getByRole('button', { name: en ? 'Card 2' : 'کارڈ 2', exact: true }).click();
    await g.page.getByRole('button', { name: en ? 'Card 7' : 'کارڈ 7', exact: true }).click();
    await g.page.getByRole('tab', { name: en ? 'Memory' : 'یادداشت' }).scrollIntoViewIfNeeded();
    await capture(g.page, 'game-memory', lang, 'phone');
    await games.nth(1).click();
    await g.page.getByRole('group', { name: en ? 'X and O' : 'زیرو کاٹا' }).getByRole('button').nth(4).click();
    await capture(g.page, 'game-xo', lang, 'phone');
    await games.nth(2).click();
    await g.page.getByRole('button', { name: en ? 'Start' : 'شروع کریں' }).click();
    await g.page.waitForTimeout(3500);
    await capture(g.page, 'game-catch', lang, 'phone', { axe: false });
    await g.ctx.close();

    // Owner: Team and pay, Guests, Food safety, the new settings (D-77 to D-79).
    for (const size of ['desktop', 'phone'] as const) {
      const o = await staff(browser, baseURL!, 'owner', size, lang);
      await o.page.goto('/app/demo-cafe/gulberg/office/team');
      await capture(o.page, 'team-now', lang, size);
      const tabs = o.page.getByRole('tab');
      await tabs.nth(1).click();
      await capture(o.page, 'team-shifts', lang, size);
      await tabs.nth(2).click();
      await capture(o.page, 'team-pay', lang, size);
      await o.page.getByRole('button', { name: en ? 'Pay' : 'ادا کریں', exact: true, disabled: false }).first().click();
      await capture(o.page, 'team-payday', lang, size);
      await o.page.keyboard.press('Escape');
      await o.page.goto('/app/demo-cafe/gulberg/office/guests');
      await capture(o.page, 'guests', lang, size);
      await o.page.goto('/app/demo-cafe/gulberg/safety');
      await capture(o.page, 'safety-today', lang, size, { full: size === 'desktop' });
      await o.page.getByRole('tab').nth(1).click();
      await capture(o.page, 'safety-record', lang, size);
      await o.page.getByRole('tab').nth(2).click();
      await capture(o.page, 'safety-setup', lang, size);
      await o.page.goto('/app/demo-cafe/gulberg/admin/settings');
      for (const [group, name] of [
        ['loyalty', 'settings-loyalty'],
        ['welcomeOffer', 'settings-offer'],
        ['wifi', 'settings-wifi'],
      ] as const) {
        await o.page.getByRole('tab', { name: en ? { loyalty: 'Loyalty', welcomeOffer: 'Sign-up offer', wifi: 'Guest Wi-Fi' }[group] : { loyalty: 'لائلٹی', welcomeOffer: 'سائن اپ آفر', wifi: 'مہمانوں کا وائی فائی' }[group] }).click();
        await capture(o.page, name, lang, size);
      }
      await o.ctx.close();
    }
    // The shared clock-in tablet and the PIN pad.
    const k = await staff(browser, baseURL!, 'gulberg.manager', 'tablet', lang);
    await k.page.goto('/app/demo-cafe/gulberg/clock');
    await capture(k.page, 'clock', lang, 'tablet');
    await k.page.getByRole('main').getByRole('listitem').first().getByRole('button').click();
    await k.page.getByRole('button', { name: '1', exact: true }).click();
    await k.page.getByRole('button', { name: '2', exact: true }).click();
    await capture(k.page, 'clock-pin', lang, 'tablet');
    await k.ctx.close();
  });

  test(`platform, demo, login and marketing (${lang})`, async ({ browser, baseURL }) => {
    const ctx = await browser.newContext({ baseURL, viewport: SIZES.desktop });
    await setLang(ctx, baseURL!, lang);
    const p = await ctx.newPage();
    for (const size of ['phone', 'tablet', 'desktop'] as const) {
      await p.setViewportSize(SIZES[size]);
      await p.goto(lang === 'ur' ? '/ur' : '/');
      await p.waitForTimeout(1100);
      await capture(p, 'marketing', lang, size, { full: true });
    }
    await p.goto('/app/login');
    await capture(p, 'login', lang, 'desktop');
    const login = await ctx.request.post('/api/auth/login', { data: { email: 'founder@example.local', password: process.env.SEED_ADMIN_PASSWORD }, headers: { origin: baseURL! } });
    expect(login.ok()).toBeTruthy();
    for (const [path, n] of [
      ['/platform', 'platform-dashboard'],
      ['/platform/restaurants', 'platform-restaurants'],
      ['/platform/create', 'platform-create'],
      ['/platform/trial', 'platform-trial'],
      ['/platform/plans', 'platform-plans'],
      ['/platform/system', 'platform-system'],
      ['/platform/demo', 'platform-demo'],
    ]) {
      await p.goto(path);
      await capture(p, n, lang, 'desktop');
    }
    await ctx.request.post('/api/demo/unlock', { data: { code: DEMO_CODE }, headers: { origin: baseURL! } });
    await p.goto('/demo');
    await p.waitForTimeout(3500);
    await capture(p, 'demo-console', lang, 'desktop', { axe: false });
    await ctx.close();
  });
}

