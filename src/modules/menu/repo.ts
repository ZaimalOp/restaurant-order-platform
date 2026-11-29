import 'server-only';
import { and, asc, desc, eq, inArray, isNull, or, sql } from 'drizzle-orm';

import { db, one, type Conn, type Tx } from '@/core/db';
import { notFound } from '@/core/errors';
import { requireBranch, staffId, type TenantContext } from '@/core/tenant';
import type { Catalogue, MenuSnapshot } from './domain/snapshot';
import {
  branchItemOverrides,
  itemAvailability,
  itemModifierGroups,
  kitchenStations,
  menuCategories,
  menuDeals,
  menuDealTargets,
  menuItemPairings,
  menuItems,
  menuItemVariants,
  menuVersions,
  modifierGroups,
  modifierOptions,
  stationRoutes,
} from './schema';

const here = (ctx: TenantContext, col: typeof menuItems.branchId | typeof menuCategories.branchId) => (ctx.branchId ? or(isNull(col), eq(col, ctx.branchId)) : undefined);

/** The whole draft catalogue of an org, limited to one branch when the context has one. */
export async function loadCatalogue(ctx: TenantContext, conn: Conn = db()): Promise<Catalogue> {
  const o = ctx.orgId;
  const [categories, items, variants, groups, options, itemGroups, overrides, stations, routes, pairings, deals, dealTargets] = await Promise.all([
    conn.select().from(menuCategories).where(and(eq(menuCategories.orgId, o), isNull(menuCategories.archivedAt), here(ctx, menuCategories.branchId))).orderBy(asc(menuCategories.sortOrder), asc(menuCategories.createdAt)),
    conn.select().from(menuItems).where(and(eq(menuItems.orgId, o), isNull(menuItems.archivedAt), here(ctx, menuItems.branchId))).orderBy(asc(menuItems.sortOrder), asc(menuItems.createdAt)),
    conn.select().from(menuItemVariants).where(and(eq(menuItemVariants.orgId, o), isNull(menuItemVariants.archivedAt))),
    conn.select().from(modifierGroups).where(and(eq(modifierGroups.orgId, o), isNull(modifierGroups.archivedAt))).orderBy(asc(modifierGroups.nameEn)),
    conn.select().from(modifierOptions).where(and(eq(modifierOptions.orgId, o), isNull(modifierOptions.archivedAt))),
    conn.select().from(itemModifierGroups).where(eq(itemModifierGroups.orgId, o)),
    ctx.branchId ? conn.select().from(branchItemOverrides).where(and(eq(branchItemOverrides.orgId, o), eq(branchItemOverrides.branchId, ctx.branchId))) : Promise.resolve([]),
    ctx.branchId ? listStations(ctx, conn) : Promise.resolve([]),
    ctx.branchId ? conn.select().from(stationRoutes).where(and(eq(stationRoutes.orgId, o), eq(stationRoutes.branchId, ctx.branchId))) : Promise.resolve([]),
    conn.select().from(menuItemPairings).where(eq(menuItemPairings.orgId, o)),
    conn
      .select()
      .from(menuDeals)
      .where(and(eq(menuDeals.orgId, o), isNull(menuDeals.archivedAt), ctx.branchId ? or(isNull(menuDeals.branchId), eq(menuDeals.branchId, ctx.branchId)) : undefined))
      .orderBy(asc(menuDeals.sortOrder), asc(menuDeals.createdAt)),
    conn.select().from(menuDealTargets).where(eq(menuDealTargets.orgId, o)),
  ]);
  return {
    categories: categories.map((c) => ({ ...c, schedule: c.schedule ?? null })),
    items,
    variants,
    groups,
    options,
    itemGroups,
    overrides: overrides.map((x) => ({ ...x, variantPrices: x.variantPrices ?? null })),
    stations,
    routes,
    pairings,
    deals,
    dealTargets,
  };
}

