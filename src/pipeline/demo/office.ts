import 'server-only';
import { randomUUID } from 'node:crypto';

import { hashSecret } from '@/core/auth/passwords';
import { rawSql } from '@/core/db';
import type { BranchContext } from '@/core/tenant';
import { addDays, businessDate, businessDayStart, clock } from '@/core/time';
import {
  addExpense,
  expenseCategoryList,
  postDueRecurring,
  saveExpenseCategory,
  saveRecurring,
} from '@/modules/expenses';
import { monthRange, prevMonth } from '@/modules/expenses/client';
import { addSupplierPayment, listSuppliers, saveStockItem, saveSupplier, stockOverview } from '@/modules/inventory';
import { branchStaff } from '@/modules/identity';
import { addAdvance, setPayRate } from '@/modules/people';
import { checklists, units } from '@/modules/safety';
import { assertDemo } from '../context';

/** Demo café suppliers (D-68). No phone numbers: a WhatsApp link must never reach a real stranger. */
const SUPPLIERS: { name: string; items: string[] }[] = [
  { name: 'Bilal Poultry', items: ['Chicken thigh', 'Eggs'] },
  { name: 'Al-Madina Meat Shop', items: ['Beef mince', 'Mutton'] },
  { name: 'Fresh Bake House', items: ['Burger bun'] },
  { name: 'Sabzi Mandi Traders', items: ['Potatoes', 'Vegetables', 'Fresh fruit'] },
  { name: 'Gawala Dairy', items: ['Milk', 'Yogurt', 'Cream', 'Butter', 'Paneer', 'Desi ghee'] },
  {
    name: 'Shaheen Wholesale',
    items: [
      'Tea leaves',
      'Mango pulp',
      'Basmati rice',
      'Flour',
      'Cooking oil',
      'Sugar',
      'Pasta',
      'Lentils and chana',
      'Coffee beans',
      'Chocolate',
      'Mozzarella',
    ],
  },
];

/** Share of the month's spending per category, and which ones repeat by themselves (rent, salaries, internet). */
const SPEND: {
  key: string;
  share: number;
  monthlyDay?: number;
  times: number;
  payee?: string;
  way: 'cash' | 'bank' | 'wallet';
}[] = [
  { key: 'rent', share: 0.26, monthlyDay: 1, times: 1, payee: 'Landlord', way: 'bank' },
  { key: 'salaries', share: 0.4, monthlyDay: 1, times: 1, payee: 'Staff payroll', way: 'bank' },
  { key: 'internet', share: 0.01, monthlyDay: 10, times: 1, payee: 'Internet provider', way: 'bank' },
  { key: 'electricity', share: 0.12, times: 1, payee: 'Electricity bill', way: 'bank' },
  { key: 'gas', share: 0.03, times: 1, payee: 'Gas bill', way: 'bank' },
  { key: 'fuel', share: 0.06, times: 4, payee: 'Petrol pump', way: 'cash' },
  { key: 'cleaning', share: 0.02, times: 2, way: 'cash' },
  { key: 'repairs', share: 0.04, times: 2, payee: 'AC technician', way: 'cash' },
  { key: 'marketing', share: 0.04, times: 1, payee: 'Social media ads', way: 'wallet' },
  { key: 'delivery', share: 0.02, times: 4, payee: 'Loader rickshaw', way: 'cash' },
];

const rupees = (paisa: number, step = 500) => Math.max(step, Math.round(paisa / (step * 100)) * step) * 100;

/**
 * The back office of the demo café (D-68), so the owner's pages tell a believable story in a pitch: past stock use
 * from the recipes, deliveries from named suppliers with some on credit, waste, weekly counts, monthly bills and
 * day-to-day expenses scaled to the branch's own sales. Demo only: it refuses any other restaurant.
 */
