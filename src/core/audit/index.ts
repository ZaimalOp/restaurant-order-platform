import 'server-only';
import { auditLogs } from '../db/schema';
import type { Conn } from '../db';
import { actorId, type TenantContext } from '../tenant';
import { clock } from '../time';

export interface AuditEntry {
  action: string;
  entityType: string;
  entityId?: string | null;
  before?: unknown;
  after?: unknown;
  reason?: string | null;
}

/** Append-only. Called inside the caller's transaction so the record and the change commit together. */
export async function writeAudit(tx: Conn, ctx: TenantContext, e: AuditEntry): Promise<void> {
  const a = ctx.actor;
  await tx.insert(auditLogs).values({
    orgId: ctx.orgId,
    branchId: ctx.branchId,
    actorType: a.type,
    actorId: actorId(ctx),
    actorName: a.type === 'staff' || a.type === 'platform' ? a.name : a.type === 'system' ? a.name : null,
    action: e.action,
    entityType: e.entityType,
    entityId: e.entityId ?? null,
    before: e.before ?? null,
    after: e.after ?? null,
    reason: e.reason ?? null,
    ipHash: ctx.ipHash,
    userAgent: ctx.userAgent?.slice(0, 200),
    supportSessionId: ctx.supportSessionId,
    viaDemo: ctx.viaDemo ?? false,
    createdAt: clock.now(),
  });
}

/** Platform-level actions that may not belong to one org (plans, kill switches). */
export async function writePlatformAudit(
  tx: Conn,
  actor: { userId: string; name: string; requestId?: string },
  e: AuditEntry & { orgId?: string | null; branchId?: string | null },
): Promise<void> {
  await tx.insert(auditLogs).values({
    orgId: e.orgId ?? null,
    branchId: e.branchId ?? null,
    actorType: 'platform',
    actorId: actor.userId,
    actorName: actor.name,
    action: e.action,
    entityType: e.entityType,
    entityId: e.entityId ?? null,
    before: e.before ?? null,
    after: e.after ?? null,
    reason: e.reason ?? null,
    createdAt: clock.now(),
  });
}
