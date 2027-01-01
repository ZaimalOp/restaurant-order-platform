import { expect, test } from '@playwright/test';

import { createHmac } from 'node:crypto';

import { addItem, approve, DEMO_CODE, demoPassword, guest, noErrors, qrToken, setLang, SIZES, staff } from './helpers';

// Live screens keep connections open: close each test's browsers before the next.
test.afterEach(async ({ browser }) => {
  for (const c of browser.contexts()) await c.close();
});

test('a price change reaches guests only after publishing', async ({ browser, baseURL }) => {
  const m = await staff(browser, baseURL!, 'gulberg.manager');
  const g = await guest(browser, baseURL!, 'gulberg', '7');
  const card = g.page.getByRole('button', { name: /^Peshawari Qehwa/ });
  await expect(card).toContainText('Rs 220');
  await m.page.goto('/app/demo-cafe/gulberg/admin/menu');
  await m.page.getByRole('button', { name: 'Edit prices' }).click();
  await m.page.getByLabel('Price (Rs): Peshawari Qehwa').fill('235');
  await m.page.getByRole('button', { name: 'Save prices' }).click();
  await expect(m.page.getByText('1 price saved')).toBeVisible();
  await g.page.reload();
  await expect(card).toContainText('Rs 220');
  await m.page.getByRole('button', { name: 'Review and publish' }).click();
  await expect(m.page.getByRole('dialog').getByText('1 price changed')).toBeVisible();
  await m.page.getByRole('dialog').getByRole('tab', { name: 'Guest view' }).click();
  await expect(m.page.getByRole('dialog').getByText('Peshawari Qehwa')).toBeVisible();
  await m.page.getByRole('button', { name: 'Publish for guests' }).click();
  await expect(m.page.getByText('Menu published')).toBeVisible();
  await expect(card).toContainText('Rs 235');
  noErrors(m, g);
});

test('sold out in the kitchen shows on the phone at once, and an order for it is refused', async ({
  browser,
  baseURL,
}) => {
  const k = await staff(browser, baseURL!, 'gulberg.kitchen', 'tablet');
  const g = await guest(browser, baseURL!, 'gulberg', '8');
  await addItem(g.page, 'Chicken Alfredo');
  await k.page.goto('/app/demo-cafe/gulberg/kitchen');
  await k.page.getByRole('button', { name: 'Sold out' }).click();
  await k.page.getByRole('dialog').getByRole('switch', { name: 'Chicken Alfredo' }).click();
  await expect(g.page.getByRole('button', { name: /^Chicken Alfredo/ })).toContainText('Sold out');
  await g.page.getByRole('button', { name: /View cart/ }).click();
  await g.page.getByRole('button', { name: 'Place order' }).click();
  await expect(g.page.getByRole('dialog').getByText('Sold out now')).toBeVisible();
  await k.page.getByRole('dialog').getByRole('switch', { name: 'Chicken Alfredo' }).click();
  await expect(g.page.getByRole('button', { name: /^Chicken Alfredo/, includeHidden: true })).not.toContainText(
    'Sold out',
  );
  noErrors(k, g);
});

test('kitchen removes an unavailable item; staff take an order; cash with change closes the table', async ({
  browser,
  baseURL,
}) => {
  const w = await staff(browser, baseURL!, 'gulberg.waiter2', 'phone');
  const k = await staff(browser, baseURL!, 'gulberg.kitchen', 'tablet');
  const c = await staff(browser, baseURL!, 'gulberg.cashier');
  const g = await guest(browser, baseURL!, 'gulberg', 'R2');
  await w.page.goto('/app/demo-cafe/gulberg/waiter');
  await w.page.getByRole('tab', { name: 'Tables' }).click();
  await w.page.getByRole('button', { name: /^R2/ }).click();
  await w.page.getByRole('button', { name: 'Take order' }).click();
  const pad = w.page.getByRole('dialog', { name: /Order for table R2/ });
  for (const name of ['Club Sandwich', 'Karak Chai']) {
    await pad
      .getByRole('button', { name: new RegExp(`^${name}`) })
      .first()
      .click();
    await w.page.getByRole('dialog').last().getByRole('button', { name: /^Add/ }).click();
  }
  await pad.getByRole('button', { name: 'Send to kitchen' }).click();
  await expect(w.page.getByText(/Order \d+ sent/)).toBeVisible();

  // The waiter opened the table, so the guest's phone is let in with the code the waiter reads out (D-90).
  const code = (await w.page.getByText(/^\d{4}$/).first().innerText()).trim();
  await g.page.getByLabel('Table code, 4 digits').fill(code);
  await g.page.getByRole('button', { name: 'Join table' }).click();
  await expect(g.page.getByText('You have joined the table')).toBeVisible();

  await k.page.goto('/app/demo-cafe/gulberg/kitchen');
  const ticket = k.page.getByRole('article', { name: /Table R2$/ }).filter({ hasText: 'Club Sandwich' });
  await ticket.getByRole('button', { name: /More for order/ }).click();
  await k.page
    .getByRole('dialog')
    .getByRole('button', { name: /Club Sandwich/ })
    .click();
  const confirm = k.page.getByRole('dialog').last();
  await confirm.getByRole('switch', { name: 'Also mark it as sold out' }).click();
  await confirm.getByRole('button', { name: 'Out of stock' }).click();
  await confirm.getByRole('button', { name: 'Item unavailable' }).click();
  await g.page.getByRole('button', { name: 'Our orders' }).click();
  await expect(g.page.getByText('Not available')).toBeVisible();
  const chai = k.page.getByRole('article', { name: /Table R2$/ }).filter({ hasText: 'Karak Chai' });
  await chai.getByRole('button', { name: 'Accept' }).click();
  await chai.getByRole('button', { name: 'Start', exact: true }).click();
  await chai.getByRole('button', { name: 'Ready', exact: true }).click();
  await w.page.getByRole('tab', { name: /To serve/ }).click();
  await w.page.getByRole('button', { name: 'Served' }).click();

  await c.page.goto('/app/demo-cafe/gulberg/cashier');
  await c.page.getByRole('button', { name: /^R2\b/ }).click();
  await c.page.getByRole('button', { name: 'Make bill' }).click();
  // Discount within the cashier's limit, then a refused one above it.
  await c.page.getByRole('button', { name: 'Add discount' }).click();
  await c.page.getByRole('dialog').getByLabel('Percent').last().fill('50');
  await c.page.getByRole('dialog').getByLabel('Reason').fill('Regular guest');
  await c.page.getByRole('dialog').getByRole('button', { name: 'Add discount' }).click();
  await expect(
    c.page
      .getByRole('status')
      .or(c.page.getByRole('alert'))
      .filter({ hasText: /limit|allowed/i })
      .first(),
  ).toBeVisible();
  await c.page.getByRole('dialog').getByLabel('Percent').last().fill('10');
  await c.page.getByRole('dialog').getByRole('button', { name: 'Add discount' }).click();
  await expect(c.page.getByText('Discount 10%')).toBeVisible();
  await c.page.getByRole('button', { name: 'Issue bill' }).click();
  // 240 - 24 = 216, service 10.80, cash tax 16% on top 34.56: 261.36, rounded 261. In late-night deal hours the
  // chai costs less, so the total is worked out from the subtotal shown.
  const subText = await c.page
    .getByRole('term')
    .filter({ hasText: /^Items$/ })
    .first()
    .locator('xpath=following-sibling::dd[1]')
    .innerText();
  const sub = Number(/([\d,]+)/.exec(subText)![1].replace(/,/g, ''));
  const total = Math.round(sub * 0.9 * 1.21);
  await expect(c.page.getByText(`Rs ${total}`).first()).toBeVisible();
  await c.page.getByLabel('Cash given').fill('500');
  await expect(c.page.getByText(`Rs ${500 - total}`)).toBeVisible();
  await c.page.getByRole('button', { name: 'Record payment' }).click();
  await expect(c.page.getByText('Payment recorded')).toBeVisible();
  await c.page.getByRole('button', { name: 'Close table' }).click();
  await expect(c.page.getByText('Table is free')).toBeVisible();
  noErrors(w, k, c, g);
});

