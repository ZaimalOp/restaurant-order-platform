import 'server-only';
import { writeAudit, writePlatformAudit } from '@/core/audit';
import { withTx, type Tx } from '@/core/db';
import { AppError, notFound } from '@/core/errors';
import { signal } from '@/core/realtime';
import { requireBranch, type BranchContext, type TenantContext } from '@/core/tenant';
import { applyPatch, createDefaultConfig, DEFAULT_BRANCH_CONFIG, getConfig, PRESETS, saveConfig, type BranchConfig, type ConfigPatch, type PresetKey } from '@/modules/config';
import { createTableTx, saveAreaTx } from '@/modules/floor';
import { provisionStaff, seedRoles, type NewStaff } from '@/modules/identity';
import { createVersion, saveStationTx } from '@/modules/menu';
import { assertWithinLimit, findBranch, insertBranch, insertOrg, listBranches, mirrorBusinessDay, setMenuVersion, toBranchRef, type BranchRow, type NewOrg, type OrgRow } from '@/modules/platform';
import { platformContext, type RequestMeta } from './context';

/** New config version + mirrored business-day columns on the branch (D-29). */
export async function saveBranchConfig(ctx: BranchContext, next: unknown): Promise<{ version: number; config: BranchConfig }> {
  return withTx(async (tx) => {
    const saved = await saveConfig(tx, ctx, next);
    await mirrorBusinessDay(tx, ctx, saved.config.businessDay.startsAt, saved.config.businessDay.timezone);
    await signal(tx, ctx, 'config', 'branch', ctx.branchId);
    return saved;
  });
}

export async function patchBranchConfig(ctx: BranchContext, patch: ConfigPatch): Promise<{ version: number; config: BranchConfig }> {
  const { config } = await getConfig(ctx);
  return saveBranchConfig(ctx, applyPatch(config, patch));
}

export async function applyPreset(ctx: BranchContext, preset: PresetKey): Promise<{ version: number; config: BranchConfig }> {
  return patchBranchConfig(ctx, PRESETS[preset] as ConfigPatch);
}

export async function resetConfigSection(ctx: BranchContext, section: keyof BranchConfig): Promise<{ version: number; config: BranchConfig }> {
  const { config } = await getConfig(ctx);
  return saveBranchConfig(ctx, { ...config, [section]: DEFAULT_BRANCH_CONFIG[section] });
}

/** Publishes one branch. Other branches keep their own version (§3.2). */
export async function publishMenu(ctx: BranchContext): Promise<{ version: number; items: number }> {
  return withTx(async (tx) => {
    const v = await createVersion(tx, ctx);
    await setMenuVersion(tx, ctx, v.id);
    await writeAudit(tx, ctx, {
      action: 'menu.publish',
      entityType: 'menu_version',
      entityId: v.id,
      after: { version: v.version, items: v.items, added: v.diff.added.length, removed: v.diff.removed.length, priceChanged: v.diff.priceChanged.length, edited: v.diff.edited.length },
    });
    await signal(tx, ctx, 'menu', 'menu_version', v.id);
    return { version: v.version, items: v.items };
  });
}

// ── Branches and restaurants ────────────────────────────────────────────────
export interface NewBranchInput {
  id?: string;
  slug: string;
  name: string;
  address?: string | null;
  phone?: string | null;
  preset?: PresetKey;
  configPatch?: ConfigPatch;
  stationName?: string;
}

