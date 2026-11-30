import { FLAG_KEYS } from '../src/core/flags';
import { rawSql } from '../src/core/db';

const all = (on: readonly string[]) => Object.fromEntries(FLAG_KEYS.map((k) => [k, on.includes(k)]));
const CORE = ['ordering.qr', 'kitchen.stations', 'kitchen.print', 'service.requests', 'service.tasks', 'billing.enabled', 'billing.guest_view', 'payments.static_qr', 'guest.feedback', 'analytics.reports', 'menu.deals', 'ordering.takeaway'];

/** Starter plans. Fees are zero: the founder sets real prices in the platform console (§7.2). */
export const PLANS = [
  { code: 'starter', name: 'Starter', flags: all(CORE), limits: { branches: 1, tables: 25, staff: 15, ai_messages_month: 0, ai_messages_day: 0 } },
  { code: 'growth', name: 'Growth', flags: all([...CORE, 'ai.assistant', 'ai.menu_import', 'branches.multi', 'service.web_push', 'billing.split', 'loyalty.stamps', 'inventory.stock']), limits: { branches: 3, tables: 80, staff: 50, ai_messages_month: 5000, ai_messages_day: 500 } },
  { code: 'trial', name: 'Trial', flags: all([...CORE, 'ai.assistant', 'ai.menu_import', 'service.web_push', 'billing.split', 'loyalty.stamps', 'inventory.stock']), limits: { branches: 1, tables: 30, staff: 20, ai_messages_month: 500, ai_messages_day: 100 } },
  { code: 'demo', name: 'Demo', flags: all(FLAG_KEYS), limits: { branches: 5, tables: 200, staff: 100, ai_messages_month: 20000, ai_messages_day: 2000 } },
];

export async function seedPlans(): Promise<void> {
  const sql = rawSql();
  for (const p of PLANS) {
    await sql`insert into plans (code, name, entitlements) values (${p.code}, ${p.name}, ${sql.json({ flags: p.flags, limits: p.limits })})
      on conflict (code) do nothing`;
    // A flag added since the plan was made gets this plan's default. Flags already set (perhaps by the founder in
    // the platform console), prices and limits are left alone (D-57 onward).
    await sql`update plans set entitlements = jsonb_set(entitlements, '{flags}', ${sql.json(p.flags)}::jsonb || coalesce(entitlements->'flags', '{}'::jsonb))
      where code = ${p.code}`;
  }
}
