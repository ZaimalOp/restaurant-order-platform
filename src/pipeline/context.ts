import 'server-only';
import { PERMISSIONS } from '@/core/auth/permissions';
import { env } from '@/core/env';
import { AppError, forbidden, notFound } from '@/core/errors';
import { hmac, newId } from '@/core/ids';
import { systemContext, type Actor, type TenantContext } from '@/core/tenant';
import { accessIn, activeSupportSession } from '@/modules/identity';
import { findBranch, findBranchBySlug, findOrg, findOrgBySlug, findPlatformUser, toBranchRef, toOrgRef } from '@/modules/platform';
import type { PaneClaims } from './demo/pane';

/** Who is calling, before any tenant is known. */
export interface Principal {
  userId: string;
  email?: string;
  pane?: PaneClaims;
}

export interface RequestMeta {
  requestId: string;
  ipHash?: string;
  userAgent?: string;
}

export const hashIp = (ip: string): string => hmac(env().GUEST_COOKIE_SECRET, `ip:${ip}`).slice(0, 22);
export const newRequestId = (): string => newId().slice(0, 13);

/**
 * Builds the TenantContext for staff. It cannot be built without an active membership, so holding one
 * proves access. Unknown and foreign restaurants look the same from outside: NOT_FOUND.
 */
export async function staffContext(principal: Principal, orgSlug: string, branchSlug: string | null, meta: RequestMeta): Promise<TenantContext> {
  const org = await findOrgBySlug(orgSlug);
  if (!org) throw notFound('Restaurant not found');
  if (principal.pane && (!org.isDemo || principal.pane.orgId !== org.id)) throw new AppError('DEMO_ONLY', 'Demo access works only in the demo restaurant');

  const branch = branchSlug ? await findBranchBySlug(org.id, branchSlug) : null;
  if (branchSlug && !branch) throw notFound('Branch not found');
  if (principal.pane && branch && principal.pane.branchId !== branch.id) throw new AppError('DEMO_ONLY');

  const access = await accessIn(principal.userId, org.id);
  const usable = access.filter((a) => a.branchId === null || (branch && a.branchId === branch.id));
  let actor: Actor;
  let permissions: Set<string>;
  let supportSessionId: string | undefined;

  if (access.length > 0) {
    // A branch-only member may look at the org (to pick a branch) but holds no org-level permissions.
    if (branch && usable.length === 0) throw notFound('Branch not found');
    const main = usable[0] ?? access[0];
    actor = { type: 'staff', userId: principal.userId, name: main.name, roleKey: main.roleKey, membershipId: main.membershipId };
    permissions = new Set(usable.flatMap((a) => a.permissions));
  } else {
    const founder = await findPlatformUser(principal.userId);
    const support = founder ? await activeSupportSession(principal.userId, org.id) : null;
    if (!founder || !support) throw notFound('Restaurant not found');
    actor = { type: 'platform', userId: principal.userId, name: founder.email };
    permissions = new Set(founder.role === 'platform_admin' ? PERMISSIONS : PERMISSIONS.filter((p) => p.endsWith('.view')));
    supportSessionId = support.id;
  }

  return {
    orgId: org.id,
    org: toOrgRef(org),
    branchId: branch?.id ?? null,
    branch: branch ? toBranchRef(branch) : null,
    actor,
    permissions,
    requestId: meta.requestId,
    ipHash: meta.ipHash,
    userAgent: meta.userAgent,
    supportSessionId,
    viaDemo: Boolean(principal.pane),
    cache: new Map(),
  };
}

/** Context for outbox handlers and sweeper jobs. Null when the org or branch no longer exists. */
export async function backgroundContext(orgId: string, branchId: string | null, name = 'system'): Promise<TenantContext | null> {
  const org = await findOrg(orgId);
  if (!org) return null;
  const branch = branchId ? await findBranch(orgId, branchId) : null;
  if (branchId && !branch) return null;
  return systemContext(toOrgRef(org), branch ? toBranchRef(branch) : null, name);
}

/** Founder acting on one restaurant from the platform console (wizard, demo seed). */
export async function platformContext(actor: { userId: string; name: string }, orgId: string, branchId: string | null, meta: RequestMeta): Promise<TenantContext> {
  const ctx = await backgroundContext(orgId, branchId);
  if (!ctx) throw notFound('Restaurant not found');
  return { ...ctx, actor: { type: 'platform', ...actor }, permissions: new Set(PERMISSIONS), requestId: meta.requestId, ipHash: meta.ipHash, userAgent: meta.userAgent };
}

export function assertDemo(ctx: { org: { isDemo: boolean } }): void {
  if (!ctx.org.isDemo) throw forbidden('This works only in the demo restaurant');
}