test('kitchen tickets print: by hand, as a marked reprint, and on arrival', async ({ browser, baseURL }) => {
  const m = await staff(browser, baseURL!, 'gulberg.manager');
  const w = await staff(browser, baseURL!, 'gulberg.waiter1', 'phone');
  const k = await staff(browser, baseURL!, 'gulberg.kitchen', 'tablet');
  const api = '/api/staff/demo-cafe/gulberg';
  const post = async (who: typeof m, op: string, data: unknown) => {
    const res = await who.ctx.request.post(`${api}/${op}`, { data, headers: { origin: baseURL! } });
    expect(res.ok(), `${op} ${res.status()}`).toBeTruthy();
    return ((await res.json()) as { data: Record<string, unknown> }).data;
  };
  const settings = (await (await m.ctx.request.get(`${api}/settings.get`)).json()) as {
    data: { config: { kitchen: Record<string, unknown> } };
  };
  const kitchenConfig = settings.data.config.kitchen;
  const menu = (await (await w.ctx.request.get(`${api}/menu.current`)).json()) as {
    data: { menu: { items: { id: string; nameEn: string; pricePaisa: number }[] } };
  };
  const tables = (await (await m.ctx.request.get(`${api}/tables.list`)).json()) as {
    data: { tables: { id: string; label: string }[] };
  };
  const biryani = menu.data.menu.items.find((i) => i.nameEn === 'Chicken Biryani')!;
  const table = tables.data.tables.find((t) => t.label === 'R3')!;
  const order = () =>
    post(w, 'order.create', {
      tableId: table.id,
      idempotencyKey: `print-${Date.now()}-${Math.round(Math.random() * 1e6)}`,
      lines: [{ itemId: biryani.id, quantity: 2, optionIds: [], seenUnitPaisa: biryani.pricePaisa, note: 'no raita' }],
      note: null,
    });

  // The real print dialog cannot open in a test: record what the hidden frame would have printed.
  await k.ctx.addInitScript(() => {
    window.print = () => {
      const top = window.top as unknown as { __printed?: string[] };
      (top.__printed ??= []).push(document.body.innerText);
    };
  });
  const printed = () => k.page.evaluate(() => (window as unknown as { __printed?: string[] }).__printed ?? []);

  await post(m, 'settings.save', {
    section: 'kitchen',
    value: { ...kitchenConfig, print: { enabled: true, autoPrintOnSubmit: false, paperWidthMm: 80 } },
  });
  await order();
  await k.page.goto('/app/demo-cafe/gulberg/kitchen');
  const ticket = k.page.getByRole('article', { name: /Table R3$/ }).first();
  for (let n = 1; n <= 2; n++) {
    await ticket.getByRole('button', { name: /More for order/ }).click();
    await k.page
      .getByRole('dialog')
      .getByRole('button', { name: /Print ticket/ })
      .click();
    await expect.poll(async () => (await printed()).length).toBe(n);
    await expect(k.page.getByRole('dialog')).toBeHidden();
  }
  const [first, second] = await printed();
  expect(first).toContain('Table R3');
  expect(first).toContain('2 × Chicken Biryani');
  expect(first).toContain('no raita');
  expect(first).not.toContain('REPRINT');
  expect(second).toContain('REPRINT');

  await post(m, 'settings.save', {
    section: 'kitchen',
    value: { ...kitchenConfig, print: { enabled: true, autoPrintOnSubmit: true, paperWidthMm: 58 } },
  });
  await k.page.reload();
  await expect(k.page.getByRole('article', { name: /Table R3$/ }).first()).toBeVisible();
  await k.page.waitForTimeout(1500);
  expect(await printed()).toEqual([]);
  await order();
  await expect.poll(async () => (await printed()).length).toBe(1);
  await post(m, 'settings.save', { section: 'kitchen', value: kitchenConfig });
  noErrors(m, w, k);
});