export async function seedBackOffice(ctx: BranchContext): Promise<void> {
  assertDemo(ctx);
  const sql = rawSql();
  const o = ctx.orgId;
  const b = ctx.branchId;
  const today = businessDate(clock.now(), ctx.branch.businessDayStartsAt, ctx.branch.timezone);
  let seed = parseInt(b.slice(0, 8), 16) || 7;
  const rand = () => (seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648) / 2_147_483_648;
  const noon = (date: string, hour = 12) =>
    new Date(businessDayStart(date, ctx.branch.businessDayStartsAt, ctx.branch.timezone).getTime() + hour * 3_600_000);

  // 1. Past orders used ingredients, from the recipes, at today's costs.
  await sql`
    insert into stock_moves (org_id, branch_id, stock_item_id, kind, quantity, cost_paisa, order_id, created_at)
    select o.org_id, o.branch_id, r.stock_item_id, 'sale', -sum(r.quantity * oi.quantity)::int, round(sum(r.quantity * oi.quantity) * min(si.cost_per_1000_paisa) / 1000.0)::bigint, o.id, o.submitted_at
    from orders o
    join order_items oi on oi.org_id = o.org_id and oi.order_id = o.id and oi.status = 'active'
    join recipe_lines r on r.org_id = o.org_id and r.menu_item_id = oi.menu_item_id and r.variant_id is null
    join stock_items si on si.org_id = r.org_id and si.id = r.stock_item_id
    where o.org_id = ${o} and o.branch_id = ${b} and o.status = 'SERVED' and not o.is_wastage
      and not exists (select 1 from stock_moves m where m.org_id = o.org_id and m.order_id = o.id)
    group by o.org_id, o.branch_id, r.stock_item_id, o.id, o.submitted_at
    on conflict do nothing`;
  // The opening count happened before the history began, so it never shows as "found" stock in a recent period.
  await sql`update stock_moves set created_at = now() - interval '40 days' where org_id = ${o} and branch_id = ${b} and kind = 'count' and note = 'Opening count'`;

  // 2. Suppliers (shared by the branches), each item's usual supplier and an order-up-to level.
  const known = new Map((await listSuppliers(ctx)).map((s) => [s.name, s.id]));
  for (const s of SUPPLIERS) if (!known.has(s.name)) known.set(s.name, (await saveSupplier(ctx, { name: s.name })).id);
  const stock = (await stockOverview(ctx)).items;
  const supplierOf = new Map(SUPPLIERS.flatMap((s) => s.items.map((i) => [i, known.get(s.name)!] as const)));
  for (const i of stock)
    await saveStockItem(ctx, {
      id: i.id,
      nameEn: i.nameEn,
      nameUr: i.nameUr,
      unit: i.unit,
      costPer1000Paisa: i.costPer1000Paisa,
      lowAt: i.lowAt,
      parLevel: i.lowAt * 3,
      supplierId: supplierOf.get(i.nameEn) ?? null,
    });

  // 3. Deliveries every few days, sized to what the kitchen used; some paid on the spot, some on credit.
  const used = await sql<{ id: string; qty: number }[]>`
    select stock_item_id as id, -sum(quantity)::int as qty from stock_moves where org_id = ${o} and branch_id = ${b} and kind = 'sale' group by 1`;
  const perDay = new Map(used.map((u) => [u.id, u.qty / 30]));
  const purchases: Record<string, unknown>[] = [];
  const moves: Record<string, unknown>[] = [];
  const credit = new Map<string, number>();
  let billNo = 4100 + Math.floor(rand() * 300);
  for (const s of SUPPLIERS) {
    const supplierId = known.get(s.name)!;
    const items = stock.filter((i) => s.items.includes(i.nameEn));
    const every = s.name === 'Gawala Dairy' || s.name === 'Bilal Poultry' ? 2 : s.name === 'Shaheen Wholesale' ? 7 : 4;
    for (let d = 30 - Math.floor(rand() * every); d >= 1; d -= every) {
      const date = addDays(today, -d);
      const at = noon(date, 2 + rand() * 3);
      const id = randomUUID();
      let total = 0;
      for (const i of items) {
        const qty = Math.max(
          i.unit === 'pc' ? 10 : 500,
          Math.round(
            ((perDay.get(i.id) ?? i.lowAt / 10) * every * (1 + rand() * 0.15)) / (i.unit === 'pc' ? 10 : 500),
          ) * (i.unit === 'pc' ? 10 : 500),
        );
        const cost = Math.round((((qty * i.costPer1000Paisa) / 1000) * (0.97 + rand() * 0.06)) / 100) * 100;
        total += cost;
        moves.push({
          org_id: o,
          branch_id: b,
          stock_item_id: i.id,
          kind: 'receive',
          quantity: qty,
          cost_paisa: cost,
          purchase_id: id,
          note: `Bill ${billNo}`,
          created_at: at,
        });
      }
      const onCredit = rand() < 0.45;
      const paid = onCredit ? (rand() < 0.5 ? 0 : Math.round(total / 2 / 100) * 100) : total;
      if (total - paid > 0) credit.set(supplierId, (credit.get(supplierId) ?? 0) + total - paid);
      purchases.push({
        id,
        org_id: o,
        branch_id: b,
        supplier_id: supplierId,
        bill_no: String(billNo++),
        purchased_on: date,
        total_paisa: total,
        paid_paisa: paid,
        pay_way: paid ? 'cash' : null,
        idempotency_key: `demo-${id}`,
        created_at: at,
      });
    }
  }
  if (purchases.length) await sql`insert into stock_purchases ${sql(purchases as never)}`;
  for (let k = 0; k < moves.length; k += 400)
    await sql`insert into stock_moves ${sql(moves.slice(k, k + 400) as never)}`;
  // Most credit is paid off weekly; a week or so stays owed, as in any real kitchen.
  for (const [supplierId, owed] of credit) {
    const pay = Math.round((owed * (0.6 + rand() * 0.25)) / 100_000) * 100_000;
    if (pay > 0)
      await addSupplierPayment(ctx, {
        supplierId,
        amountPaisa: pay,
        paidOn: addDays(today, -3 - Math.floor(rand() * 4)),
        payWay: rand() < 0.5 ? 'bank' : 'cash',
        note: 'Weekly settlement',
        idempotencyKey: `demo-pay-${b}-${supplierId}`,
      });
  }

  // 4. Waste with reasons, and a weekly count that finds a little missing.
  const extra: Record<string, unknown>[] = [];
  const reasons = ['expired', 'spoiled', 'damaged', 'overcooked', 'staff_meal'] as const;
  for (let n = 0; n < 9; n++) {
    const i = stock[Math.floor(rand() * stock.length)];
    const qty = i.unit === 'pc' ? 2 + Math.floor(rand() * 6) : Math.round((200 + rand() * 1200) / 50) * 50;
    extra.push({
      org_id: o,
      branch_id: b,
      stock_item_id: i.id,
      kind: 'waste',
      quantity: -qty,
      cost_paisa: Math.round((qty * i.costPer1000Paisa) / 1000),
      reason: reasons[n % reasons.length],
      note: null,
      created_at: noon(addDays(today, -1 - Math.floor(rand() * 28)), 10 + rand() * 10),
    });
  }
  for (const d of [27, 20, 13, 6]) {
    for (const i of stock) {
      if (rand() < 0.5) continue;
      const qty = Math.max(1, Math.round((perDay.get(i.id) ?? 50) * (0.04 + rand() * 0.08)));
      extra.push({
        org_id: o,
        branch_id: b,
        stock_item_id: i.id,
        kind: 'count',
        quantity: -qty,
        cost_paisa: Math.round((qty * i.costPer1000Paisa) / 1000),
        reason: null,
        note: 'Weekly count',
        created_at: noon(addDays(today, -d), 23),
      });
    }
  }
  if (extra.length) await sql`insert into stock_moves ${sql(extra as never)}`;

  // 5. Expenses scaled to this branch's sales: monthly bills post themselves; the rest are spread over two months.
  const [{ sales, food }] = await sql<{ sales: string; food: string }[]>`
    select (select coalesce(sum(total_paisa - tax_paisa), 0) from bills where org_id = ${o} and branch_id = ${b} and status = 'PAID' and business_date > ${addDays(today, -30)}::date) as sales,
           (select coalesce(sum(case when kind in ('sale', 'waste', 'count') then cost_paisa else 0 end), 0) from stock_moves where org_id = ${o} and branch_id = ${b} and created_at > now() - interval '30 days' and kind <> 'receive') as food`;
  const month = Math.max(Number(sales) * 0.84 - Number(food), Number(sales) * 0.3);
  const categories = await expenseCategoryList(ctx);
  const cat = new Map(categories.map((c) => [c.presetKey ?? '', c]));
  const start = monthRange(prevMonth(prevMonth(today.slice(0, 7)))).from;
  for (const s of SPEND) {
    const c = cat.get(s.key);
    if (!c) continue;
    const amount = rupees((month * s.share) / s.times, s.share >= 0.1 ? 5000 : 500);
    if (['rent', 'salaries', 'electricity', 'repairs', 'marketing'].includes(s.key) && !c.budgetPaisa)
      await saveExpenseCategory(ctx, {
        id: c.id,
        nameEn: c.nameEn,
        nameUr: c.nameUr,
        budgetPaisa: rupees(month * s.share * (s.key === 'repairs' ? 0.9 : 1.08), 5000),
      });
    if (s.monthlyDay) {
      await saveRecurring(ctx, {
        categoryId: c.id,
        amountPaisa: amount,
        dayOfMonth: s.monthlyDay,
        payWay: s.way,
        payee: s.payee ?? null,
        startsOn: start,
        active: true,
      });
      continue;
    }
    for (let m = 0; m < 2; m++) {
      for (let n = 0; n < s.times; n++) {
        const day = addDays(today, -(m * 30 + 2 + Math.floor(((n + rand() * 0.8) * 28) / s.times)));
        await addExpense(ctx, {
          categoryId: c.id,
          amountPaisa: rupees(amount * (0.85 + rand() * 0.3), 100),
          spentOn: day,
          payWay: s.way,
          payee: s.payee ?? null,
          idempotencyKey: `demo-${b}-${s.key}-${m}-${n}`,
        });
      }
    }
  }
  await postDueRecurring(ctx);
}

