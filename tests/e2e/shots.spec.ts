import { mkdirSync } from 'node:fs';

import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import sharp from 'sharp';

import { DEMO_CODE, guest, staff, type Lang } from './helpers';

/**
 * The marketing page's pictures of the product: real screens of the demo café, with chosen orders so they show
 * burgers, fries and shakes (D-88). Writes to public/images/shots:
 *   pnpm test:e2e --project=shots
 */
const DIR = 'public/images/shots';

async function shot(page: Page, name: string, lang: Lang): Promise<void> {
  mkdirSync(DIR, { recursive: true });
  await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {});
  await page.waitForTimeout(900);
  const png = await page.screenshot({ type: 'png' });
  await sharp(png)
    .resize({ width: name === 'guest' ? 780 : 1600, withoutEnlargement: true })
    .webp({ quality: 82 })
    .toFile(`${DIR}/${name}-${lang}.webp`);
}

interface Item {
  id: string;
  nameEn: string;
  pricePaisa: number;
  variants: { id: string; pricePaisa: number }[];
  groups: { min: number; options: { id: string; deltaPaisa: number }[] }[];
}

/** Table, then what they had. Different ages and stages, like any evening. */
const FIRST: [string, [string, number][]][] = [
  ['3', [['Zinger Burger', 2], ['Masala Fries', 2]]],
  ['4', [['Oreo Shake', 1], ['Strawberry Shake', 2]]],
  ['5', [['Beef Smash Burger', 2], ['Masala Fries', 1], ['Mint Lemonade', 2]]],
];
const LATER: [string, [string, number][]][] = [
  ['6', [['Club Sandwich', 1], ['Mac & Cheese', 1]]],
  ['7', [['Zinger Burger', 1], ['Beef Smash Burger', 1], ['Masala Fries', 2]]],
  ['R1', [['Penne Arrabbiata', 1], ['Beef Lasagne', 1]]],
  ['R3', [['Mango Shake', 2]]],
  ['5', [['Molten Lava Cake', 2], ['Cappuccino', 1]]],
];

test('pictures for the website', async ({ browser, baseURL }) => {
  test.setTimeout(240_000);
  const base = baseURL!;
  const headers = { origin: base };
  const opener = await browser.newContext({ baseURL });
  expect((await opener.request.post('/api/demo/unlock', { data: { code: DEMO_CODE }, headers })).ok()).toBeTruthy();
  const fresh = async () => expect((await opener.request.post('/api/demo/reset', { headers, timeout: 90_000 })).ok()).toBeTruthy();
  await fresh();

  const manager = await staff(browser, base, 'gulberg.manager');
  const cook = await staff(browser, base, 'gulberg.kitchen');
  const get = async <T>(who: APIRequestContext, op: string): Promise<T> => ((await (await who.get(`/api/staff/demo-cafe/gulberg/${op}`)).json()) as { data: T }).data;
  const post = async (who: APIRequestContext, op: string, data: unknown) => {
    const r = await who.post(`/api/staff/demo-cafe/gulberg/${op}`, { data, headers });
    expect(r.ok(), `${op}: ${await r.text()}`).toBeTruthy();
  };
  const { menu } = await get<{ menu: { items: Item[] } }>(manager.ctx.request, 'menu.current');
  const { tables } = await get<{ tables: { id: string; label: string }[] }>(manager.ctx.request, 'tables.list');
  const order = (label: string, dishes: [string, number][]) =>
    post(manager.ctx.request, 'order.create', {
      tableId: tables.find((t) => t.label === label)!.id,
      idempotencyKey: `shot-${label}-${Date.now()}`,
      lines: dishes.map(([name, quantity]) => {
        const item = menu.items.find((i) => i.nameEn === name)!;
        const chosen = item.groups.flatMap((g) => g.options.slice(0, g.min));
        return {
          itemId: item.id,
          variantId: item.variants[0]?.id ?? null,
          optionIds: chosen.map((o) => o.id),
          quantity,
          seenUnitPaisa: (item.variants[0]?.pricePaisa ?? item.pricePaisa) + chosen.reduce((s, o) => s + o.deltaPaisa, 0),
        };
      }),
    });
  const tickets = () => get<{ tickets: { id: string; status: string }[] }>(cook.ctx.request, 'kitchen.board').then((b) => b.tickets);
  const move = async (ids: string[], ...actions: string[]) => {
    for (const ticketId of ids) for (const action of actions) await post(cook.ctx.request, 'kitchen.ticket', { ticketId, action });
  };

  for (const [t, d] of FIRST) await order(t, d);
  const first = (await tickets()).filter((t) => t.status === 'NEW').map((t) => t.id);
  await move(first, 'acknowledge', 'start');
  await move(first.slice(0, 2), 'ready');
  for (const [t, d] of LATER) await order(t, d);

  for (const lang of ['en', 'ur'] as const) {
    const g = await guest(browser, base, 'gulberg', '2', lang);
    // Always the same afternoon, so the greeting and the deal do not depend on when this runs.
    await g.page.clock.setFixedTime(new Date(`${new Date().toISOString().slice(0, 10)}T17:30:00+05:00`));
    await g.page.reload();
    await expect(g.page.getByRole('heading').first()).toBeVisible();
    await g.page.evaluate(() => window.scrollTo(0, 0));
    await shot(g.page, 'guest', lang);
    await g.ctx.close();

    const k = await staff(browser, base, 'gulberg.kitchen', 'desktop', lang);
    await k.page.setViewportSize({ width: 1280, height: 860 });
    await k.page.goto('/app/demo-cafe/gulberg/kitchen');
    await expect(k.page.getByRole('article').first()).toBeVisible();
    await shot(k.page, 'kitchen', lang);
    await k.ctx.close();

    const c = await staff(browser, base, 'gulberg.cashier', 'desktop', lang);
    await c.page.setViewportSize({ width: 1280, height: 860 });
    await c.page.goto('/app/demo-cafe/gulberg/cashier');
    await c.page.getByRole('button', { name: /^5\b.*(Rs|روپے)/s }).first().click();
    await shot(c.page, 'cashier', lang);
    await c.ctx.close();
  }
  await manager.ctx.close();
  await cook.ctx.close();
  await fresh();
  await opener.close();
});