test('guest in Urdu: right to left, item names in Urdu, order goes through', async ({ browser, baseURL }) => {
  const g = await guest(browser, baseURL!, 'dha', '3', 'ur');
  await expect(g.page.locator('html')).toHaveAttribute('dir', 'rtl');
  await g.page
    .getByRole('button', { name: /^کڑک چائے/ })
    .first()
    .click();
  await g.page
    .getByRole('dialog')
    .getByRole('button', { name: /^ڈالیں/ })
    .click();
  await g.page.getByRole('button', { name: /ٹوکری دیکھیں/ }).click();
  await g.page.getByRole('dialog').getByRole('button', { name: 'آرڈر کریں' }).click();
  await expect(g.page.getByText(/آرڈر .*\d/).first()).toBeVisible();
  // A called waiter must not push the page sideways: then nothing could be tapped any more.
  await g.page.waitForTimeout(4500); // the "order received" moment passes
  await g.page.getByRole('banner').getByRole('button', { name: 'ویٹر بلائیں' }).click();
  await g.page.getByRole('dialog').getByRole('button').filter({ has: g.page.locator('.ring-bell-loop') }).first().click();
  await g.page.keyboard.press('Escape');
  await expect(g.page.getByRole('banner').getByRole('button', { name: 'اطلاع ہو گئی' })).toBeVisible();
  expect(await g.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  // Another branch, another price: the DHA menu is its own.
  await expect(async () => {
    const page = await g.ctx.newPage();
    await page.goto(`/t/${qrToken('dha', '4')}`);
    await expect(page.getByRole('button', { name: /^دودھ پتی/ })).toContainText('320');
    await page.close();
  }).toPass();
  noErrors(g);
});

test('menu assistant answers in Roman Urdu from the menu and only proposes', async ({ browser, baseURL }) => {
  const g = await guest(browser, baseURL!, 'gulberg', 'R4');
  await g.page.getByRole('button', { name: 'Ask about the menu' }).click();
  const chat = g.page.getByRole('dialog');
  await chat.getByPlaceholder('Type your question').fill('kuch spicy dikhao 900 tak, chicken');
  await chat.getByRole('button', { name: 'Send' }).click();
  await expect(chat.getByText('Zinger Burger').first()).toBeVisible();
  // Nothing was ordered by asking.
  await g.page.keyboard.press('Escape');
  await g.page.getByRole('button', { name: 'Our orders' }).click();
  await expect(g.page.getByText('No orders yet')).toBeVisible();
  noErrors(g);
});

test('a replaced QR stops working and says so kindly', async ({ browser, baseURL }) => {
  const m = await staff(browser, baseURL!, 'gulberg.manager');
  await m.page.goto('/app/demo-cafe/gulberg/admin/tables');
  await m.page.getByRole('button', { name: /^R6/ }).click();
  await m.page.getByRole('button', { name: 'Replace QR' }).click();
  await m.page.getByRole('dialog').last().getByRole('button', { name: 'Replace QR' }).click();
  await expect(m.page.getByText('New QR is ready')).toBeVisible();
  const g = await guest(browser, baseURL!, 'gulberg', 'R6');
  await expect(g.page.getByText('This QR code is no longer active')).toBeVisible();
  noErrors(m, g);
});

test('people see only their own screens', async ({ browser, baseURL }) => {
  const w = await staff(browser, baseURL!, 'gulberg.waiter1');
  await w.page.goto('/app/demo-cafe/gulberg/cashier');
  await expect(w.page.getByText('You do not have access to this screen')).toBeVisible();
  for (const op of ['platform.orgs', 'platform.dashboard', 'platform.me'])
    expect((await w.ctx.request.get(`/api/platform/${op}`)).status(), op).toBe(404);
  for (const path of ['/app/demo-cafe/dha/waiter', '/platform', '/app/no-such-place/x/kitchen']) {
    await w.page.goto(path);
    await expect(w.page.getByText('This page does not exist')).toBeVisible();
  }
  const anon = await browser.newContext({ baseURL });
  const p = await anon.newPage();
  await p.goto('/app/demo-cafe/gulberg/kitchen');
  await expect(p).toHaveURL(/\/app\/login/);
  // Two doors (D-87): the founder console sends strangers to its own login, which turns restaurant accounts away.
  await p.goto('/platform');
  await expect(p).toHaveURL(/\/platform\/login$/);
  await expect(p.getByRole('heading', { name: 'Founder console' })).toBeVisible();
  await expect(p.getByRole('link', { name: /Restaurant owner or staff/ })).toHaveAttribute('href', '/app/login');
  const owner = { email: `demo-owner@${process.env.STAFF_EMAIL_DOMAIN ?? 'staff.invalid'}`, password: demoPassword };
  const asFounder = await anon.request.post('/api/auth/login', { data: { ...owner, area: 'platform' }, headers: { origin: baseURL! } });
  expect(asFounder.status()).toBe(401);
  expect((await anon.request.get('/api/platform/platform.me')).status()).toBe(404);
  const asStaff = await anon.request.post('/api/auth/login', { data: owner, headers: { origin: baseURL! } });
  expect(asStaff.ok()).toBeTruthy();
  await p.goto('/demo');
  await expect(p.getByLabel('Access code')).toBeVisible();
  await p.goto('/demo/pane/kitchen');
  await expect(p.getByText('This page does not exist')).toBeVisible();
});

test('lost connection is shown to the guest, and the page recovers', async ({ browser, baseURL }) => {
  const g = await guest(browser, baseURL!, 'gulberg', 'R5');
  await expect(g.page.getByRole('button', { name: /^Karak Chai/ })).toBeVisible();
  await g.ctx.setOffline(true);
  await expect(g.page.getByText('No connection. We keep trying.')).toBeVisible({ timeout: 30_000 });
  await g.ctx.setOffline(false);
  await expect(g.page.getByText('No connection. We keep trying.')).toBeHidden({ timeout: 30_000 });
});

test('founder: wizard creates a restaurant that goes live', async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ baseURL, viewport: SIZES.desktop });
  await setLang(ctx, baseURL!, 'en');
  const p = await ctx.newPage();
  await p.goto('/platform/login');
  await p.getByLabel('Email').fill('founder@example.local');
  await p.getByLabel('Password or PIN').fill(process.env.SEED_ADMIN_PASSWORD!);
  await p.getByRole('button', { name: 'Log in' }).click();
  await expect(p).toHaveURL(/\/platform$/);
  await p.goto('/platform/create');
  await p.getByLabel('Restaurant name').fill('Test Dhaba');
  await p.getByRole('button', { name: 'Next' }).click();
  await p.getByRole('button', { name: /^Growth/ }).click();
  await p.getByRole('button', { name: 'Next' }).click();
  await p.getByLabel('Branch name').fill('Model Town');
  await p.getByRole('button', { name: 'Next' }).click();
  await p.getByLabel('Tables').fill('4');
  await p.getByRole('button', { name: 'Next' }).click();
  await p.getByLabel("Owner's name").fill('Test Owner');
  await p.getByLabel("Owner's email").fill('owner.test@example.local');
  await p.getByLabel('First password').fill('a-long-test-password');
  await p.getByRole('button', { name: 'Next' }).click();
  await p.getByRole('button', { name: 'Create restaurant' }).click();
  await expect(p.getByText('Restaurant created')).toBeVisible();
  await p.getByRole('button', { name: /Use the café template/ }).click();
  await expect(p.getByText(/items added to the draft/)).toBeVisible();
  await p.getByRole('button', { name: 'Publish the menu' }).click();
  await expect(p.getByText('Menu published').first()).toBeVisible();
  await p.getByRole('button', { name: 'Next' }).click();
  const href = await p.getByRole('link', { name: 'Preview' }).getAttribute('href');
  const guestPage = await ctx.newPage();
  await guestPage.goto(href!);
  await expect(guestPage.getByText('Please order with our staff. You can read the menu here.')).toBeVisible();
  await p.getByRole('button', { name: 'Next' }).click();
  await p.getByRole('button', { name: 'Go live', exact: true }).click();
  await expect(p.getByText('The restaurant is live')).toBeVisible();
  await guestPage.reload();
  await expect(guestPage.getByText('Please order with our staff.')).toHaveCount(0);

  // The new owner can log in, and sees nothing of the demo restaurant.
  const ownerCtx = await browser.newContext({ baseURL });
  const login = await ownerCtx.request.post('/api/auth/login', {
    data: { email: 'owner.test@example.local', password: 'a-long-test-password' },
    headers: { origin: baseURL! },
  });
  expect(login.ok()).toBeTruthy();
  const op = await ownerCtx.newPage();
  await op.goto('/app');
  await expect(op).toHaveURL(/test-dhaba\/admin/);
  await op.goto('/app/demo-cafe/admin/overview');
  await expect(op.getByText('This page does not exist')).toBeVisible();
});