// ── Categories ──────────────────────────────────────────────────────────────
export interface CategoryInput {
  id?: string;
  branchId?: string | null;
  nameEn: string;
  nameUr?: string | null;
  sortOrder?: number;
  schedule?: { from: string; to: string } | null;
}
export async function saveCategory(tx: Tx, ctx: TenantContext, i: CategoryInput) {
  const values = { branchId: i.branchId ?? null, nameEn: i.nameEn, nameUr: i.nameUr ?? null, schedule: i.schedule ?? null, ...(i.sortOrder === undefined ? {} : { sortOrder: i.sortOrder }) };
  if (i.id) return one(await tx.update(menuCategories).set(values).where(and(eq(menuCategories.orgId, ctx.orgId), eq(menuCategories.id, i.id), here(ctx, menuCategories.branchId))).returning(), 'Category not found');
  return (await tx.insert(menuCategories).values({ orgId: ctx.orgId, ...values }).returning())[0];
}
export async function archiveCategory(tx: Tx, ctx: TenantContext, id: string, at: Date) {
  return one(await tx.update(menuCategories).set({ archivedAt: at }).where(and(eq(menuCategories.orgId, ctx.orgId), eq(menuCategories.id, id))).returning(), 'Category not found');
}
export async function countLiveItems(conn: Conn, ctx: TenantContext, categoryId: string): Promise<number> {
  const [r] = await conn.select({ n: sql<number>`count(*)::int` }).from(menuItems).where(and(eq(menuItems.orgId, ctx.orgId), eq(menuItems.categoryId, categoryId), isNull(menuItems.archivedAt)));
  return r.n;
}

// ── Items ───────────────────────────────────────────────────────────────────
export interface VariantInput {
  id?: string;
  nameEn: string;
  nameUr?: string | null;
  pricePaisa: number;
  isDefault?: boolean;
}
export interface ItemInput {
  id?: string;
  branchId?: string | null;
  categoryId: string;
  nameEn: string;
  nameUr?: string | null;
  descriptionEn?: string | null;
  descriptionUr?: string | null;
  basePricePaisa: number;
  imagePath?: string | null;
  spiceLevel?: number | null;
  isVegetarian?: boolean | null;
  containsEn?: string | null;
  containsUr?: string | null;
  tags?: string[];
  aliases?: string[];
  prepMinutesEstimate?: number | null;
  sortOrder?: number;
  urduIsDraft?: boolean;
  variants?: VariantInput[];
  modifierGroupIds?: string[];
  compareAtPaisa?: number | null;
  /** "Goes well with", best first; at most three (D-58). */
  pairedItemIds?: string[];
}

export async function getItem(ctx: TenantContext, id: string, conn: Conn = db()) {
  // In a branch, another branch's private items do not exist.
  return one(await conn.select().from(menuItems).where(and(eq(menuItems.orgId, ctx.orgId), eq(menuItems.id, id), here(ctx, menuItems.branchId))), 'Item not found');
}

