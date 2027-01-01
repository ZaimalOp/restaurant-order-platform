import 'server-only';
import { writeAudit } from '@/core/audit';
import { db, withTx, type Conn, type Tx } from '@/core/db';
import { AppError, invalid, notFound } from '@/core/errors';
import { signal } from '@/core/realtime';
import { requireBranch, type TenantContext } from '@/core/tenant';
import { clock } from '@/core/time';
import { getConfig } from '@/modules/config';
import { findBranch } from '@/modules/platform';
import { diffSnapshots, resolveSnapshot, type MenuDiff, type MenuSnapshot } from './domain/snapshot';
import * as repo from './repo';

/** Published versions never change, so they are kept in memory by id. Publishing one branch touches no other. */
const snapshots = new Map<string, MenuSnapshot>();
const MAX_CACHED = 200;

export interface CurrentMenu {
  versionId: string;
  version: number;
  snapshot: MenuSnapshot;
}

export async function getMenuVersion(ctx: TenantContext, id: string, conn: Conn = db()): Promise<CurrentMenu | null> {
  const key = `${ctx.branchId}:${id}`;
  const hit = snapshots.get(key);
  if (hit) return { versionId: id, version: 0, snapshot: hit };
  const row = await repo.getVersion(ctx, id, conn);
  if (!row) return null;
  if (snapshots.size >= MAX_CACHED) snapshots.delete(snapshots.keys().next().value as string);
  snapshots.set(key, row.snapshot as MenuSnapshot);
  return { versionId: row.id, version: row.version, snapshot: row.snapshot as MenuSnapshot };
}

/** What guests see now. Null until the branch publishes its first menu. */
export async function currentMenu(ctx: TenantContext, conn: Conn = db()): Promise<CurrentMenu | null> {
  const b = requireBranch(ctx);
  const branch = await findBranch(b.orgId, b.branchId, conn);
  if (!branch?.currentMenuVersionId) return null;
  const menu = await getMenuVersion(ctx, branch.currentMenuVersionId, conn);
  // Timed deals follow the branch's own clock, also when its time zone changed after the menu was published (D-89).
  return !menu || menu.snapshot.tz === branch.timezone ? menu : { ...menu, snapshot: { ...menu.snapshot, tz: branch.timezone } };
}

export async function soldOutIds(ctx: TenantContext, conn: Conn = db()): Promise<Set<string>> {
  return new Set((await repo.soldOut(ctx, clock.now(), conn)).map((r) => r.itemId));
}

export async function draftSnapshot(ctx: TenantContext, conn: Conn = db()): Promise<MenuSnapshot> {
  const [catalogue, { config }] = await Promise.all([repo.loadCatalogue(ctx, conn), getConfig(ctx, conn)]);
  return resolveSnapshot(catalogue, requireBranch(ctx).branchId, config.businessDay.timezone);
}

export async function publishPreview(ctx: TenantContext): Promise<{ diff: MenuDiff; draft: MenuSnapshot; hasPublished: boolean; changed: boolean }> {
  const [draft, live] = await Promise.all([draftSnapshot(ctx), currentMenu(ctx)]);
  const diff = diffSnapshots(live?.snapshot ?? null, draft);
  return { diff, draft, hasPublished: Boolean(live), changed: JSON.stringify(live?.snapshot ?? null) !== JSON.stringify(draft) };
}

/** Called by the publish pipeline, which also moves the branch pointer (D-12). */
export async function createVersion(tx: Tx, ctx: TenantContext): Promise<{ id: string; version: number; items: number; diff: MenuDiff }> {
  const draft = await draftSnapshot(ctx, tx);
  if (draft.items.length === 0) throw invalid('Add at least one item and one kitchen station before publishing');
  const live = await currentMenu(ctx, tx);
  const row = await repo.insertVersion(tx, ctx, draft, clock.now());
  return { id: row.id, version: row.version, items: draft.items.length, diff: diffSnapshots(live?.snapshot ?? null, draft) };
}

// ── Catalogue commands ──────────────────────────────────────────────────────
type Kind = 'category' | 'item' | 'modifier_group' | 'station' | 'override' | 'route' | 'deal';
async function audited<T extends { id?: string } | void>(ctx: TenantContext, action: string, kind: Kind, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return withTx(async (tx) => {
    const out = await fn(tx);
    await writeAudit(tx, ctx, { action, entityType: kind, entityId: out && typeof out === 'object' ? (out.id ?? null) : null, after: out ?? null });
    if (ctx.branchId && (kind === 'station' || kind === 'route')) await signal(tx, ctx, 'menu', kind);
    return out;
  });
}

/** Branch-only rows may be created only for the branch in the context. */
function scopeBranch(ctx: TenantContext, branchId: string | null | undefined): string | null {
  if (!branchId) return null;
  if (branchId !== ctx.branchId) throw notFound('Branch not found');
  return branchId;
}

export const saveCategory = (ctx: TenantContext, i: repo.CategoryInput) => audited(ctx, i.id ? 'menu.category.update' : 'menu.category.create', 'category', (tx) => repo.saveCategory(tx, ctx, { ...i, branchId: scopeBranch(ctx, i.branchId) }));

