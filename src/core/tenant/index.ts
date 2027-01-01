import type { CurrencyCode } from '../money/currencies';
import { mainTimeZone, type CountryCode, type Region } from '../region';

/**
 * TenantContext: every server-side operation on tenant data needs one (§3.2).
 * Core defines the shape; `src/pipeline/context.ts` builds it from platform and identity.
 */
export type Actor =
  | { type: 'staff'; userId: string; name: string; roleKey: string; membershipId: string }
  | { type: 'guest'; deviceHash: string; guestId?: string }
  | { type: 'platform'; userId: string; name: string }
  | { type: 'system'; name: string };

export interface OrgRef {
  id: string;
  slug: string;
  name: string;
  status: 'trial' | 'active' | 'past_due' | 'suspended' | 'cancelled';
  isDemo: boolean;
  /** Where it is and what it sells in (D-89). */
  country: CountryCode;
  currency: CurrencyCode;
}

export interface BranchRef {
  id: string;
  slug: string;
  name: string;
  timezone: string;
  businessDayStartsAt: string;
  status: 'active' | 'paused' | 'closed';
  qrOrderingPaused: boolean;
}

export interface TenantContext {
  orgId: string;
  org: OrgRef;
  branchId: string | null;
  branch: BranchRef | null;
  actor: Actor;
  permissions: ReadonlySet<string>;
  requestId: string;
  ipHash?: string;
  userAgent?: string;
  supportSessionId?: string;
  /** True when the request came through a demo-console pane token. */
  viaDemo?: boolean;
  /** Per-request memo (flags, config). */
  cache: Map<string, unknown>;
}

export interface BranchContext extends TenantContext {
  branchId: string;
  branch: BranchRef;
}

export function requireBranch(ctx: TenantContext): BranchContext {
  if (!ctx.branchId || !ctx.branch) throw new Error('This operation needs a branch in its TenantContext');
  return ctx as BranchContext;
}

/** Country, currency and time zone for the screens; without a branch, the country's main time zone. */
export const regionOf = (ctx: TenantContext): Region => ({ country: ctx.org.country, currency: ctx.org.currency, timeZone: ctx.branch?.timezone ?? mainTimeZone(ctx.org.country) });

export function actorId(ctx: TenantContext): string | null {
  const a = ctx.actor;
  if (a.type === 'staff' || a.type === 'platform') return a.userId;
  if (a.type === 'guest') return a.guestId ?? null;
  return null;
}

export function staffId(ctx: TenantContext): string | null {
  return ctx.actor.type === 'staff' ? ctx.actor.userId : null;
}

export async function memo<T>(ctx: TenantContext, key: string, load: () => Promise<T>): Promise<T> {
  if (!ctx.cache.has(key)) ctx.cache.set(key, load());
  return (await ctx.cache.get(key)) as T;
}

/** A context for background work on behalf of one branch or org. */
export function systemContext(org: OrgRef, branch: BranchRef | null, name = 'system'): TenantContext {
  return {
    orgId: org.id,
    org,
    branchId: branch?.id ?? null,
    branch,
    actor: { type: 'system', name },
    permissions: new Set(),
    requestId: `sys-${Date.now().toString(36)}`,
    cache: new Map(),
  };
}