export async function saveItem(tx: Tx, ctx: TenantContext, i: ItemInput, at: Date) {
  // Composite FKs would refuse a foreign category too; this gives a clean NOT_FOUND.
  one(await tx.select({ id: menuCategories.id }).from(menuCategories).where(and(eq(menuCategories.orgId, ctx.orgId), eq(menuCategories.id, i.categoryId))), 'Category not found');
  const { id, variants, modifierGroupIds, pairedItemIds, ...rest } = i;
  const values = {
    ...rest,
    branchId: i.branchId ?? null,
    nameUr: i.nameUr || null,
    descriptionEn: i.descriptionEn || null,
    descriptionUr: i.descriptionUr || null,
    containsEn: i.containsEn || null,
    containsUr: i.containsUr || null,
    tags: i.tags ?? [],
    aliases: i.aliases ?? [],
  };
  const item = id
    ? one(await tx.update(menuItems).set(values).where(and(eq(menuItems.orgId, ctx.orgId), eq(menuItems.id, id), here(ctx, menuItems.branchId))).returning(), 'Item not found')
    : (await tx.insert(menuItems).values({ orgId: ctx.orgId, ...values }).returning())[0];

  if (variants) {
    const keep = variants.map((v) => v.id).filter((x): x is string => Boolean(x));
    await tx
      .update(menuItemVariants)
      .set({ archivedAt: at })
      .where(and(eq(menuItemVariants.orgId, ctx.orgId), eq(menuItemVariants.itemId, item.id), isNull(menuItemVariants.archivedAt), keep.length ? sql`${menuItemVariants.id} not in (${sql.join(keep.map((k) => sql`${k}::uuid`), sql`, `)})` : undefined));
    for (const [n, v] of variants.entries()) {
      const vals = { nameEn: v.nameEn, nameUr: v.nameUr || null, pricePaisa: v.pricePaisa, isDefault: v.isDefault ?? n === 0, sortOrder: n, archivedAt: null };
      if (v.id) one(await tx.update(menuItemVariants).set(vals).where(and(eq(menuItemVariants.orgId, ctx.orgId), eq(menuItemVariants.itemId, item.id), eq(menuItemVariants.id, v.id))).returning(), 'Size not found');
      else await tx.insert(menuItemVariants).values({ orgId: ctx.orgId, itemId: item.id, ...vals });
    }
  }
  if (pairedItemIds) await setPairings(tx, ctx, item.id, pairedItemIds);
  if (modifierGroupIds) {
    await tx.delete(itemModifierGroups).where(and(eq(itemModifierGroups.orgId, ctx.orgId), eq(itemModifierGroups.itemId, item.id)));
    if (modifierGroupIds.length) await tx.insert(itemModifierGroups).values([...new Set(modifierGroupIds)].map((groupId, sortOrder) => ({ orgId: ctx.orgId, itemId: item.id, groupId, sortOrder })));
  }
  return item;
}

/** "Goes well with" for one item: replaces the list, best first, at most three (D-58). */
export async function setPairings(tx: Tx, ctx: TenantContext, itemId: string, ids: string[]) {
  const wanted = [...new Set(ids)].filter((x) => x !== itemId).slice(0, 3);
  if (wanted.length) {
    const found = await tx.select({ id: menuItems.id }).from(menuItems).where(and(eq(menuItems.orgId, ctx.orgId), inArray(menuItems.id, wanted), isNull(menuItems.archivedAt)));
    if (found.length !== wanted.length) throw notFound('Paired item not found');
  }
  await tx.delete(menuItemPairings).where(and(eq(menuItemPairings.orgId, ctx.orgId), eq(menuItemPairings.itemId, itemId)));
  if (wanted.length) await tx.insert(menuItemPairings).values(wanted.map((pairedItemId, sortOrder) => ({ orgId: ctx.orgId, itemId, pairedItemId, sortOrder })));
}

export async function archiveItem(tx: Tx, ctx: TenantContext, id: string, at: Date) {
  return one(await tx.update(menuItems).set({ archivedAt: at }).where(and(eq(menuItems.orgId, ctx.orgId), eq(menuItems.id, id), here(ctx, menuItems.branchId))).returning(), 'Item not found');
}

export async function setItemImage(tx: Tx, ctx: TenantContext, id: string, imagePath: string | null) {
  return one(await tx.update(menuItems).set({ imagePath }).where(and(eq(menuItems.orgId, ctx.orgId), eq(menuItems.id, id), here(ctx, menuItems.branchId))).returning(), 'Item not found');
}

export async function bulkPrices(tx: Tx, ctx: TenantContext, changes: { itemId: string; basePricePaisa: number }[]) {
  for (const c of changes) one(await tx.update(menuItems).set({ basePricePaisa: c.basePricePaisa }).where(and(eq(menuItems.orgId, ctx.orgId), eq(menuItems.id, c.itemId))).returning({ id: menuItems.id }), 'Item not found');
}