export const archiveCategory = (ctx: TenantContext, id: string) =>
  audited(ctx, 'menu.category.archive', 'category', async (tx) => {
    if ((await repo.countLiveItems(tx, ctx, id)) > 0) throw new AppError('VALIDATION', 'Move or archive the items in this category first');
    return repo.archiveCategory(tx, ctx, id, clock.now());
  });

export const saveItem = (ctx: TenantContext, i: repo.ItemInput) => audited(ctx, i.id ? 'menu.item.update' : 'menu.item.create', 'item', (tx) => repo.saveItem(tx, ctx, { ...i, branchId: scopeBranch(ctx, i.branchId) }, clock.now()));
export const archiveItem = (ctx: TenantContext, id: string) => audited(ctx, 'menu.item.archive', 'item', (tx) => repo.archiveItem(tx, ctx, id, clock.now()));
export const setItemImage = (ctx: TenantContext, id: string, path: string | null) => audited(ctx, 'menu.item.image', 'item', (tx) => repo.setItemImage(tx, ctx, id, path));
export const bulkPrices = (ctx: TenantContext, changes: { itemId: string; basePricePaisa: number }[]) =>
  withTx(async (tx) => {
    await repo.bulkPrices(tx, ctx, changes);
    await writeAudit(tx, ctx, { action: 'menu.bulk_price', entityType: 'item', after: changes });
  });

/** Timed deals go live with the next publish, like every other menu change (D-58). */
function checkDeal(i: repo.DealInput): repo.DealInput {
  if (!i.itemIds.length && !i.categoryIds.length) throw invalid('Choose at least one item or category');
  if ((i.fromTime === null) !== (i.toTime === null)) throw invalid('Give both a start and an end time, or neither');
  if (i.fromTime && i.fromTime === i.toTime) throw invalid('Start and end time are the same');
  return i;
}
export const saveDeal = (ctx: TenantContext, i: repo.DealInput) => audited(ctx, i.id ? 'menu.deal.update' : 'menu.deal.create', 'deal', (tx) => repo.saveDeal(tx, ctx, { ...checkDeal(i), branchId: scopeBranch(ctx, i.branchId) }));
export const archiveDeal = (ctx: TenantContext, id: string) => audited(ctx, 'menu.deal.archive', 'deal', (tx) => repo.archiveDeal(tx, ctx, id, clock.now()));

function checkGroup(i: repo.GroupInput): repo.GroupInput {
  if (i.options.length === 0) throw invalid('Add at least one option');
  if (i.maxSelect < Math.max(1, i.minSelect)) throw invalid('Maximum must be at least the minimum');
  if (i.minSelect > i.options.length) throw invalid('Minimum is larger than the number of options');
  return i;
}
export const saveGroup = (ctx: TenantContext, i: repo.GroupInput) => audited(ctx, i.id ? 'menu.group.update' : 'menu.group.create', 'modifier_group', (tx) => repo.saveGroup(tx, ctx, checkGroup(i), clock.now()));
export const archiveGroup = (ctx: TenantContext, id: string) => audited(ctx, 'menu.group.archive', 'modifier_group', (tx) => repo.archiveGroup(tx, ctx, id, clock.now()));

export const saveOverride = (ctx: TenantContext, i: Parameters<typeof repo.saveOverride>[2]) =>
  withTx(async (tx) => {
    const row = await repo.saveOverride(tx, ctx, i);
    await writeAudit(tx, ctx, { action: 'menu.override', entityType: 'item', entityId: i.itemId, after: row });
    return row;
  });

export const saveStation = (ctx: TenantContext, i: Parameters<typeof repo.saveStation>[2]) => audited(ctx, i.id ? 'station.update' : 'station.create', 'station', (tx) => repo.saveStation(tx, ctx, i));
export const archiveStation = (ctx: TenantContext, id: string) =>
  audited(ctx, 'station.archive', 'station', async (tx) => {
    const all = await repo.listStations(ctx, tx);
    const target = all.find((s) => s.id === id);
    if (!target) throw notFound('Station not found');
    if (target.isDefault) throw invalid('Choose another default station first');
    return repo.archiveStation(tx, ctx, id, clock.now());
  });
export const setRoute = (ctx: TenantContext, i: Parameters<typeof repo.setRoute>[2]) =>
  withTx(async (tx) => {
    await repo.setRoute(tx, ctx, i);
    await writeAudit(tx, ctx, { action: 'menu.route', entityType: 'route', after: i });
  });

/** Live: no publish needed. Runs inside the caller's transaction when one is given. */
export async function setAvailabilityTx(tx: Tx, ctx: TenantContext, itemId: string, available: boolean, until: Date | null): Promise<void> {
  await repo.setAvailability(tx, ctx, itemId, available, until);
  await writeAudit(tx, ctx, { action: available ? 'menu.available' : 'menu.sold_out', entityType: 'item', entityId: itemId });
  await signal(tx, ctx, 'menu', 'item', itemId);
}
export const setAvailability = (ctx: TenantContext, itemId: string, available: boolean, until: Date | null = null) => withTx((tx) => setAvailabilityTx(tx, ctx, itemId, available, until));
