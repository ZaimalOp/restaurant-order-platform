import 'server-only';
import { and, eq, inArray, lt, sql } from 'drizzle-orm';

import { db, withTx, type Conn, type Tx } from '../db';
import { outboxEvents, outboxHandlerRuns } from '../db/schema';
import { isEnabled, type FlagKey } from '../flags';
import { log } from '../logging';
import type { TenantContext } from '../tenant';
import { clock } from '../time';

/** Outbox (§3.7): non-critical work that must never block or lose the critical path. */
export const MAX_ATTEMPTS = 8;

export interface OutboxEvent {
  id: string;
  orgId: string;
  branchId: string | null;
  type: string;
  payload: Record<string, unknown>;
  attempts: number;
}

export interface OutboxHandler {
  name: string;
  types: string[];
  /** When this flag is off for the branch, the handler is skipped. */
  flag?: FlagKey;
  /** Slow work (reading photos): runs outside a transaction and must be safe to repeat. */
  longRunning?: boolean;
  handle(ctx: TenantContext, event: OutboxEvent, tx: Tx): Promise<void>;
}

const handlers = new Map<string, OutboxHandler>();
let contextFactory: ((orgId: string, branchId: string | null) => Promise<TenantContext | null>) | undefined;

export function registerHandler(h: OutboxHandler): void {
  handlers.set(h.name, h);
}
export function registerContextFactory(f: (orgId: string, branchId: string | null) => Promise<TenantContext | null>): void {
  contextFactory = f;
}
export function registeredHandlers(): string[] {
  return [...handlers.keys()];
}

/** Written in the same transaction as the change it describes. Payload stays minimal: ids, no secrets. */
export async function emit(tx: Conn, ctx: TenantContext, type: string, payload: Record<string, unknown>, opts: { delaySeconds?: number } = {}): Promise<void> {
  const now = clock.now();
  await tx.insert(outboxEvents).values({
    orgId: ctx.orgId,
    branchId: ctx.branchId,
    type,
    payload,
    nextAttemptAt: new Date(now.getTime() + (opts.delaySeconds ?? 0) * 1000),
    createdAt: now,
  });
}

export function backoffSeconds(attempts: number): number {
  return Math.min(15 * 60, 5 * 2 ** (attempts - 1));
}

/** Claims a batch fairly: one event per org, then the second per org, and so on. */
async function claim(limit: number): Promise<OutboxEvent[]> {
  const now = clock.now();
  const rows = await db().execute<{ id: string }>(sql`
    with due as (
      select id, row_number() over (partition by org_id order by next_attempt_at, created_at) as turn, created_at
      from outbox_events
      where status in ('pending','failed') and next_attempt_at <= ${now.toISOString()}::timestamptz
    )
    select id from due order by turn, created_at limit ${limit * 2}`);
  const ids = rows.map((r) => r.id);
  if (ids.length === 0) return [];
  const list = sql.join(ids.map((i) => sql`${i}::uuid`), sql`, `);
  const claimed = await db().execute<{ id: string; org_id: string; branch_id: string | null; type: string; payload: Record<string, unknown>; attempts: number }>(sql`
    update outbox_events set status = 'processing', locked_at = ${now.toISOString()}::timestamptz, attempts = attempts + 1
    where id in (
      select id from outbox_events
      where id in (${list}) and status in ('pending','failed')
      order by array_position(array[${list}], id)
      limit ${limit} for update skip locked)
    returning id, org_id, branch_id, type, payload, attempts`);
  const order = new Map(ids.map((id, i) => [id, i]));
  return claimed
    .map((r) => ({ id: r.id, orgId: r.org_id, branchId: r.branch_id, type: r.type, payload: r.payload, attempts: Number(r.attempts) }))
    .sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
}

