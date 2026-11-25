import 'server-only';
import { sql } from 'drizzle-orm';

import { db } from '@/core/db';

const num = (v: unknown) => Number(v ?? 0);

/**
 * Founder's view across restaurants (§12): counts and health only, never a guest's or an order's content.
 * Reached only through the platform operations, which require a platform user with a second factor.
 */
export async function platformDashboard() {
  const [r] = await db().execute<Record<string, unknown>>(sql`
    select
      (select count(*) from organizations where status in ('trial','active','past_due') and not is_demo) as restaurants,
      (select count(*) from branches b join organizations o on o.id = b.org_id where b.status = 'active' and o.status in ('trial','active','past_due') and not o.is_demo) as branches,
      (select count(*) from orders x join organizations o on o.id = x.org_id where x.created_at > now() - interval '24 hours' and not o.is_demo) as orders,
      (select count(*) from outbox_events where status = 'dead') as dead,
      (select count(*) from outbox_events where status in ('pending','failed')) as waiting,
      (select coalesce(sum(cost_estimate_micros),0) from ai_usage_daily where date = (now() at time zone 'Asia/Karachi')::date) as ai_micros,
      (select coalesce(sum(messages),0) from ai_usage_daily where date = (now() at time zone 'Asia/Karachi')::date) as ai_messages`);
  return { restaurants: num(r.restaurants), branches: num(r.branches), orders24h: num(r.orders), deadEvents: num(r.dead), waitingEvents: num(r.waiting), aiCostMicros: num(r.ai_micros), aiMessages: num(r.ai_messages) };
}

export interface OrgHealth {
  branches: number;
  staff: number;
  tables: number;
  lastOrderAt: string | null;
  orders7d: number;
  deadEvents: number;
}

export async function orgHealth(): Promise<Map<string, OrgHealth>> {
  const rows = await db().execute<Record<string, unknown>>(sql`
    select o.id,
      (select count(*) from branches b where b.org_id = o.id) as branches,
      (select count(*) from memberships m where m.org_id = o.id and m.status = 'active') as staff,
      (select count(*) from tables t where t.org_id = o.id) as tables,
      (select max(x.created_at) from orders x where x.org_id = o.id) as last_order,
      (select count(*) from orders x where x.org_id = o.id and x.created_at > now() - interval '7 days') as orders7,
      (select count(*) from outbox_events e where e.org_id = o.id and e.status = 'dead') as dead
    from organizations o`);
  return new Map(
    rows.map((r) => [
      String(r.id),
      { branches: num(r.branches), staff: num(r.staff), tables: num(r.tables), lastOrderAt: r.last_order ? new Date(String(r.last_order)).toISOString() : null, orders7d: num(r.orders7), deadEvents: num(r.dead) },
    ]),
  );
}

export async function aiUsageByOrg() {
  const rows = await db().execute<Record<string, unknown>>(sql`
    select o.name, coalesce(sum(u.messages),0) as messages, coalesce(sum(u.cost_estimate_micros),0) as micros
    from ai_usage_daily u join organizations o on o.id = u.org_id
    where u.date >= (now() at time zone 'Asia/Karachi')::date - 29 group by o.id, o.name order by micros desc, messages desc limit 50`);
  return rows.map((r) => ({ name: String(r.name), messages: num(r.messages), costMicros: num(r.micros) }));
}

/** Busiest rate-limit counters of the last hour. Keys hold hashes, never addresses. */
export async function rateLimitHits() {
  const rows = await db().execute<Record<string, unknown>>(sql`
    select split_part(key, ':', 1) as name, count(*) as subjects, max(count) as peak from rate_limit_counters
    where window_start > now() - interval '1 hour' and key not like 'slot:%' group by 1 order by peak desc limit 20`);
  return rows.map((r) => ({ name: String(r.name), subjects: num(r.subjects), peak: num(r.peak) }));
}