test('a friend joins with the table code; an order from a photo of the QR code is refused and the phone blocked', async ({
  browser,
  baseURL,
}) => {
  const w = await staff(browser, baseURL!, 'gulberg.waiter2', 'phone');
  const m = await staff(browser, baseURL!, 'gulberg.manager');
  const first = await guest(browser, baseURL!, 'gulberg', '3');
  const friend = await guest(browser, baseURL!, 'gulberg', '3');
  const joker = await guest(browser, baseURL!, 'gulberg', '3');
  await w.page.goto('/app/demo-cafe/gulberg/waiter');
  await m.page.goto('/app/demo-cafe/gulberg/floor');
  const order = async (p: typeof first.page, item: string) => {
    await p.getByRole('button', { name: 'Menu', exact: true }).click();
    await addItem(p, item);
    await p.getByRole('button', { name: /View cart/ }).click();
    await p.getByRole('button', { name: 'Place order' }).click();
    await expect(p.getByText(/Order \d+ received/)).toBeVisible();
  };

  // The joke order comes first and still does not hold up the guest who sits there.
  await order(joker.page, 'Doodh Patti');
  await order(first.page, 'Karak Chai');
  await w.page.getByRole('tab', { name: /Approve/ }).click();
  const card = (item: string) => w.page.locator('[data-flip]').filter({ hasText: 'Table 3' }).filter({ hasText: item });
  await expect(card('Doodh Patti')).toBeVisible();
  await card('Karak Chai').getByRole('button', { name: 'Approve' }).click();
  await expect(first.page.getByText('Sent to kitchen').first()).toBeVisible();
  const code = (await first.page.getByRole('region', { name: 'Table code' }).getByText(/^\d{4}$/).innerText()).trim();

  // The waiter refuses the joke: that phone is blocked and reads why.
  await expect(card('Doodh Patti')).toContainText('Guests sit at this table already');
  await card('Doodh Patti').getByRole('button', { name: 'Reject' }).click();
  await w.page.getByRole('dialog').getByRole('button', { name: 'Nobody at this table' }).click();
  await expect(w.page.getByRole('dialog').getByRole('switch', { name: 'Block this phone for 12 hours' })).toBeChecked();
  await w.page.getByRole('dialog').getByRole('button', { name: 'Reject' }).click();
  await expect(w.page.getByText('Order rejected and phone blocked')).toBeVisible();
  await expect(joker.page.getByText('Nobody at this table')).toBeVisible();

  // The friend scans the same code on the table: sees nothing until the table code is typed.
  await expect(friend.page.getByText('This table is already open')).toBeVisible();
  const box = friend.page.getByLabel('Table code, 4 digits');
  await box.fill(String((Number(code) + 1) % 10_000).padStart(4, '0'));
  await friend.page.getByRole('button', { name: 'Join table' }).click();
  await expect(friend.page.getByText('That code is not right.', { exact: false })).toBeVisible();
  await box.fill(code);
  await friend.page.getByRole('button', { name: 'Join table' }).click();
  await expect(friend.page.getByText('You have joined the table')).toBeVisible();
  await order(friend.page, 'Kashmiri Chai');
  await expect(first.page.getByText('Kashmiri Chai')).toBeVisible();
  await expect(w.page.getByText('No orders waiting for approval')).toBeVisible();

  // The manager sees the blocked phone and can lift the block.
  await expect(m.page.getByRole('heading', { name: 'Blocked phones' })).toBeVisible();
  await m.page.getByRole('button', { name: 'Unblock' }).click();
  await expect(m.page.getByRole('heading', { name: 'Blocked phones' })).toHaveCount(0);
  noErrors(w, m, first, friend, joker);
});