// ── Timed deals (D-58) ──────────────────────────────────────────────────────
export interface DealInput {
  id?: string;
  branchId?: string | null;
  nameEn: string;
  nameUr?: string | null;
  rateBps: number;
  days: string[];
  fromTime: string | null;
  toTime: string | null;
  active: boolean;
  itemIds: string[];
  categoryIds: string[];
}
export async function saveDeal(tx: Tx, ctx: TenantContext, i: DealInput) {
  const items = [...new Set(i.itemIds)];
  const cats = [...new Set(i.categoryIds)];
  if (items.length) {
    const found = await tx.select({ id: menuItems.id }).from(menuItems).where(and(eq(menuItems.orgId, ctx.orgId), inArray(menuItems.id, items)));
    if (found.length !== items.length) throw notFound('Item not found');
  }
  if (cats.length) {
    const found = await tx.select({ id: menuCategories.id }).from(menuCategories).where(and(eq(menuCategories.orgId, ctx.orgId), inArray(menuCategories.id, cats)));
    if (found.length !== cats.length) throw notFound('Category not found');
  }
  const values = { branchId: i.branchId ?? null, nameEn: i.nameEn, nameUr: i.nameUr || null, rateBps: i.rateBps, days: i.days, fromTime: i.fromTime, toTime: i.toTime, active: i.active };
  const deal = i.id
    ? one(await tx.update(menuDeals).set(values).where(and(eq(menuDeals.orgId, ctx.orgId), eq(menuDeals.id, i.id), isNull(menuDeals.archivedAt))).returning(), 'Deal not found')
    : (await tx.insert(menuDeals).values({ orgId: ctx.orgId, ...values }).returning())[0];
  await tx.delete(menuDealTargets).where(and(eq(menuDealTargets.orgId, ctx.orgId), eq(menuDealTargets.dealId, deal.id)));
  const targets = [...items.map((itemId) => ({ itemId, categoryId: null })), ...cats.map((categoryId) => ({ itemId: null, categoryId }))];
  if (targets.length) await tx.insert(menuDealTargets).values(targets.map((t) => ({ orgId: ctx.orgId, dealId: deal.id, ...t })));
  return deal;
}
export async function archiveDeal(tx: Tx, ctx: TenantContext, id: string, at: Date) {
  return one(await tx.update(menuDeals).set({ archivedAt: at, active: false }).where(and(eq(menuDeals.orgId, ctx.orgId), eq(menuDeals.id, id))).returning(), 'Deal not found');
}

// ── Modifier groups ─────────────────────────────────────────────────────────
export interface GroupInput {
  id?: string;
  nameEn: string;
  nameUr?: string | null;
  minSelect: number;
  maxSelect: number;
  required: boolean;
  options: { id?: string; nameEn: string; nameUr?: string | null; priceDeltaPaisa: number; isDefault?: boolean }[];
}
export async function saveGroup(tx: Tx, ctx: TenantContext, i: GroupInput, at: Date) {
  const values = { nameEn: i.nameEn, nameUr: i.nameUr || null, minSelect: i.minSelect, maxSelect: i.maxSelect, required: i.required };
  const group = i.id
    ? one(await tx.update(modifierGroups).set(values).where(and(eq(modifierGroups.orgId, ctx.orgId), eq(modifierGroups.id, i.id))).returning(), 'Option group not found')
    : (await tx.insert(modifierGroups).values({ orgId: ctx.orgId, ...values }).returning())[0];
  const keep = i.options.map((o) => o.id).filter((x): x is string => Boolean(x));
  await tx
    .update(modifierOptions)
    .set({ archivedAt: at })
    .where(and(eq(modifierOptions.orgId, ctx.orgId), eq(modifierOptions.groupId, group.id), isNull(modifierOptions.archivedAt), keep.length ? sql`${modifierOptions.id} not in (${sql.join(keep.map((k) => sql`${k}::uuid`), sql`, `)})` : undefined));
  for (const [n, o] of i.options.entries()) {
    const vals = { nameEn: o.nameEn, nameUr: o.nameUr || null, priceDeltaPaisa: o.priceDeltaPaisa, isDefault: o.isDefault ?? false, sortOrder: n, archivedAt: null };
    if (o.id) one(await tx.update(modifierOptions).set(vals).where(and(eq(modifierOptions.orgId, ctx.orgId), eq(modifierOptions.groupId, group.id), eq(modifierOptions.id, o.id))).returning(), 'Option not found');
    else await tx.insert(modifierOptions).values({ orgId: ctx.orgId, groupId: group.id, ...vals });
  }
  return group;
}
export async function archiveGroup(tx: Tx, ctx: TenantContext, id: string, at: Date) {
  await tx.delete(itemModifierGroups).where(and(eq(itemModifierGroups.orgId, ctx.orgId), eq(itemModifierGroups.groupId, id)));
  return one(await tx.update(modifierGroups).set({ archivedAt: at }).where(and(eq(modifierGroups.orgId, ctx.orgId), eq(modifierGroups.id, id))).returning(), 'Option group not found');
}

