import 'server-only';
import { and, asc, eq, gt } from 'drizzle-orm';

import { db, type Conn } from '../db';
import { realtimeSignals } from '../db/schema';
import type { TenantContext } from '../tenant';

export type Topic = 'orders' | 'kitchen' | 'service' | 'bills' | 'payments' | 'tables' | 'menu' | 'config';

/** Persist → commit → signal → refetch (§3.8). A signal is a hint and carries no data. */
export async function signal(tx: Conn, ctx: TenantContext, topics: Topic | Topic[], entityType: string, entityId?: string | null): Promise<void> {
  if (!ctx.branchId) return;
  const list = Array.isArray(topics) ? topics : [topics];
  await tx.insert(realtimeSignals).values(
    list.map((topic) => ({ orgId: ctx.orgId, branchId: ctx.branchId as string, topic, entityType, entityId: entityId ?? null, createdAt: new Date() })),
  );
}

/** Signals for one branch after an instant. Used by the server-sent-events fallback and by tests. */
export async function signalsSince(ctx: TenantContext, after: Date): Promise<{ id: string; topic: string; at: Date }[]> {
  if (!ctx.branchId) return [];
  const rows = await db()
    .select({ id: realtimeSignals.id, topic: realtimeSignals.topic, at: realtimeSignals.createdAt })
    .from(realtimeSignals)
    .where(and(eq(realtimeSignals.orgId, ctx.orgId), eq(realtimeSignals.branchId, ctx.branchId), gt(realtimeSignals.createdAt, after)))
    .orderBy(asc(realtimeSignals.createdAt))
    .limit(200);
  return rows;
}
