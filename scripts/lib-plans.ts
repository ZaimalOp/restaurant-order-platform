import { FLAG_KEYS } from '../src/core/flags';
import { rawSql } from '../src/core/db';

const all = (on: readonly string[]) => Object.fromEntries(FLAG_KEYS.map((k) => [k, on.includes(k)]));
const CORE = ['ordering.qr', 'kitchen.stations', 'kitchen.print', 'service.requests', 'service.tasks', 'billing.enabled', 'billing.guest_view', 'payments.static_qr', 'guest.feedback', 'analytics.reports', 'menu.deals', 'ordering.takeaway'];

const GROWTH = [...CORE, 'ai.assistant', 'ai.menu_import', 'branches.multi', 'service.web_push', 'billing.split', 'loyalty.stamps', 'inventory.stock'];

interface Price {
  monthly: number;
  setup: number;
  branchFee: number;
  included: number;
  setupPerBranch: boolean;
}
const rs = (rupees: number) => rupees * 100;
const price = (monthly: number, setup: number, branchFee = 0, included = 1, setupPerBranch = false): Price => ({
  monthly: rs(monthly),
  setup: rs(setup),
  branchFee: rs(branchFee),
  included,
  setupPerBranch,
});

/**
 * The plans and the prices the founder chose on 2026-12-03 (D-81): Small Rs 3,999, Standard Rs 5,999, Growth
 * Rs 9,999 + Rs 3,999 per extra branch, Chain Rs 6,999 per branch; set-up Rs 5,000, or Rs 10,000 per branch on
 * Growth and Chain (waived for yearly payment, by hand). Prices are written only to a plan never priced before, so
 * a later change in the platform console is never overwritten.
 */
export const PLANS: { code: string; name: string; flags: Record<string, boolean>; limits: PlanLimits; price: Price }[] = [
  { code: 'small', name: 'Small', flags: all(CORE), limits: { branches: 1, tables: 12, staff: 8, ai_messages_month: 0, ai_messages_day: 0 }, price: price(3_999, 5_000) },
  { code: 'starter', name: 'Standard', flags: all(CORE), limits: { branches: 1, tables: 25, staff: 15, ai_messages_month: 0, ai_messages_day: 0 }, price: price(5_999, 5_000) },
  { code: 'growth', name: 'Growth', flags: all(GROWTH), limits: { branches: 3, tables: 80, staff: 50, ai_messages_month: 5000, ai_messages_day: 500 }, price: price(9_999, 10_000, 3_999, 1, true) },
  { code: 'chain', name: 'Chain', flags: all([...GROWTH, 'notifications.external']), limits: { branches: 20, tables: 400, staff: 300, ai_messages_month: 20000, ai_messages_day: 2000 }, price: price(0, 10_000, 6_999, 0, true) },
  { code: 'trial', name: 'Trial', flags: all([...CORE, 'ai.assistant', 'ai.menu_import', 'service.web_push', 'billing.split', 'loyalty.stamps', 'inventory.stock']), limits: { branches: 1, tables: 30, staff: 20, ai_messages_month: 500, ai_messages_day: 100 }, price: price(0, 0) },
  { code: 'demo', name: 'Demo', flags: all(FLAG_KEYS), limits: { branches: 5, tables: 200, staff: 100, ai_messages_month: 20000, ai_messages_day: 2000 }, price: price(0, 0) },
];
type PlanLimits = { branches: number; tables: number; staff: number; ai_messages_month: number; ai_messages_day: number };

export async function seedPlans(): Promise<void> {
  const sql = rawSql();
  for (const p of PLANS) {
    await sql`insert into plans (code, name, entitlements) values (${p.code}, ${p.name}, ${sql.json({ flags: p.flags, limits: p.limits })})
      on conflict (code) do nothing`;
    // A plan nobody has priced yet takes the chosen price and name (D-81).
    await sql`update plans set name = ${p.name}, monthly_fee_paisa = ${p.price.monthly}, setup_fee_paisa = ${p.price.setup},
        branch_fee_paisa = ${p.price.branchFee}, included_branches = ${p.price.included}, setup_per_branch = ${p.price.setupPerBranch}
      where code = ${p.code} and monthly_fee_paisa = 0 and setup_fee_paisa = 0 and branch_fee_paisa = 0
        and (${p.price.monthly} > 0 or ${p.price.setup} > 0 or ${p.price.branchFee} > 0)`;
    // A flag added since the plan was made gets this plan's default. Flags already set (perhaps by the founder in
    // the platform console), prices and limits are left alone (D-57 onward).
    await sql`update plans set entitlements = jsonb_set(entitlements, '{flags}', ${sql.json(p.flags)}::jsonb || coalesce(entitlements->'flags', '{}'::jsonb))
      where code = ${p.code}`;
  }
}