// ── Branch overrides, availability ──────────────────────────────────────────
export async function saveOverride(tx: Tx, ctx: TenantContext, i: { itemId: string; pricePaisa: number | null; variantPrices?: Record<string, number> | null; hidden: boolean }) {
  const b = requireBranch(ctx);
  await getItem(ctx, i.itemId, tx);
  const values = { pricePaisa: i.pricePaisa, variantPrices: i.variantPrices && Object.keys(i.variantPrices).length ? i.variantPrices : null, hidden: i.hidden };
  const [row] = await tx
    .insert(branchItemOverrides)
    .values({ orgId: b.orgId, branchId: b.branchId, itemId: i.itemId, ...values })
    .onConflictDoUpdate({ target: [branchItemOverrides.branchId, branchItemOverrides.itemId], set: values })
    .returning();
  return row;
}

export async function setAvailability(tx: Tx, ctx: TenantContext, itemId: string, isAvailable: boolean, until: Date | null) {
  const b = requireBranch(ctx);
  await getItem(ctx, itemId, tx);
  const values = { isAvailable, unavailableUntil: isAvailable ? null : until, updatedBy: staffId(ctx) };
  await tx.insert(itemAvailability).values({ orgId: b.orgId, branchId: b.branchId, itemId, ...values }).onConflictDoUpdate({ target: [itemAvailability.branchId, itemAvailability.itemId], set: values });
}

export async function soldOut(ctx: TenantContext, at: Date, conn: Conn = db()): Promise<{ itemId: string; until: Date | null }[]> {
  const b = requireBranch(ctx);
  const rows = await conn
    .select({ itemId: itemAvailability.itemId, until: itemAvailability.unavailableUntil })
    .from(itemAvailability)
    .where(and(eq(itemAvailability.orgId, b.orgId), eq(itemAvailability.branchId, b.branchId), eq(itemAvailability.isAvailable, false)));
  return rows.filter((r) => !r.until || r.until > at);
}