test('demo console: four live panes, simulator and reset', async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ baseURL, viewport: SIZES.desktop });
  await setLang(ctx, baseURL!, 'en');
  const p = await ctx.newPage();
  await p.goto('/demo');
  await p.getByLabel('Access code').fill('wrong');
  await p.getByRole('button', { name: 'Open the demo' }).click();
  await expect(p.getByText('That code is not right.')).toBeVisible();
  await p.getByLabel('Access code').fill(DEMO_CODE);
  await p.getByRole('button', { name: 'Open the demo' }).click();
  const kitchen = p.frameLocator('iframe[title="Kitchen screen"]');
  await expect(kitchen.getByText('Live', { exact: true })).toBeVisible();
  await expect(p.frameLocator('iframe[title="Waiter phone"]').getByRole('tab', { name: /Tasks/ })).toBeVisible();
  await expect(p.frameLocator('iframe[title="Cashier"]').getByRole('tab', { name: 'Day summary' })).toBeVisible();
  await expect(p.frameLocator('iframe[title="Guest phone, table 2"]').getByText('Table 2')).toBeVisible();

  // An order from the guest pane appears on the other panes.
  const gp = p.frameLocator('iframe[title="Guest phone, table 2"]');
  await gp.getByRole('button', { name: /^Karak Chai/ }).click();
  await gp.getByRole('dialog').getByRole('button', { name: /^Add/ }).click();
  await gp.getByRole('button', { name: /View cart/ }).click();
  await gp.getByRole('button', { name: 'Place order' }).click();
  const wp = p.frameLocator('iframe[title="Waiter phone"]');
  await wp.getByRole('tab', { name: /Approve/ }).click();
  await wp.getByRole('button', { name: 'Approve' }).click();
  await expect(kitchen.getByRole('article', { name: /Table 2$/ })).toBeVisible();

  await p.getByRole('button', { name: 'Simulate a busy evening' }).click();
  await expect(kitchen.getByRole('article').nth(2)).toBeVisible({ timeout: 45_000 });
  await p.getByRole('button', { name: /^Stop/ }).click();
  await p.getByRole('button', { name: 'Reset', exact: true }).click();
  await p.getByRole('dialog').getByRole('button', { name: 'Reset', exact: true }).click();
  // About 10 s on the founder's laptop (D-91); it was 24 to 53 s.
  await expect(p.getByText('Demo is fresh')).toBeVisible({ timeout: 40_000 });
  await expect(kitchen.getByRole('article')).toHaveCount(0);
});

test('marketing pages are static, bilingual and honest', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Served.');
  await page.getByRole('link', { name: 'اردو' }).first().click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await page.goto('/privacy');
  await expect(page.getByText('Draft for legal review')).toBeVisible();
  await page.goto('/no-such-page');
  await expect(page.getByText('This page does not exist')).toBeVisible();
});

test('the owner records an expense and a supplier bill, and the back office adds them up', async ({
  browser,
  baseURL,
}) => {
  const o = await staff(browser, baseURL!, 'owner');
  const base = '/app/demo-cafe/gulberg/office';
  await o.page.goto(`${base}/expenses`);
  await o.page.getByRole('button', { name: 'Add expense' }).first().click();
  const d = o.page.getByRole('dialog');
  // A photo of the receipt goes with it (D-69).
  const photo = await (
    await import('sharp')
  )
    .default({ create: { width: 400, height: 600, channels: 3, background: '#ffffff' } })
    .jpeg()
    .toBuffer();
  await d.locator('input[type=file]').setInputFiles({ name: 'receipt.jpg', mimeType: 'image/jpeg', buffer: photo });
  await expect(d.getByText('Photo ready. It is saved with this record.')).toBeVisible();
  await d.getByLabel('Category').selectOption({ label: 'Repairs and maintenance' });
  await d.getByLabel('Amount').fill('4321');
  await d.getByLabel('Paid to').fill('E2E plumber');
  await d.getByRole('button', { name: 'Save' }).click();
  await expect(o.page.getByRole('cell', { name: 'E2E plumber' })).toBeVisible();
  await expect(o.page.getByText('Rs 4,321').first()).toBeVisible();
  await expect(o.page.getByRole('button', { name: 'View receipt: Repairs and maintenance' }).first()).toBeVisible();

  // A delivery on credit: stock goes up and the supplier is owed the rest.
  await o.page.goto(`${base}/bills`);
  await o.page.getByRole('button', { name: 'New supplier bill' }).first().click();
  const bill = o.page.getByRole('dialog');
  await bill.getByLabel('Supplier').selectOption({ label: 'Bilal Poultry' });
  await bill.getByLabel('Item').selectOption({ label: 'Chicken thigh' });
  await bill.getByLabel(/^Quantity/).fill('5');
  await bill.getByLabel('Cost of this line').fill('5000');
  await bill.getByLabel('Paid now').fill('2000');
  await bill.getByRole('button', { name: /Save bill/ }).click();
  await expect(o.page.getByText('Bill saved. Stock is updated.')).toBeVisible();
  await expect(o.page.getByText('Owe Rs 3,000').first()).toBeVisible();

  await o.page.goto(`${base}/overview`);
  await expect(o.page.getByRole('heading', { name: 'Profit and loss' })).toBeVisible();
  await expect(o.page.getByText('Net profit').first()).toBeVisible();
  noErrors(o);
});

