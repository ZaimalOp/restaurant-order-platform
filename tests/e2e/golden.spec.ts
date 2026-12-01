import { expect, test } from '@playwright/test';

import { addItem, guest, noErrors, staff } from './helpers';

/**
 * Golden path (§21.2): guest scans → orders → waiter approves → kitchen cooks → waiter serves → guest calls
 * → waiter completes → guest orders more → asks for the bill → cashier issues → guest claims QR payment →
 * cashier verifies → visit closes → table free → analytics updated. Four people, four separate browsers.
 */
test('one table, from scan to paid', async ({ browser, baseURL }) => {
  const base = baseURL!;
  const table = '5';
  const g = await guest(browser, base, 'gulberg', table);
  const kitchen = await staff(browser, base, 'gulberg.kitchen', 'tablet');
  const waiter = await staff(browser, base, 'gulberg.waiter1', 'phone');
  const cashier = await staff(browser, base, 'gulberg.cashier', 'desktop');
  const owner = await staff(browser, base, 'owner', 'desktop');

  await owner.page.goto('/app/demo-cafe/gulberg/reports');
  const ordersTile = owner.page
    .getByText('Orders', { exact: true })
    .first()
    .locator('xpath=ancestor::*[contains(@class,"rounded-2xl")][1]')
    .locator('p')
    .nth(1);
  await expect(ordersTile).toBeVisible();
  const before = Number(await ordersTile.innerText());

  await Promise.all([
    kitchen.page.goto('/app/demo-cafe/gulberg/kitchen'),
    waiter.page.goto('/app/demo-cafe/gulberg/waiter'),
    cashier.page.goto('/app/demo-cafe/gulberg/cashier'),
  ]);
  await expect(kitchen.page.getByText('Live', { exact: true }).first()).toBeVisible();

  // Guest orders; nothing reaches the kitchen until staff approve.
  await addItem(g.page, 'Karak Chai');
  await addItem(g.page, 'Chicken Biryani');
  await g.page.getByRole('button', { name: /View cart/ }).click();
  await expect(g.page.getByText('A waiter will confirm your first order.')).toBeVisible();
  await g.page.getByRole('button', { name: 'Place order' }).click();
  await expect(g.page.getByText(/Order \d+ received/)).toBeVisible();
  await expect(g.page.getByText('Waiting for staff').first()).toBeVisible();
  await expect(kitchen.page.getByRole('article')).toHaveCount(0);

  // Waiter approves.
  await waiter.page.getByRole('tab', { name: /Approve/ }).click();
  await expect(waiter.page.getByText(`Table ${table}`, { exact: true })).toBeVisible();
  await waiter.page.getByRole('button', { name: 'Approve' }).click();
  await expect(g.page.getByText('Sent to kitchen').first()).toBeVisible();

  // Two stations get one ticket each: kitchen (biryani) and beverages (chai).
  const tickets = kitchen.page.getByRole('article', { name: new RegExp(`Table ${table}$`) });
  await expect(tickets).toHaveCount(2);
  for (let i = 0; i < 2; i++) await kitchen.page.getByRole('button', { name: 'Accept', exact: true }).first().click();
  await expect(g.page.getByText('Accepted').first()).toBeVisible();
  for (let i = 0; i < 2; i++) await kitchen.page.getByRole('button', { name: 'Start', exact: true }).first().click();
  await expect(g.page.getByText('Preparing').first()).toBeVisible();
  await kitchen.page.getByRole('button', { name: 'Ready', exact: true }).first().click();
  await expect(kitchen.page.getByRole('button', { name: 'Ready', exact: true })).toHaveCount(1);
  // One station is done: the order is not ready yet.
  await expect(g.page.getByText('Preparing').first()).toBeVisible();
  await kitchen.page.getByRole('button', { name: 'Ready', exact: true }).first().click();
  await expect(g.page.getByText('Ready').first()).toBeVisible();

  // Waiter serves.
  await waiter.page.getByRole('tab', { name: /To serve/ }).click();
  await waiter.page.getByRole('button', { name: 'Served' }).click();
  await expect(g.page.getByText('Served').first()).toBeVisible();

  // Guest calls a waiter; the waiter goes and completes it.
  await g.page.getByRole('button', { name: 'Call waiter' }).click();
  await g.page.getByRole('dialog').getByRole('button', { name: /Water/ }).click();
  await g.page.keyboard.press('Escape');
  await waiter.page.getByRole('tab', { name: /Tasks/ }).click();
  await expect(waiter.page.getByText('Water', { exact: true })).toBeVisible();
  await waiter.page.getByRole('button', { name: "I'll go" }).click();
  await expect(g.page.getByRole('button', { name: 'On the way' })).toBeVisible();
  await waiter.page.getByRole('button', { name: 'Done' }).click();
  await expect(g.page.getByRole('button', { name: 'Call waiter' })).toBeVisible();

  // A second order needs no approval.
  await g.page.getByRole('button', { name: 'Menu', exact: true }).click();
  await addItem(g.page, 'Doodh Patti');
  await g.page.getByRole('button', { name: /View cart/ }).click();
  await g.page.getByRole('button', { name: 'Place order' }).click();
  await expect(g.page.getByText(/Order \d+ received/)).toBeVisible();
  await kitchen.page.getByRole('button', { name: 'Accept', exact: true }).click();
  await kitchen.page.getByRole('button', { name: 'Start', exact: true }).click();
  await kitchen.page.getByRole('button', { name: 'Ready', exact: true }).click();
  await waiter.page.getByRole('tab', { name: /To serve/ }).click();
  await waiter.page.getByRole('button', { name: 'Served' }).click();

  // Bill: 240 + 850 + 280 = 1370 (less in deal hours), 5% service charge, cash tax 16% added on top: 1370 × 1.21 = Rs 1,658.
  await g.page.getByRole('button', { name: 'Bill', exact: true }).click();
  // The guest says how they will pay (D-67), then asks.
  await g.page.getByRole('radio', { name: /^Cash/ }).check({ force: true });
  await g.page.getByRole('button', { name: 'Ask for the bill' }).click();
  await expect(cashier.page.getByText('Wants the bill')).toBeVisible();
  await cashier.page
    .getByRole('button', { name: new RegExp(`^${table}\\b`) })
    .first()
    .click();
  await cashier.page.getByRole('button', { name: 'Make bill' }).click();
  await cashier.page.getByRole('button', { name: 'Issue bill' }).click();
  await expect(g.page.getByText('Order summary — not a tax invoice').first()).toBeVisible();
  // Timed deals (late-night chai) can lower line prices, so the expected total comes from the lines shown.
  const lines = await g.page.getByRole('listitem').filter({ hasText: /\d+×/ }).allInnerTexts();
  const sub = lines.reduce((n, t) => n + Number(/Rs\s*([\d,]+)\s*$/.exec(t.trim())?.[1].replace(/,/g, '') ?? NaN), 0);
  expect(sub).toBeGreaterThan(1000);
  await expect(g.page.getByText(`Rs ${sub.toLocaleString('en-US')}`).first()).toBeVisible();
  await expect(g.page.getByText(`Rs ${Math.round(sub * 1.21).toLocaleString('en-US')}`).first()).toBeVisible();

  // Guest says paid: that alone never marks the bill paid.
  await g.page
    .getByRole('radio', { name: /Our payment QR/ })
    .or(g.page.getByRole('button', { name: /Our payment QR/ }))
    .first()
    .click();
  await g.page.getByLabel('Last 4 digits of the transaction ID').fill('4821');
  await g.page.getByRole('button', { name: "I've paid" }).click();
  await expect(g.page.getByText('Waiting for the cashier to confirm')).toBeVisible();
  await expect(g.page.getByText('Thank you!')).toHaveCount(0);

  // Cashier checks the account and verifies.
  await expect(cashier.page.getByRole('button', { name: /says paid/ })).toBeVisible();
  await cashier.page.getByRole('button', { name: 'Verify' }).first().click();
  await cashier.page.getByRole('dialog').getByRole('button', { name: 'Verify' }).click();
  await expect(g.page.getByText('Thank you!')).toBeVisible();

  // Table closes and is free again.
  await cashier.page.getByRole('button', { name: 'Close table' }).click();
  await expect(cashier.page.getByText('Table is free')).toBeVisible();
  await expect(g.page.getByText('How was it?')).toBeVisible();

  // Analytics: two more orders today.
  await expect(async () => {
    await owner.page.reload();
    expect(Number(await ordersTile.innerText())).toBe(before + 2);
  }).toPass({ timeout: 30_000 });

  noErrors(g, kitchen, waiter, cashier, owner);
});
