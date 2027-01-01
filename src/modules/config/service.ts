import 'server-only';
import { z } from 'zod';

import { writeAudit } from '@/core/audit';
import { db, type Conn, type Tx } from '@/core/db';
import { invalid } from '@/core/errors';
import { FLAG_KEYS, type FlagMap } from '@/core/flags';
import { log } from '@/core/logging';
import { memo, requireBranch, staffId, type BranchContext, type TenantContext } from '@/core/tenant';
import { branchConfigSchema, branchFlagsFromConfig, defaultBranchConfig, readBranchConfig, type BranchConfig } from './domain/branchConfig';
import { designSchema, readDesign, type Design } from './domain/design';
import * as repo from './repo';

export interface PinnedConfig {
  version: number;
  config: BranchConfig;
}

/** What this branch gets where nothing valid is stored: its country's defaults (D-89). */
export const branchDefaults = (ctx: BranchContext): BranchConfig => defaultBranchConfig({ currency: ctx.org.currency, timeZone: ctx.branch.timezone });

function resolve(ctx: BranchContext, row: { version: number; config: unknown } | null): PinnedConfig {
  const { config, problems } = readBranchConfig(row?.config ?? {}, branchDefaults(ctx));
  if (problems.length) {
    log.error('branch config has invalid fields; defaults used', { org_id: ctx.orgId, branch_id: ctx.branchId ?? undefined, request_id: ctx.requestId, fields: problems.join(',') });
  }
  return { version: row?.version ?? 1, config };
}

/** Current config for new visits and orders. */
export async function getConfig(ctx: TenantContext, conn: Conn = db()): Promise<PinnedConfig> {
  const b = requireBranch(ctx);
  return memo(ctx, `config:${b.branchId}:current`, async () => resolve(b, await repo.currentSettings(ctx, conn)));
}

/** The version a visit or order started with (hard rule 10). */
export async function getConfigVersion(ctx: TenantContext, version: number, conn: Conn = db()): Promise<PinnedConfig> {
  const b = requireBranch(ctx);
  return memo(ctx, `config:${b.branchId}:${version}`, async () => {
    const row = await repo.settingsVersion(ctx, version, conn);
    return row ? resolve(b, row) : getConfig(ctx, conn);
  });
}

/** Validates strictly on write. Returns the new version number. */
export async function saveConfig(tx: Tx, ctx: TenantContext, next: unknown): Promise<PinnedConfig> {
  const parsed = branchConfigSchema.safeParse(next);
  if (!parsed.success) {
    throw invalid('Settings are not valid', { issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) });
  }
  const before = await repo.currentSettings(ctx, tx);
  if (parsed.data.billing.taxProfileId) await repo.getTaxProfile(ctx, parsed.data.billing.taxProfileId, tx);
  for (const m of parsed.data.payments.methods) if (m.configId) await repo.getPaymentMethod(ctx, m.configId, tx);
  const version = await repo.insertSettingsVersion(tx, ctx, parsed.data, staffId(ctx));
  ctx.cache.clear();
  await writeAudit(tx, ctx, { action: 'config.save', entityType: 'branch_settings', entityId: ctx.branchId, before: before?.config ?? null, after: parsed.data });
  return { version, config: parsed.data };
}

export async function createDefaultConfig(tx: Tx, ctx: TenantContext, config: BranchConfig): Promise<void> {
  await repo.insertSettingsVersion(tx, ctx, config, staffId(ctx));
}

// ── Org settings ────────────────────────────────────────────────────────────
export const orgConfigSchema = z.object({ modules: z.partialRecord(z.enum(FLAG_KEYS), z.boolean()).default({}) });
export type OrgConfig = z.infer<typeof orgConfigSchema>;

export async function getOrgConfig(orgId: string): Promise<OrgConfig> {
  const row = await repo.readOrgSettings(orgId);
  const parsed = orgConfigSchema.safeParse(row?.config ?? {});
  if (!parsed.success) log.error('org settings invalid; defaults used', { org_id: orgId });
  return parsed.success ? parsed.data : { modules: {} };
}

export async function saveOrgConfig(tx: Tx, ctx: TenantContext, next: OrgConfig): Promise<void> {
  await saveOrgPart(tx, ctx, orgConfigSchema.parse(next));
}

/** The restaurant's own look (D-92), with the standard look wherever nothing valid is stored. */
export async function getDesign(ctx: TenantContext, conn: Conn = db()): Promise<Design> {
  return memo(ctx, 'design', async () => {
    const row = await repo.readOrgSettings(ctx.orgId, conn);
    const { value, problems } = readDesign((row?.config as { design?: unknown } | undefined)?.design);
    if (problems.length) log.error('restaurant look has invalid fields; defaults used', { org_id: ctx.orgId, fields: problems.join(',') });
    return value;
  });
}

export async function saveDesign(tx: Tx, ctx: TenantContext, next: unknown): Promise<Design> {
  const parsed = designSchema.safeParse(next);
  if (!parsed.success) throw invalid('This look is not valid', { issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) });
  await saveOrgPart(tx, ctx, { design: parsed.data });
  return parsed.data;
}

/** Features and the look share one row: each save replaces only its own part. */
async function saveOrgPart(tx: Tx, ctx: TenantContext, part: Partial<OrgConfig> & { design?: Design }): Promise<void> {
  const before = (await repo.readOrgSettings(ctx.orgId, tx))?.config as Record<string, unknown> | undefined;
  await repo.mergeOrgSettings(tx, ctx.orgId, part);
  ctx.cache.clear();
  await writeAudit(tx, ctx, { action: 'org_settings.save', entityType: 'org_settings', entityId: ctx.orgId, before: before ? Object.fromEntries(Object.keys(part).map((k) => [k, before[k] ?? null])) : null, after: part });
}

// ── Flag sources (registered in src/bootstrap) ──────────────────────────────
export async function orgFlags(orgId: string): Promise<FlagMap> {
  return (await getOrgConfig(orgId)).modules;
}

export async function branchFlags(ctx: TenantContext): Promise<FlagMap> {
  if (!ctx.branchId) return {};
  return branchFlagsFromConfig((await getConfig(ctx)).config);
}