test('an invited restaurant signs itself up, goes live and takes its first order', async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const p = await ctx.newPage();
  const errors: string[] = [];
  p.on('pageerror', (e) => errors.push(e.message));
  // Nobody is offered a trial on the website, and the sign-up page alone does not open the form (D-88).
  await p.goto('/');
  await expect(p.locator('a[href*="/app/signup"]')).toHaveCount(0);
  await expect(p.getByText('Start free')).toHaveCount(0);
  await p.goto('/app/signup');
  await expect(p.getByRole('heading', { name: 'Trials are by invitation' })).toBeVisible();
  await expect(p.getByLabel('Restaurant or café name')).toHaveCount(0);

  // The founder makes a link for one email.
  const email = `e2e-${Date.now()}@example.test`;
  const fctx = await browser.newContext({ baseURL, viewport: { width: 1280, height: 900 } });
  const login = await fctx.request.post('/api/auth/login', { data: { email: 'founder@example.local', password: process.env.SEED_ADMIN_PASSWORD }, headers: { origin: baseURL! } });
  expect(login.ok()).toBeTruthy();
  const f = await fctx.newPage();
  await f.goto('/platform/restaurants');
  await f.getByRole('button', { name: 'Invite to a trial' }).click();
  await f.getByLabel("Owner's email").fill(email);
  await f.getByRole('button', { name: 'Make the link' }).click();
  const link = await f.getByLabel('Invitation link').inputValue();
  expect(link).toContain('/app/signup?invite=');
  await expect(f.getByRole('link', { name: 'Send on WhatsApp' })).toHaveAttribute('href', new RegExp(`^https://wa\\.me/\\?text=.*${encodeURIComponent(link).slice(-20)}`));
  await fctx.close();

  // In Urdu too, on a phone: nothing may push the form out of sight.
  const uctx = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 } });
  await setLang(uctx, baseURL!, 'ur');
  const u = await uctx.newPage();
  await u.goto(link);
  await expect(u.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(u.locator('input[name="restaurant"]')).toBeInViewport();
  expect(await u.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await uctx.close();

  await p.goto(link);
  await p.getByLabel('Restaurant or café name').fill('E2E Chai Adda');
  await p.getByLabel('Branch', { exact: true }).fill('Johar Town');
  await p.getByLabel('Tables').fill('3');
  await p.getByLabel('Your name').fill('Sana');
  await p.getByLabel('Mobile number').fill('0300 1234567');
  await p.getByLabel('Email').fill('someone-else@example.test');
  await p.getByLabel('Password', { exact: true }).fill('chai-adda-2026');
  await p.getByLabel('Password again').fill('chai-adda-2026');
  await p.getByRole('checkbox').check();
  await p.getByRole('button', { name: 'Start free trial' }).click();
  await expect(p.getByText('This invitation is for a different email address')).toBeVisible();
  await p.getByLabel('Email').fill(email);
  await p.getByRole('button', { name: 'Start free trial' }).click();
  await p.waitForURL(/\/admin\/start$/);
  await expect(p.getByRole('heading', { name: 'Getting started: E2E Chai Adda' })).toBeVisible();
  await expect(p.getByText('3 tables ready.')).toBeVisible();

  // First the look (D-92): one tap on a style, their own words, and the preview follows before anything is saved.
  await p.getByRole('link', { name: 'Choose my look' }).click();
  const preview = p.frameLocator('iframe');
  await expect(preview.getByText('Classic beef burger').first()).toBeVisible();
  await expect(p.getByText('These are example dishes')).toBeVisible();
  const coffee = 'rgb(111, 68, 39)';
  const bar = preview.getByRole('button', { name: 'Call waiter' });
  await expect(bar).not.toHaveCSS('background-color', coffee);
  await p.getByRole('button', { name: 'Coffee house' }).click();
  await p.getByLabel('Big line (English)').fill('Chai first, questions later');
  await expect(preview.getByText('Chai first, questions later')).toBeVisible();
  await expect(bar).toHaveCSS('background-color', coffee);
  await expect(p.getByText('Not saved yet')).toBeVisible();
  await p.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(p.getByText('Everything is saved.')).toBeVisible();
  await p.getByRole('link', { name: 'Back to Getting started' }).click();
  await expect(p.getByText('Your own look is set.')).toBeVisible();

  // The owner adds one dish and publishes (the screens for this are covered elsewhere).
  const [, org, branch] = /\/app\/([^/]+)\/([^/]+)\//.exec(p.url())!;
  const api = (op: string, data: unknown) =>
    p.request
      .post(`/api/staff/${org}/${branch}/${op}`, { data, headers: { origin: baseURL! } })
      .then(async (r) => ((await r.json()) as { data: { id?: string } }).data);
  const cat = await api('menu.saveCategory', { nameEn: 'Chai' });
  await api('menu.saveItem', { categoryId: cat.id, nameEn: 'E2E Doodh Patti', basePricePaisa: 15_000 });
  await api('menu.publish', {});
  await p.reload();
  await p.getByRole('button', { name: 'Go live' }).click();
  await expect(p.getByText('Guests can scan and order now.')).toBeVisible();

  // A guest at table 1 orders from their phone.
  const href = await p.getByRole('link', { name: /Open table 1 as a guest/ }).getAttribute('href');
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const g = await phone.newPage();
  await g.goto(href!);
  await expect(g.getByText('Chai first, questions later')).toBeVisible();
  await expect(g.getByRole('button', { name: 'Call waiter' })).toHaveCSS('background-color', coffee);
  await addItem(g, 'E2E Doodh Patti');
  await g.getByRole('button', { name: /View cart/ }).click();
  await g.getByRole('button', { name: 'Place order' }).click();
  await expect(g.getByText(/Order \d+ (received|sent)|waiting/i).first()).toBeVisible();
  // From now on the phone looks every 4 s, not every 15 s: the waiter's yes must not take a quarter of a minute to show.
  for (let i = 0; i < 2; i++) await g.waitForRequest(/\/state$/, { timeout: 6000 });
  await p.reload();
  await expect(p.getByText('Your first order came through.')).toBeVisible();
  await expect(p.getByText('4 of 4 needed steps done')).toBeVisible();
  expect(errors).toEqual([]);
  await phone.close();
  await ctx.close();
});