// ── Stations and routing ────────────────────────────────────────────────────
export async function listStations(ctx: TenantContext, conn: Conn = db()) {
  const b = requireBranch(ctx);
  return conn
    .select()
    .from(kitchenStations)
    .where(and(eq(kitchenStations.orgId, b.orgId), eq(kitchenStations.branchId, b.branchId), isNull(kitchenStations.archivedAt)))
    .orderBy(asc(kitchenStations.sortOrder), asc(kitchenStations.createdAt));
}
export async function saveStation(tx: Tx, ctx: TenantContext, i: { id?: string; name: string; isDefault?: boolean; printEnabled?: boolean; sortOrder?: number }) {
  const b = requireBranch(ctx);
  const existing = await listStations(ctx, tx);
  const makeDefault = i.isDefault || existing.length === 0;
  if (makeDefault) await tx.update(kitchenStations).set({ isDefault: false }).where(and(eq(kitchenStations.orgId, b.orgId), eq(kitchenStations.branchId, b.branchId)));
  const values = { name: i.name, printEnabled: i.printEnabled ?? false, ...(makeDefault ? { isDefault: true } : {}), ...(i.sortOrder === undefined ? {} : { sortOrder: i.sortOrder }) };
  if (i.id) return one(await tx.update(kitchenStations).set(values).where(and(eq(kitchenStations.orgId, b.orgId), eq(kitchenStations.branchId, b.branchId), eq(kitchenStations.id, i.id))).returning(), 'Station not found');
  return (await tx.insert(kitchenStations).values({ orgId: b.orgId, branchId: b.branchId, ...values }).returning())[0];
}
export async function archiveStation(tx: Tx, ctx: TenantContext, id: string, at: Date) {
  const b = requireBranch(ctx);
  await tx.delete(stationRoutes).where(and(eq(stationRoutes.orgId, b.orgId), eq(stationRoutes.branchId, b.branchId), eq(stationRoutes.stationId, id)));
  return one(
    await tx.update(kitchenStations).set({ archivedAt: at, isDefault: false }).where(and(eq(kitchenStations.orgId, b.orgId), eq(kitchenStations.branchId, b.branchId), eq(kitchenStations.id, id))).returning(),
    'Station not found',
  );
}
export async function setRoute(tx: Tx, ctx: TenantContext, i: { categoryId?: string | null; itemId?: string | null; stationId: string | null }) {
  const b = requireBranch(ctx);
  const target = i.itemId ? eq(stationRoutes.itemId, i.itemId) : eq(stationRoutes.categoryId, i.categoryId as string);
  await tx.delete(stationRoutes).where(and(eq(stationRoutes.orgId, b.orgId), eq(stationRoutes.branchId, b.branchId), target));
  if (i.stationId) await tx.insert(stationRoutes).values({ orgId: b.orgId, branchId: b.branchId, categoryId: i.itemId ? null : i.categoryId, itemId: i.itemId ?? null, stationId: i.stationId });
}

// ── Versions ────────────────────────────────────────────────────────────────
export async function getVersion(ctx: TenantContext, id: string, conn: Conn = db()) {
  const b = requireBranch(ctx);
  const [row] = await conn.select().from(menuVersions).where(and(eq(menuVersions.orgId, b.orgId), eq(menuVersions.branchId, b.branchId), eq(menuVersions.id, id)));
  return row ?? null;
}
export async function insertVersion(tx: Tx, ctx: TenantContext, snapshot: MenuSnapshot, at: Date) {
  const b = requireBranch(ctx);
  const [last] = await tx.select({ v: menuVersions.version }).from(menuVersions).where(and(eq(menuVersions.orgId, b.orgId), eq(menuVersions.branchId, b.branchId))).orderBy(desc(menuVersions.version)).limit(1).for('update');
  const [row] = await tx
    .insert(menuVersions)
    .values({ orgId: b.orgId, branchId: b.branchId, version: (last?.v ?? 0) + 1, snapshot, publishedAt: at, publishedBy: staffId(ctx) })
    .returning();
  return row;
}
export async function listVersions(ctx: TenantContext, limit = 10) {
  const b = requireBranch(ctx);
  return db()
    .select({ id: menuVersions.id, version: menuVersions.version, publishedAt: menuVersions.publishedAt, publishedBy: menuVersions.publishedBy })
    .from(menuVersions)
    .where(and(eq(menuVersions.orgId, b.orgId), eq(menuVersions.branchId, b.branchId)))
    .orderBy(desc(menuVersions.version))
    .limit(limit);
}

export async function itemNames(ctx: TenantContext, ids: string[], conn: Conn = db()): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const rows = await conn.select({ id: menuItems.id, name: menuItems.nameEn }).from(menuItems).where(and(eq(menuItems.orgId, ctx.orgId), inArray(menuItems.id, ids)));
  return new Map(rows.map((r) => [r.id, r.name]));
}