async function branchTx(tx: Tx, ctx: TenantContext, i: NewBranchInput): Promise<{ branch: BranchRow; ctx: BranchContext }> {
  const config = applyPatch(applyPatch(DEFAULT_BRANCH_CONFIG, (i.preset ? PRESETS[i.preset] : {}) as ConfigPatch), i.configPatch ?? {});
  const branch = await insertBranch(tx, {
    id: i.id,
    orgId: ctx.orgId,
    slug: i.slug,
    name: i.name,
    address: i.address ?? null,
    phone: i.phone ?? null,
    timezone: config.businessDay.timezone,
    businessDayStartsAt: config.businessDay.startsAt,
  });
  const bctx = requireBranch({ ...ctx, branchId: branch.id, branch: toBranchRef(branch), cache: new Map() });
  await createDefaultConfig(tx, bctx, config);
  await saveStationTx(tx, bctx, { name: i.stationName ?? 'Kitchen', isDefault: true });
  await writeAudit(tx, bctx, { action: 'branch.create', entityType: 'branch', entityId: branch.id, after: branch });
  return { branch, ctx: bctx };
}

export async function createBranch(ctx: TenantContext, i: NewBranchInput): Promise<BranchRow> {
  await assertWithinLimit(ctx.orgId, 'branches', (await listBranches(ctx.orgId)).length);
  return (await withTx((tx) => branchTx(tx, ctx, i))).branch;
}

export interface CreateRestaurantInput {
  org: NewOrg;
  branch: NewBranchInput;
  owner: Omit<NewStaff, 'roleKey' | 'branchId'>;
  staff?: NewStaff[];
  areas?: { nameEn: string; nameUr?: string | null; prefix: string; from: number; count: number; seats: number }[];
}

/** The wizard's command: org, roles, branch, config, owner, areas, tables, QR codes — all or nothing. */
export async function createRestaurant(actor: { userId: string; name: string }, meta: RequestMeta, i: CreateRestaurantInput): Promise<{ org: OrgRow; branch: BranchRow }> {
  return withTx(async (tx) => {
    const org = await insertOrg(tx, i.org);
    await seedRoles(tx, org.id);
    const ctx: TenantContext = {
      orgId: org.id,
      org: { id: org.id, slug: org.slug, name: org.name, status: org.status, isDemo: org.isDemo },
      branchId: null,
      branch: null,
      actor: { type: 'platform', userId: actor.userId, name: actor.name },
      permissions: new Set(),
      requestId: meta.requestId,
      ipHash: meta.ipHash,
      cache: new Map(),
    };
    const { branch, ctx: bctx } = await branchTx(tx, ctx, i.branch);
    await provisionStaff(tx, org.id, { ...i.owner, roleKey: 'org_owner', branchId: null }, actor.userId);
    for (const s of i.staff ?? []) await provisionStaff(tx, org.id, { ...s, branchId: s.roleKey === 'org_owner' || s.roleKey === 'org_admin' ? null : branch.id }, actor.userId);
    let sort = 0;
    for (const [n, a] of (i.areas ?? []).entries()) {
      const area = await saveAreaTx(tx, bctx, { nameEn: a.nameEn, nameUr: a.nameUr, sortOrder: n });
      for (let k = 0; k < a.count; k++) await createTableTx(tx, bctx, { areaId: area.id, label: `${a.prefix}${a.from + k}`, seats: a.seats, sortOrder: sort++ });
    }
    await writePlatformAudit(tx, actor, { action: 'org.create', entityType: 'organization', entityId: org.id, orgId: org.id, after: { slug: org.slug, name: org.name, plan: i.org.planCode } });
    return { org, branch };
  });
}

/** Founder opens a context on a branch (wizard steps after creation). */
export async function founderBranchContext(actor: { userId: string; name: string }, orgId: string, branchId: string, meta: RequestMeta): Promise<BranchContext> {
  if (!(await findBranch(orgId, branchId))) throw notFound('Branch not found');
  return requireBranch(await platformContext(actor, orgId, branchId, meta));
}

/** Go live: checks the essentials, then lets guests order. */
export async function goLive(ctx: BranchContext): Promise<void> {
  const branch = await findBranch(ctx.orgId, ctx.branchId);
  if (!branch?.currentMenuVersionId) throw new AppError('VALIDATION', 'Publish a menu first');
  await patchBranchConfig(ctx, { ordering: { qrOrderingEnabled: true } });
}
