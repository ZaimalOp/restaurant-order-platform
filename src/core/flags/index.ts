import { memo, type TenantContext } from '../tenant';

/** Feature flags (§3.5). Core defines the rule; modules register the data sources (D-11). */
export const FLAG_KEYS = [
  'ordering.qr',
  'kitchen.stations',
  'kitchen.print',
  'service.requests',
  'service.tasks',
  'service.web_push',
  'billing.enabled',
  'billing.guest_view',
  'billing.split',
  'payments.static_qr',
  'payments.provider',
  'ai.assistant',
  'ai.menu_import',
  'ai.voice',
  'analytics.reports',
  'guest.feedback',
  'branches.multi',
  'notifications.external',
] as const;
export type FlagKey = (typeof FLAG_KEYS)[number];
export const isFlagKey = (k: string): k is FlagKey => (FLAG_KEYS as readonly string[]).includes(k);

export type FlagMap = Partial<Record<FlagKey, boolean>>;

export interface FlagSources {
  /** Level 1: what the org's plan includes (plus per-org entitlement overrides). */
  plan(orgId: string): Promise<FlagMap>;
  /** Level 2: org setting; missing means "as the plan says". */
  org(orgId: string): Promise<FlagMap>;
  /** Level 3: branch setting; missing means "inherit the org". */
  branch(ctx: TenantContext): Promise<FlagMap>;
  /** Level 4: platform kill switches that are ON (feature forced off), global or for this org. */
  killed(orgId: string): Promise<ReadonlySet<string>>;
}

let sources: FlagSources | undefined;
export function registerFlagSources(s: FlagSources): void {
  sources = s;
}

/** Pure resolution, unit-tested on its own. */
export function resolveFlag(key: FlagKey, l: { plan: FlagMap; org: FlagMap; branch: FlagMap; killed: ReadonlySet<string> }): boolean {
  if (l.plan[key] !== true) return false;
  if (l.org[key] === false) return false;
  if (l.branch[key] === false) return false;
  if (l.killed.has(key)) return false;
  return true;
}

export async function flagsFor(ctx: TenantContext): Promise<Record<FlagKey, boolean>> {
  return memo(ctx, `flags:${ctx.branchId ?? '-'}`, async () => {
    if (!sources) throw new Error('Flag sources are not registered. Import src/bootstrap first.');
    const [plan, org, branch, killed] = await Promise.all([sources.plan(ctx.orgId), sources.org(ctx.orgId), sources.branch(ctx), sources.killed(ctx.orgId)]);
    return Object.fromEntries(FLAG_KEYS.map((k) => [k, resolveFlag(k, { plan, org, branch, killed })])) as Record<FlagKey, boolean>;
  });
}

export async function isEnabled(ctx: TenantContext, key: FlagKey): Promise<boolean> {
  return (await flagsFor(ctx))[key];
}

/** Module registry: which flag switches each optional module off. Core modules have none. */
export const MODULE_FLAGS = {
  service: 'service.tasks',
  requests: 'service.requests',
  billing: 'billing.enabled',
  payments: 'billing.enabled',
  ai: 'ai.assistant',
  menu_import: 'ai.menu_import',
  analytics: 'analytics.reports',
  notifications: 'service.web_push',
} as const satisfies Record<string, FlagKey>;
export type OptionalModule = keyof typeof MODULE_FLAGS;
