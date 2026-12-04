import 'server-only';
import '@/bootstrap';

import { notFound, redirect } from 'next/navigation';

import { hasMfa } from '@/core/auth/mfa';
import { landingScreen } from '@/core/auth/permissions';
import { authProvider, type AuthUser } from '@/core/auth/provider';
import { env } from '@/core/env';
import { isAppError } from '@/core/errors';
import { requireBranch, type TenantContext } from '@/core/tenant';
import { getConfig } from '@/modules/config';
import { twoStepOn } from '@/modules/identity';
import { listBranches } from '@/modules/platform';
import { newRequestId, staffContext } from '@/pipeline/context';

/**
 * A logged-in person, or off to the right login page. Restaurant pages use the staff login and its two-step code
 * (D-83); the founder console has its own door (`/platform/login`, D-87) and its own second step in the console.
 */
export async function requireUser(area: 'staff' | 'platform' = 'staff'): Promise<AuthUser> {
  const login = area === 'platform' ? '/platform/login' : '/app/login';
  const user = await authProvider().current();
  if (!user) redirect(login);
  if (area === 'staff' && (await twoStepOn(user.userId)) && !(await hasMfa(user.userId, 'staff'))) redirect(login);
  return user;
}

/** Page-level access: an unknown or foreign restaurant looks like a page that does not exist. */
export async function pageContext(org: string, branch: string | null): Promise<TenantContext> {
  const user = await requireUser();
  try {
    return await staffContext({ userId: user.userId, email: user.email }, org, branch, { requestId: newRequestId() });
  } catch (e) {
    if (isAppError(e)) notFound();
    throw e;
  }
}

export function supabasePublic(): { url: string; key: string } | undefined {
  const e = env();
  return e.usesSupabase
    ? { url: e.NEXT_PUBLIC_SUPABASE_URL!, key: e.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY! }
    : undefined;
}

/** First screen for a person in a restaurant: their role's screen in the first branch they can open. */
export async function landingPath(ctx: TenantContext, userId: string): Promise<string | null> {
  const role = ctx.actor.type === 'staff' ? ctx.actor.roleKey : 'org_admin';
  if (role === 'org_owner' || role === 'org_admin') {
    // A restaurant still setting up (one branch, guests not ordering yet) opens on Getting started (D-70).
    const branches = await listBranches(ctx.orgId);
    if (branches.length === 1) {
      const b = requireBranch(
        await staffContext({ userId }, ctx.org.slug, branches[0].slug, { requestId: newRequestId() }),
      );
      const { config } = await getConfig(b);
      if (!config.ordering.qrOrderingEnabled) return `/app/${ctx.org.slug}/${branches[0].slug}/admin/start`;
    }
    return `/app/${ctx.org.slug}/admin`;
  }
  for (const b of await listBranches(ctx.orgId)) {
    try {
      await staffContext({ userId }, ctx.org.slug, b.slug, { requestId: newRequestId() });
      return `/app/${ctx.org.slug}/${b.slug}/${landingScreen(role)}`;
    } catch {
      continue;
    }
  }
  return null;
}