test('a restaurant in London signs up, sells and is paid in pounds', async ({ browser, baseURL }) => {
  const errors: string[] = [];
  const email = `london-${Date.now()}@example.test`;
  const fctx = await browser.newContext({ baseURL });
  const login = await fctx.request.post('/api/auth/login', { data: { email: 'founder@example.local', password: process.env.SEED_ADMIN_PASSWORD }, headers: { origin: baseURL! } });
  expect(login.ok()).toBeTruthy();
  const f = await fctx.newPage();
  await f.goto('/platform/restaurants');
  await f.getByRole('button', { name: 'Invite to a trial' }).click();
  await f.getByLabel("Owner's email").fill(email);
  await f.getByRole('button', { name: 'Make the link' }).click();
  const link = await f.getByLabel('Invitation link').inputValue();

  // The form starts with the country the owner's own computer is set to.
  const ctx = await browser.newContext({ baseURL, viewport: { width: 1280, height: 900 }, timezoneId: 'Europe/London' });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(link);
  await expect(p.getByLabel('Country')).toHaveValue('GB');
  await expect(p.getByLabel('Time zone')).toHaveCount(0);
  await p.getByLabel('Country').selectOption('AU');
  await p.getByLabel('Time zone').selectOption('Australia/Perth');
  await p.getByLabel('Country').selectOption('GB');
  await p.getByLabel('Restaurant or café name').fill('E2E Burger Yard');
  await p.getByLabel('Branch', { exact: true }).fill('Shoreditch');
  await p.getByLabel('Tables').fill('2');
  await p.getByLabel('Your name').fill('Alex');
  await p.getByLabel('Mobile number').fill('07700 900123');
  await p.getByLabel('Email').fill(email);
  await p.getByLabel('Password', { exact: true }).fill('burger-yard-2027');
  await p.getByLabel('Password again').fill('burger-yard-2027');
  await p.getByRole('checkbox').check();
  await p.getByRole('button', { name: 'Start free trial' }).click();
  await p.waitForURL(/\/admin\/start$/);
  const [, org, branch] = /\/app\/([^/]+)\/([^/]+)\//.exec(p.url())!;
  const api = (op: string, data: unknown) =>
    p.request.post(`/api/staff/${org}/${branch}/${op}`, { data, headers: { origin: baseURL! } }).then(async (r) => ((await r.json()) as { data: { id?: string } }).data);
  const cat = await api('menu.saveCategory', { nameEn: 'Burgers' });
  await api('menu.saveItem', { categoryId: cat.id, nameEn: 'E2E Cheeseburger', basePricePaisa: 890 });
  await api('menu.publish', {});
  await p.reload();
  const href = await p.getByRole('link', { name: /Open table 1 as a guest/ }).getAttribute('href');
  await p.getByRole('button', { name: 'Go live' }).click();
  await expect(p.getByText('Guests can scan and order now.')).toBeVisible();

  // Two burgers on a guest's phone: £17.80, to the penny.
  const phone = await browser.newContext({ viewport: SIZES.phone, isMobile: true, hasTouch: true, timezoneId: 'Europe/London' });
  const g = await phone.newPage();
  g.on('pageerror', (e) => errors.push(e.message));
  await g.goto(href!);
  await expect(g.getByRole('button', { name: /^E2E Cheeseburger/ })).toContainText('£8.90');
  await addItem(g, 'E2E Cheeseburger');
  await addItem(g, 'E2E Cheeseburger');
  await g.getByRole('button', { name: /View cart/ }).click();
  await expect(g.getByText('£17.80').first()).toBeVisible();
  await g.getByRole('button', { name: 'Place order' }).click();
  await expect(g.getByText(/Order \d+ (received|sent)|waiting/i).first()).toBeVisible();
  expect(await g.locator('body').innerText()).not.toMatch(/\bRs\b|PKR/);

  // The cashier makes the bill and takes a £20 note.
  await p.goto(`/app/${org}/${branch}/waiter`);
  await p.getByRole('tab', { name: /Approve/ }).click();
  await p.getByRole('button', { name: 'Approve' }).click();
  await expect(g.getByText('Sent to kitchen').first()).toBeVisible();
  await p.goto(`/app/${org}/${branch}/cashier`);
  await p.getByRole('button', { name: /^1\b/ }).click();
  await p.getByRole('button', { name: 'Make bill' }).click();
  await p.getByRole('button', { name: 'Issue bill' }).click();
  await p.getByLabel('Cash given').fill('20');
  await expect(p.getByText('£2.20').first()).toBeVisible();
  await p.getByRole('button', { name: 'Record payment' }).click();
  await expect(p.getByText('Payment recorded')).toBeVisible();
  expect(await p.locator('body').innerText()).not.toMatch(/\bRs\b|PKR/);

  // The founder sees the country, and that it is fixed now.
  await f.goto('/platform/restaurants');
  await expect(f.getByRole('row', { name: /E2E Burger Yard/ })).toContainText('United Kingdom');
  await f.getByRole('link', { name: 'E2E Burger Yard' }).click();
  await expect(f.getByText(/already has orders/i)).toBeVisible();
  expect(errors).toEqual([]);
  for (const c of [phone, ctx, fctx]) await c.close();
});

