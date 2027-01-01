import 'server-only';
import { writeAudit, writePlatformAudit } from '@/core/audit';
import { withTx, type Tx } from '@/core/db';
import { AppError, notFound } from '@/core/errors';
import { signal } from '@/core/realtime';
import { COUNTRIES, mainTimeZone, type CountryCode } from '@/core/region';
import { requireBranch, type BranchContext, type TenantContext } from '@/core/tenant';
import { applyPatch, branchDefaults, createDefaultConfig, DEFAULT_DESIGN, defaultBranchConfig, getConfig, moveDefaults, PRESETS, saveConfig, saveDesign, STYLES, withStyle, type BranchConfig, type ConfigPatch, type PresetKey, type StyleKey } from '@/modules/config';
import { createTableTx, saveAreaTx } from '@/modules/floor';
import { provisionStaff, seedRoles, type NewStaff } from '@/modules/identity';
import { createVersion, saveStationTx } from '@/modules/menu';
import { orgHasOrders } from '@/modules/ordering';
import { assertWithinLimit, findBranch, insertBranch, insertOrg, listBranches, mirrorBusinessDay, setMenuVersion, setOrgCountry, toBranchRef, toOrgRef, type BranchRow, type NewOrg, type OrgRow } from '@/modules/platform';
import { platformContext, type RequestMeta } from './context';

/** New config version + mirrored business-day columns on the branch (D-29). */
export async function saveBranchConfig(ctx: BranchContext, next: unknown): Promise<{ version: number; config: BranchConfig }> {
  return withTx((tx) => saveConfigTx(tx, ctx, next));
}

async function saveConfigTx(tx: Tx, ctx: BranchContext, next: unknown): Promise<{ version: number; config: BranchConfig }> {
  const saved = await saveConfig(tx, ctx, next);
  await mirrorBusinessDay(tx, ctx, saved.config.businessDay.startsAt, saved.config.businessDay.timezone);
  await signal(tx, ctx, 'config', 'branch', ctx.branchId);
  return saved;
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
  return saveBranchConfig(ctx, { ...config, [section]: branchDefaults(ctx)[section] });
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
  /** One of its country's time zones (D-89); the country's main one when left out. */
  timeZone?: string;
  stationName?: string;
}

async function branchTx(tx: Tx, ctx: TenantContext, i: NewBranchInput): Promise<{ branch: BranchRow; ctx: BranchContext }> {
  const timeZone = i.timeZone ?? mainTimeZone(ctx.org.country);
  if (!COUNTRIES[ctx.org.country].timeZones.includes(timeZone)) throw new AppError('VALIDATION', 'This time zone is not in the restaurant’s country', { field: 'timeZone' });
  const config = applyPatch(applyPatch(defaultBranchConfig({ currency: ctx.org.currency, timeZone }), (i.preset ? PRESETS[i.preset] : {}) as ConfigPatch), i.configPatch ?? {});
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
  const have = await listBranches(ctx.orgId);
  await assertWithinLimit(ctx.orgId, 'branches', have.length);
  // A new branch is most likely near the first one.
  const near = have.map((b) => b.timezone).find((z) => COUNTRIES[ctx.org.country].timeZones.includes(z));
  return (await withTx((tx) => branchTx(tx, ctx, { ...i, timeZone: i.timeZone ?? near }))).branch;
}

export interface CreateRestaurantInput {
  /** A ready-made look to start with (D-92). A colour in `org` wins over the style's own. */
  style?: StyleKey;
  org: NewOrg;
  branch: NewBranchInput;
  owner: Omit<NewStaff, 'roleKey' | 'branchId'>;
  staff?: NewStaff[];
  areas?: { nameEn: string; nameUr?: string | null; prefix: string; from: number; count: number; seats: number }[];
}

/** The wizard's command: org, roles, branch, config, owner, areas, tables, QR codes — all or nothing. */
export async function createRestaurant(actor: { userId: string; name: string }, meta: RequestMeta, i: CreateRestaurantInput): Promise<{ org: OrgRow; branch: BranchRow }> {
  return withTx(async (tx) => {
    const style = i.style ? STYLES[i.style] : null;
    const org = await insertOrg(tx, { ...i.org, ...(style ? { brandColor: i.org.brandColor ?? style.color, accentColor: style.accent, surface: style.surface } : {}) });
    await seedRoles(tx, org.id);
    const ctx: TenantContext = {
      orgId: org.id,
      org: toOrgRef(org),
      branchId: null,
      branch: null,
      actor: { type: 'platform', userId: actor.userId, name: actor.name },
      permissions: new Set(),
      requestId: meta.requestId,
      ipHash: meta.ipHash,
      cache: new Map(),
    };
    if (i.style) await saveDesign(tx, ctx, withStyle(DEFAULT_DESIGN, i.style));
    const { branch, ctx: bctx } = await branchTx(tx, ctx, i.branch);
    await provisionStaff(tx, org.id, { ...i.owner, roleKey: 'org_owner', branchId: null }, actor.userId);
    for (const s of i.staff ?? []) await provisionStaff(tx, org.id, { ...s, branchId: s.roleKey === 'org_owner' || s.roleKey === 'org_admin' ? null : branch.id }, actor.userId);
    let sort = 0;
    for (const [n, a] of (i.areas ?? []).entries()) {
      const area = await saveAreaTx(tx, bctx, { nameEn: a.nameEn, nameUr: a.nameUr, sortOrder: n });
      for (let k = 0; k < a.count; k++) await createTableTx(tx, bctx, { areaId: area.id, label: `${a.prefix}${a.from + k}`, seats: a.seats, sortOrder: sort++ });
    }
    await writePlatformAudit(tx, actor, { action: 'org.create', entityType: 'organization', entityId: org.id, orgId: org.id, after: { slug: org.slug, name: org.name, plan: i.org.planCode, country: org.country } });
    return { org, branch };
  });
}

/**
 * Moves a restaurant to another country, its currency and a time zone there (D-89): for a trial made with the wrong
 * one. Only before its first order, because past orders and bills are in the old money. Numbers typed on the menu stay
 * as they are and are then read in the new currency.
 */
export async function changeCountry(actor: { userId: string; name: string }, meta: RequestMeta, i: { orgId: string; country: CountryCode; timeZone: string }): Promise<void> {
  if (!COUNTRIES[i.country].timeZones.includes(i.timeZone)) throw new AppError('VALIDATION', 'This time zone is not in that country', { field: 'timeZone' });
  const ctx = await platformContext(actor, i.orgId, null, meta);
  if (ctx.org.isDemo) throw new AppError('CONFLICT', 'The demo restaurant stays in Pakistan');
  const branches = await listBranches(i.orgId);
  const before = await Promise.all(branches.map(async (b) => {
    const bctx = await founderBranchContext(actor, i.orgId, b.id, meta);
    return { bctx, config: (await getConfig(bctx)).config };
  }));
  await withTx(async (tx) => {
    const org = await setOrgCountry(tx, actor, i.orgId, i.country);
    if (await orgHasOrders(ctx, tx)) throw new AppError('CONFLICT', 'This restaurant has taken orders, so its currency is fixed');
    for (const { bctx, config } of before) {
      const to = defaultBranchConfig({ currency: org.currency, timeZone: i.timeZone });
      const next = moveDefaults(config, branchDefaults(bctx), to);
      await saveConfigTx(tx, { ...bctx, org: toOrgRef(org), cache: new Map() }, { ...next, businessDay: { ...next.businessDay, timezone: i.timeZone } });
    }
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
