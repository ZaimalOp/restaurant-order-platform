import 'server-only';
import { and, desc, eq, gte, ilike, lt, or } from 'drizzle-orm';

import { db } from '@/core/db';
import { auditLogs } from '@/core/db/schema';
import type { TenantContext } from '@/core/tenant';

/** Audit-log viewer. Writing goes through core/audit inside each module's own transaction. */
export async function listAudit(ctx: TenantContext, f: { action?: string; text?: string; from?: Date; to?: Date; before?: Date; limit?: number }) {
  const rows = await db()
    .select()
    .from(auditLogs)
    .where(
      and(
        eq(auditLogs.orgId, ctx.orgId),
        ctx.branchId ? eq(auditLogs.branchId, ctx.branchId) : undefined,
        f.action ? ilike(auditLogs.action, `${f.action.replace(/[%_]/g, '')}%`) : undefined,
        f.text ? or(ilike(auditLogs.action, `%${f.text.replace(/[%]/g, '').replace(/_/g, '\_')}%`), ilike(auditLogs.reason, `%${f.text.replace(/[%_]/g, '')}%`), ilike(auditLogs.actorName, `%${f.text.replace(/[%_]/g, '')}%`)) : undefined,
        f.from ? gte(auditLogs.createdAt, f.from) : undefined,
        f.to ? lt(auditLogs.createdAt, f.to) : undefined,
        f.before ? lt(auditLogs.createdAt, f.before) : undefined,
      ),
    )
    .orderBy(desc(auditLogs.createdAt))
    .limit(f.limit ?? 50);
  return rows.map((r) => ({ id: r.id, at: r.createdAt, actorType: r.actorType, actor: r.actorName, action: r.action, entityType: r.entityType, entityId: r.entityId, reason: r.reason, before: r.before, after: r.after, support: Boolean(r.supportSessionId), viaDemo: r.viaDemo }));
}

/** When an action last happened for a restaurant, e.g. the export that must come before deletion. */
export async function lastAction(orgId: string, action: string): Promise<Date | null> {
  const [row] = await db()
    .select({ at: auditLogs.createdAt })
    .from(auditLogs)
    .where(and(eq(auditLogs.orgId, orgId), eq(auditLogs.action, action)))
    .orderBy(desc(auditLogs.createdAt))
    .limit(1);
  return row?.at ?? null;
}