async function process(event: OutboxEvent): Promise<'done' | 'failed' | 'dead'> {
  try {
    if (!contextFactory) throw new Error('Outbox context factory is not registered');
    for (const h of handlers.values()) {
      if (!h.types.includes(event.type)) continue;
      const ctx = await contextFactory(event.orgId, event.branchId);
      if (!ctx) break; // org or branch is gone
      if (h.flag && !(await isEnabled(ctx, h.flag))) continue;
      if (h.longRunning) {
        const before = await db().select().from(outboxHandlerRuns).where(and(eq(outboxHandlerRuns.eventId, event.id), eq(outboxHandlerRuns.handlerName, h.name)));
        if (before.length) continue;
        await h.handle(ctx, event, db() as unknown as Tx);
        await db().insert(outboxHandlerRuns).values({ eventId: event.id, handlerName: h.name }).onConflictDoNothing();
        continue;
      }
      await withTx(async (tx) => {
        // The run record commits together with the handler's work, so a retry never repeats it.
        const ran = await tx.insert(outboxHandlerRuns).values({ eventId: event.id, handlerName: h.name }).onConflictDoNothing().returning();
        if (ran.length === 0) return;
        await h.handle(ctx, event, tx);
      });
    }
    await db().update(outboxEvents).set({ status: 'done', lastError: null, lockedAt: null }).where(eq(outboxEvents.id, event.id));
    return 'done';
  } catch (e) {
    const dead = event.attempts >= MAX_ATTEMPTS;
    const message = e instanceof Error ? e.message : String(e);
    await db()
      .update(outboxEvents)
      .set({
        status: dead ? 'dead' : 'failed',
        lastError: message.slice(0, 500),
        lockedAt: null,
        nextAttemptAt: new Date(clock.now().getTime() + backoffSeconds(event.attempts) * 1000),
      })
      .where(eq(outboxEvents.id, event.id));
    log[dead ? 'error' : 'warn']('outbox handler failed', { org_id: event.orgId, branch_id: event.branchId ?? undefined, event_type: event.type, event_id: event.id, attempts: event.attempts, dead, error: e });
    return dead ? 'dead' : 'failed';
  }
}

/** Events run one at a time; one that fails never blocks the others. */
export async function dispatchOutbox(limit = 20): Promise<{ done: number; failed: number; dead: number }> {
  const result = { done: 0, failed: 0, dead: 0 };
  for (const event of await claim(limit)) result[await process(event)]++;
  return result;
}

/** Events stuck in processing (crashed worker) go back to the queue. */
export async function releaseStuck(olderThanSeconds = 300): Promise<number> {
  const rows = await db()
    .update(outboxEvents)
    .set({ status: 'failed', lockedAt: null, nextAttemptAt: clock.now() })
    .where(and(eq(outboxEvents.status, 'processing'), lt(outboxEvents.lockedAt, new Date(clock.now().getTime() - olderThanSeconds * 1000))))
    .returning({ id: outboxEvents.id });
  return rows.length;
}

export async function retryEvents(ids: string[]): Promise<number> {
  if (ids.length === 0) return 0;
  const rows = await db()
    .update(outboxEvents)
    .set({ status: 'pending', attempts: 0, nextAttemptAt: clock.now(), lastError: null })
    .where(and(inArray(outboxEvents.id, ids), inArray(outboxEvents.status, ['failed', 'dead'])))
    .returning({ id: outboxEvents.id });
  return rows.length;
}

export async function outboxOverview() {
  const counts = await db().execute<{ status: string; n: number }>(sql`select status, count(*)::int as n from outbox_events group by status`);
  const problems = await db().execute<{ id: string; org_id: string; type: string; status: string; attempts: number; last_error: string | null; created_at: string }>(
    sql`select id, org_id, type, status, attempts, last_error, created_at from outbox_events where status in ('failed','dead') order by created_at desc limit 100`,
  );
  return { counts: Object.fromEntries(counts.map((c) => [c.status, Number(c.n)])), problems: [...problems] };
}