/**
 * The demo team's month (D-77) and the guests who signed up for the offer (D-79). Shifts for the last 30 days with
 * one day off a week, monthly salaries, and an advance. No month is paid through payroll here: the demo already
 * books salaries as a monthly expense, and paying both would count wages twice.
 */
export async function seedTeam(ctx: BranchContext): Promise<void> {
  assertDemo(ctx);
  const sql = rawSql();
  const o = ctx.orgId;
  const b = ctx.branchId;
  const today = businessDate(clock.now(), ctx.branch.businessDayStartsAt, ctx.branch.timezone);
  const start = (date: string, hour: number) =>
    new Date(businessDayStart(date, ctx.branch.businessDayStartsAt, ctx.branch.timezone).getTime() + (hour - 5) * 3_600_000);
  const staff = (await branchStaff(ctx)).filter((p) => ['branch_manager', 'cashier', 'waiter', 'kitchen'].includes(p.roleKey));
  const salary: Record<string, number> = { branch_manager: 6_500_000, cashier: 4_000_000, waiter: 3_500_000, kitchen: 4_500_000 };
  // One insert per table, not one per row: the live database is far away (D-49).
  const shifts: { org_id: string; branch_id: string; user_id: string; clock_in: Date; clock_out: Date | null; work_date: string }[] = [];
  for (const [n, p] of staff.entries()) {
    await setPayRate(ctx, { userId: p.userId, monthlyPaisa: salary[p.roleKey] ?? 3_500_000, workingDays: 26 });
    // Morning or evening shift, a day off each week, and the odd late arrival.
    const evening = n % 2 === 1;
    for (let d = 30; d >= 1; d--) {
      const day = addDays(today, -d);
      if ((d + n) % 7 === 0) continue;
      const late = (d * 7 + n * 3) % 11 === 0 ? 0.5 : 0;
      const from = start(day, (evening ? 15 : 9) + late);
      const to = new Date(from.getTime() + (8.5 - late + ((d + n) % 3) * 0.25) * 3_600_000);
      shifts.push({ org_id: o, branch_id: b, user_id: p.userId, clock_in: from, clock_out: to, work_date: day });
    }
  }
  // Today's morning team is in now.
  for (const [n, p] of staff.entries())
    if (n % 2 === 0)
      shifts.push({ org_id: o, branch_id: b, user_id: p.userId, clock_in: new Date(Math.min(clock.now().getTime() - 60_000, start(today, 9).getTime())), clock_out: null, work_date: today });
  if (shifts.length) await sql`insert into attendance ${sql(shifts)} on conflict do nothing`;
  // The demo team clocks in on the shared screen with PIN 1234 (demo restaurant only; real staff set their own).
  const pin = await hashSecret('1234');
  if (staff.length)
    await sql`insert into staff_pins ${sql(staff.map((p) => ({ org_id: o, user_id: p.userId, pin_hash: pin })))} on conflict do nothing`;
  const waiter = staff.find((p) => p.roleKey === 'waiter');
  if (waiter) await addAdvance(ctx, { userId: waiter.userId, amountPaisa: 200_000, givenOn: addDays(today, -1), note: 'Family wedding' });

  // Guests are the restaurant's, not a branch's: one set, at the first branch.
  if (ctx.branch.slug !== 'gulberg') return;
  // Guests who signed up (D-79). Numbers that cannot be dialled and example.com addresses, so no stranger is reached.
  const guests = [
    ['Ayesha Khan', 3, -12, null],
    ['Bilal Ahmed', 9, -20, -6],
    ['Fatima Malik', 40, -3, null],
    ['Hamza Riaz', 120, -25, -18],
    ['Zainab Ali', 1, -8, null],
    ['Usman Tariq', 200, -40, null],
  ] as const;
  for (const [n, [name, birthdayIn, signedUp, usedOn]] of guests.entries()) {
    const birthday = `${1985 + n * 3}${addDays(today, birthdayIn).slice(4)}`;
    const signed = addDays(today, signedUp);
    const code = `DEMO-${b.slice(0, 2).toUpperCase().replace(/[^A-Z2-9]/g, 'Q')}${'ABCDEFGH'[n]}${n + 2}`;
    await sql`insert into guest_signups (org_id, branch_id, name, phone, email, birthday, consent_at, code, title_en, title_ur,
        reward_paisa, min_bill_paisa, valid_from, valid_to, redeemed_at, redeemed_branch_id, device_hash, created_at)
      values (${o}, ${b}, ${name}, ${`+9200000${b.slice(0, 2)}${n}`.replace(/[^+0-9]/g, '1')}, ${`${name.split(' ')[0].toLowerCase()}@example.com`},
        ${birthday}::date, ${start(signed, 20)}, ${code}, 'A free appetizer on your next visit', 'اگلی بار ایک ایپیٹائزر مفت',
        60000, 0, ${addDays(signed, 1)}::date, ${addDays(signed, 30)}::date,
        ${usedOn === null ? null : start(addDays(today, usedOn), 21)}, ${usedOn === null ? null : b}, 'demo', ${start(signed, 20)})
      on conflict do nothing`;
  }
}

