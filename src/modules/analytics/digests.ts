import 'server-only';
import { and, eq, sql } from 'drizzle-orm';

import { db } from '@/core/db';
import type { BranchContext } from '@/core/tenant';
import { ownerDigests } from './schema';

/** Branches that could get a morning summary: of restaurants that are open for business (D-71). */
export async function branchesForDigest(): Promise<{ orgId: string; branchId: string }[]> {
  const rows = await db().execute<{ org_id: string; branch_id: string }>(sql`
    select b.org_id, b.id as branch_id from branches b join organizations o on o.id = b.org_id
    where o.status in ('trial', 'active') and b.status = 'active'`);
  return rows.map((r) => ({ orgId: r.org_id, branchId: r.branch_id }));
}

/** Takes the right to send one day's summary; false when it was sent already (two sweeps never send twice). */
export async function claimDigest(ctx: BranchContext, date: string): Promise<boolean> {
  const rows = await db()
    .insert(ownerDigests)
    .values({ orgId: ctx.orgId, branchId: ctx.branchId, businessDate: date })
    .onConflictDoNothing()
    .returning({ id: ownerDigests.id });
  return rows.length > 0;
}

export async function recordDigest(ctx: BranchContext, date: string, r: { alerts: number; pushed: number; emailed: number }): Promise<void> {
  await db()
    .update(ownerDigests)
    .set(r)
    .where(and(eq(ownerDigests.orgId, ctx.orgId), eq(ownerDigests.branchId, ctx.branchId), eq(ownerDigests.businessDate, date)));
}