test('the kitchen keeps working when the internet drops, and catches up when it is back', async ({
  browser,
  baseURL,
}) => {
  const w = await staff(browser, baseURL!, 'gulberg.waiter1', 'phone');
  const m = await staff(browser, baseURL!, 'gulberg.manager');
  const k = await staff(browser, baseURL!, 'gulberg.kitchen', 'tablet');
  const api = '/api/staff/demo-cafe/gulberg';
  const menu = (await (await w.ctx.request.get(`${api}/menu.current`)).json()) as {
    data: { menu: { items: { id: string; nameEn: string; pricePaisa: number }[] } };
  };
  const tables = (await (await m.ctx.request.get(`${api}/tables.list`)).json()) as {
    data: { tables: { id: string; label: string }[] };
  };
  const dish = menu.data.menu.items.find((i) => i.nameEn === 'Chicken Biryani')!;
  const table = tables.data.tables.find((t) => t.label === 'R4')!;
  const made = await w.ctx.request.post(`${api}/order.create`, {
    data: {
      tableId: table.id,
      idempotencyKey: `offline-${Date.now()}`,
      lines: [{ itemId: dish.id, quantity: 1, optionIds: [], seenUnitPaisa: dish.pricePaisa, note: null }],
      note: null,
    },
    headers: { origin: baseURL! },
  });
  expect(made.ok(), `order.create ${made.status()} ${await made.text()}`).toBeTruthy();

  await k.page.goto('/app/demo-cafe/gulberg/kitchen');
  const ticket = k.page.getByRole('article', { name: /Table R4$/ }).filter({ hasText: 'Chicken Biryani' });
  await expect(ticket.getByRole('button', { name: 'Accept' })).toBeVisible();

  // The kitchen's internet drops: the screen keeps what it had and the action waits on the tablet.
  await k.ctx.setOffline(true);
  await ticket.getByRole('button', { name: 'Accept' }).click();
  await expect(
    k.page.getByText('Saved on this device; it will be sent when the connection is back.').first(),
  ).toBeVisible();
  await expect(
    k.page.getByText(/No internet\. This screen shows what it had\. 1 action saved on this device/),
  ).toBeVisible();
  await expect(ticket).toBeVisible();

  // Back online: it is sent by itself, and the ticket moves on.
  await k.ctx.setOffline(false);
  await expect(ticket.getByRole('button', { name: 'Start', exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(k.page.getByText(/No internet|Back online/)).toHaveCount(0, { timeout: 30_000 });
});

test('guests get the Wi-Fi, a sign-up code and games; the owner sees team, guests and food safety', async ({
  browser,
  baseURL,
}) => {
  const g = await guest(browser, baseURL!, 'gulberg', '7');
  await addItem(g.page, 'Doodh Patti');
  await g.page.getByRole('button', { name: /View cart/ }).click();
  await g.page.getByRole('dialog').getByRole('button', { name: 'Place order' }).click();
  // The Wi-Fi password is for guests a waiter has seen, not for everyone with a photo of the QR code (D-90).
  await expect(g.page.getByText('Waiting for staff').first()).toBeVisible();
  await expect(g.page.getByText('Demo-Gulberg-Guest')).toHaveCount(0);
  await approve(browser, baseURL!, '7', 'Doodh Patti');
  await expect(g.page.getByText('Demo-Gulberg-Guest')).toBeVisible();
  await g.page.getByRole('button', { name: 'Get my code' }).click();
  await g.page.getByRole('textbox', { name: 'Your name' }).fill('E2E Guest');
  await g.page.getByRole('textbox', { name: 'Mobile number' }).fill(`0300${String(Date.now()).slice(-7)}`);
  await g.page.getByRole('textbox', { name: 'Email' }).fill('e2e@example.com');
  await g.page.getByLabel('Birthday').fill('1990-05-17');
  await g.page.getByRole('checkbox').check();
  await g.page.getByRole('button', { name: 'Get my code' }).click();
  await expect(g.page.getByText('Your code')).toBeVisible();
  await g.page.getByRole('button', { name: 'Play a game' }).click();
  await g.page.getByRole('button', { name: 'Card 1', exact: true }).click();
  await expect(g.page.getByText(/0 moves|1 move/)).toBeVisible();
  noErrors(g);

  const o = await staff(browser, baseURL!, 'owner');
  await o.page.goto('/app/demo-cafe/gulberg/office/team');
  await o.page.getByRole('tab', { name: 'Salaries' }).click();
  await expect(o.page.getByRole('cell', { name: /Sana|Ali|Bilal|Ahmed/ }).first()).toBeVisible();
  await o.page.goto('/app/demo-cafe/gulberg/office/guests');
  await expect(o.page.getByText('Ayesha Khan').first()).toBeVisible();
  await o.page.goto('/app/demo-cafe/gulberg/safety');
  await o.page.getByRole('tab', { name: 'Record' }).click();
  await expect(o.page.getByText(/food safety record/)).toBeVisible();
  noErrors(o);
});

/** RFC 6238, as an authenticator app computes it (the server's own copy is server-only). */
function totp(secret: string, stepsAhead = 0): string {
  const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const bits = [...secret].map((c) => B32.indexOf(c).toString(2).padStart(5, '0')).join('');
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + stepsAhead));
  const h = createHmac('sha1', key).update(counter).digest();
  const o = h[h.length - 1] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

test('two-step login: turned on with a code, asked for after the password, reset by the owner', async ({ browser, baseURL }) => {
  const z = await staff(browser, baseURL!, 'dha.waiter2');
  const origin = { origin: baseURL! };
  const api = (op: string) => `/api/staff/demo-cafe/dha/${op}`;
  try {
    const start = await z.ctx.request.post(api('me.twoStepStart'), { data: {}, headers: origin });
    expect(start.ok()).toBeTruthy();
    const { secret } = (await start.json()).data as { secret: string };
    const on = await z.ctx.request.post(api('me.twoStepConfirm'), { data: { code: totp(secret) }, headers: origin });
    expect(on.ok(), await on.text()).toBeTruthy();

    // A new login: the password alone is not enough.
    await z.ctx.request.post('/api/auth/logout', { headers: origin });
    const login = await z.ctx.request.post('/api/auth/login', { data: { org: 'demo-cafe', username: 'dha.waiter2', password: demoPassword }, headers: origin });
    expect((await login.json()).data.code).toBe(true);
    expect((await z.ctx.request.get(api('me.branch'))).status()).toBe(401);
    await z.page.goto('/app/demo-cafe/dha/waiter');
    await expect(z.page).toHaveURL(/\/app\/login/);
    await z.page.getByLabel('6-digit code').fill('000000');
    await z.page.getByRole('button', { name: 'Continue' }).click();
    await expect(z.page.getByText(/That code is not right/)).toBeVisible();
    await z.page.getByLabel('6-digit code').fill(totp(secret, 1));
    await z.page.getByRole('button', { name: 'Continue' }).click();
    await expect(z.page).not.toHaveURL(/\/app\/login/);
    expect((await z.ctx.request.get(api('me.branch'))).ok()).toBeTruthy();
  } finally {
    // Whatever happened, the demo waiter is left with a password-only login for the other tests.
    const o = await staff(browser, baseURL!, 'owner');
    const list = (await (await o.ctx.request.get('/api/staff/demo-cafe/dha/staff.list')).json()).data as { username: string | null; membershipId: string; twoStep: boolean }[];
    const m = list.find((p) => p.username === 'dha.waiter2');
    if (m?.twoStep) await o.ctx.request.post('/api/staff/demo-cafe/dha/staff.resetTwoStep', { data: { membershipId: m.membershipId }, headers: { origin: baseURL! } });
    await o.ctx.close();
  }
});