/** Food safety for the last 30 days (D-78): checks done most days, one missed, a couple of problems and one warm fridge. */
export async function seedSafety(ctx: BranchContext): Promise<void> {
  assertDemo(ctx);
  const sql = rawSql();
  const o = ctx.orgId;
  const b = ctx.branchId;
  const today = businessDate(clock.now(), ctx.branch.businessDayStartsAt, ctx.branch.timezone);
  const at = (date: string, hour: number) =>
    new Date(businessDayStart(date, ctx.branch.businessDayStartsAt, ctx.branch.timezone).getTime() + (hour - 5) * 3_600_000);
  const lists = await checklists(ctx);
  const allUnits = await units(ctx);
  const cook = (await branchStaff(ctx)).find((p) => p.roleKey === 'branch_manager');
  const checks: Record<string, unknown>[] = [];
  const readings: Record<string, unknown>[] = [];
  for (let d = 30; d >= 1; d--) {
    const day = addDays(today, -d);
    for (const list of lists) {
      if (d === 9 && list.slot === 'closing') continue; // the one that was missed
      const problem = (d === 17 && list.slot === 'opening') || (d === 4 && list.slot === 'closing');
      const results = list.items.map((i, n) => ({
        key: i.key,
        en: i.en,
        ur: i.ur,
        ok: !(problem && n === (list.slot === 'opening' ? 4 : 1)),
        note: problem && n === (list.slot === 'opening' ? 4 : 1) ? (list.slot === 'opening' ? 'Cockroaches near the store room; pest control called' : 'Oil was dark; changed it') : null,
      }));
      checks.push({ org_id: o, branch_id: b, slot: list.slot, work_date: day, results: sql.json(results), problems: results.filter((r) => !r.ok).length, done_by: cook?.userId ?? null, done_by_name: cook?.name ?? null, created_at: at(day, list.slot === 'opening' ? 8 : 24) });
    }
    for (const u of allUnits)
      for (const hour of [9, 19]) {
        const warm = d === 12 && hour === 19 && u.kind === 'fridge';
        const tenths = warm ? 82 : u.kind === 'fridge' ? 25 + ((d * 7 + hour) % 20) : -200 - ((d * 3 + hour) % 30);
        readings.push({ org_id: o, branch_id: b, unit_id: u.id, tenths, ok: !warm, work_date: day, note: warm ? 'Door left open in the rush; closed it, back to 4 °C in 30 minutes' : null, by_id: cook?.userId ?? null, by_name: cook?.name ?? null, created_at: at(day, hour) });
      }
  }
  if (checks.length) await sql`insert into safety_checks ${sql(checks as never)} on conflict do nothing`;
  if (readings.length) await sql`insert into temperature_logs ${sql(readings as never)}`;
  // The checklists began with the history, not today.
  await sql`update safety_checklists set created_at = ${at(addDays(today, -30), 6)} where org_id = ${o} and branch_id = ${b}`;
}
