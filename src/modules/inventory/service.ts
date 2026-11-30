import 'server-only';
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';

import { writeAudit } from '@/core/audit';
import { db, one, withTx, type Conn, type Tx } from '@/core/db';
import { AppError, notFound } from '@/core/errors';
import { signal } from '@/core/realtime';
import { actorId, requireBranch, type TenantContext } from '@/core/tenant';
import { clock } from '@/core/time';
import { averageCost, costOf, linesFor, type StockUnit } from './client';
import { recipeLines, stockItems, stockLevels, stockMoves } from './schema';

export type StockItemRow = typeof stockItems.$inferSelect;

// ── Queries ─────────────────────────────────────────────────────────────────
/** Everything the stock page needs for this branch. */
export async function stockOverview(ctx: TenantContext, conn: Conn = db()) {
  const b = requireBranch(ctx);
  const [items, levels, recipes] = await Promise.all([
    conn.select().from(stockItems).where(and(eq(stockItems.orgId, b.orgId), isNull(stockItems.archivedAt))).orderBy(asc(stockItems.nameEn)),
    conn.select().from(stockLevels).where(and(eq(stockLevels.orgId, b.orgId), eq(stockLevels.branchId, b.branchId))),
    conn.select().from(recipeLines).where(eq(recipeLines.orgId, b.orgId)),
  ]);
  const level = new Map(levels.map((l) => [l.stockItemId, l]));
  return {
    items: items.map((i) => ({ ...i, onHand: level.get(i.id)?.onHand ?? 0, lowAt: level.get(i.id)?.lowAt ?? 0, low: (level.get(i.id)?.onHand ?? 0) <= (level.get(i.id)?.lowAt ?? 0) && (level.get(i.id)?.lowAt ?? 0) > 0 })),
    recipes: recipes.map((r) => ({ id: r.id, menuItemId: r.menuItemId, variantId: r.variantId, stockItemId: r.stockItemId, quantity: r.quantity })),
  };
}

/** Cost of one unit of each dish (and size), from its recipe at today's ingredient costs. */
export async function dishCosts(ctx: TenantContext, conn: Conn = db()): Promise<Map<string, number>> {
  const [items, lines] = await Promise.all([
    conn.select({ id: stockItems.id, cost: stockItems.costPer1000Paisa }).from(stockItems).where(eq(stockItems.orgId, ctx.orgId)),
    conn.select().from(recipeLines).where(eq(recipeLines.orgId, ctx.orgId)),
  ]);
  const cost = new Map(items.map((i) => [i.id, i.cost]));
  const out = new Map<string, number>();
  const keys = new Set(lines.map((l) => `${l.menuItemId}|${l.variantId ?? ''}`));
  for (const k of keys) {
    const [itemId, variant] = k.split('|');
    const mine = lines.filter((l) => l.menuItemId === itemId);
    out.set(k, linesFor(mine, variant || null).reduce((s, l) => s + costOf(l.quantity, cost.get(l.stockItemId) ?? 0), 0));
  }
  for (const itemId of new Set(lines.map((l) => l.menuItemId))) if (!out.has(`${itemId}|`)) out.set(`${itemId}|`, linesFor(lines.filter((l) => l.menuItemId === itemId), null).reduce((s, l) => s + costOf(l.quantity, cost.get(l.stockItemId) ?? 0), 0));
  return out;
}

// ── Catalogue commands ──────────────────────────────────────────────────────
export async function saveStockItem(ctx: TenantContext, i: { id?: string; nameEn: string; nameUr?: string | null; unit: StockUnit; costPer1000Paisa: number; lowAt?: number | null }): Promise<StockItemRow> {
  const b = requireBranch(ctx);
  return withTx(async (tx) => {
    const values = { nameEn: i.nameEn, nameUr: i.nameUr || null, unit: i.unit, costPer1000Paisa: i.costPer1000Paisa };
    const row = i.id
      ? one(await tx.update(stockItems).set(values).where(and(eq(stockItems.orgId, b.orgId), eq(stockItems.id, i.id), isNull(stockItems.archivedAt))).returning(), 'Stock item not found')
      : (await tx.insert(stockItems).values({ orgId: b.orgId, ...values }).returning())[0];
    if (i.lowAt !== undefined && i.lowAt !== null) {
      await tx
        .insert(stockLevels)
        .values({ orgId: b.orgId, branchId: b.branchId, stockItemId: row.id, lowAt: i.lowAt })
        .onConflictDoUpdate({ target: [stockLevels.branchId, stockLevels.stockItemId], set: { lowAt: i.lowAt } });
    }
    await writeAudit(tx, ctx, { action: i.id ? 'stock.item.update' : 'stock.item.create', entityType: 'stock_item', entityId: row.id, after: { ...values, lowAt: i.lowAt } });
    return row;
  });
}

export async function archiveStockItem(ctx: TenantContext, id: string): Promise<void> {
  await withTx(async (tx) => {
    one(await tx.update(stockItems).set({ archivedAt: clock.now() }).where(and(eq(stockItems.orgId, ctx.orgId), eq(stockItems.id, id))).returning(), 'Stock item not found');
    await tx.delete(recipeLines).where(and(eq(recipeLines.orgId, ctx.orgId), eq(recipeLines.stockItemId, id)));
    await writeAudit(tx, ctx, { action: 'stock.item.archive', entityType: 'stock_item', entityId: id });
  });
}

/** Replaces one dish's recipe (all sizes). Menu ids are checked by the caller and by composite keys. */
export async function saveRecipe(ctx: TenantContext, menuItemId: string, lines: { variantId: string | null; stockItemId: string; quantity: number }[]): Promise<void> {
  await withTx(async (tx) => {
    const ids = [...new Set(lines.map((l) => l.stockItemId))];
    if (ids.length) {
      const found = await tx.select({ id: stockItems.id }).from(stockItems).where(and(eq(stockItems.orgId, ctx.orgId), inArray(stockItems.id, ids), isNull(stockItems.archivedAt)));
      if (found.length !== ids.length) throw notFound('Stock item not found');
    }
    await tx.delete(recipeLines).where(and(eq(recipeLines.orgId, ctx.orgId), eq(recipeLines.menuItemId, menuItemId)));
    if (lines.length) await tx.insert(recipeLines).values(lines.map((l) => ({ orgId: ctx.orgId, menuItemId, variantId: l.variantId, stockItemId: l.stockItemId, quantity: l.quantity })));
    await writeAudit(tx, ctx, { action: 'stock.recipe', entityType: 'menu_item', entityId: menuItemId, after: lines });
  });
}

// ── Stock movements ─────────────────────────────────────────────────────────
async function bump(tx: Tx, ctx: TenantContext, stockItemId: string, delta: number): Promise<{ before: number; after: number; lowAt: number }> {
  const b = requireBranch(ctx);
  const [row] = await tx
    .insert(stockLevels)
    .values({ orgId: b.orgId, branchId: b.branchId, stockItemId, onHand: delta })
    .onConflictDoUpdate({ target: [stockLevels.branchId, stockLevels.stockItemId], set: { onHand: sql`${stockLevels.onHand} + ${delta}`, version: sql`${stockLevels.version} + 1`, updatedAt: clock.now() } })
    .returning();
  return { before: row.onHand - delta, after: row.onHand, lowAt: row.lowAt };
}

/** Receive a delivery (with what it cost), write off waste, or set the count after counting. */
export async function moveStock(ctx: TenantContext, i: { stockItemId: string; kind: 'receive' | 'waste' | 'count'; quantity: number; paidPaisa?: number | null; note?: string | null }): Promise<{ onHand: number }> {
  const b = requireBranch(ctx);
  return withTx(async (tx) => {
    const item = one(await tx.select().from(stockItems).where(and(eq(stockItems.orgId, b.orgId), eq(stockItems.id, i.stockItemId), isNull(stockItems.archivedAt))).for('update'), 'Stock item not found');
    const [level] = await tx.select().from(stockLevels).where(and(eq(stockLevels.branchId, b.branchId), eq(stockLevels.stockItemId, item.id)));
    const onHand = level?.onHand ?? 0;
    const delta = i.kind === 'receive' ? i.quantity : i.kind === 'waste' ? -i.quantity : i.quantity - onHand;
    if (i.kind !== 'count' && i.quantity <= 0) throw new AppError('VALIDATION', 'Quantity must be more than zero');
    if (i.kind === 'receive' && i.paidPaisa) {
      await tx.update(stockItems).set({ costPer1000Paisa: averageCost(onHand, item.costPer1000Paisa, i.quantity, i.paidPaisa) }).where(and(eq(stockItems.orgId, b.orgId), eq(stockItems.id, item.id)));
    }
    const moved = await bump(tx, ctx, item.id, delta);
    await tx.insert(stockMoves).values({ orgId: b.orgId, branchId: b.branchId, stockItemId: item.id, kind: i.kind, quantity: delta, costPaisa: i.kind === 'receive' && i.paidPaisa ? i.paidPaisa : costOf(Math.abs(delta), item.costPer1000Paisa), note: i.note || null, actorId: actorId(ctx), createdAt: clock.now() });
    await writeAudit(tx, ctx, { action: `stock.${i.kind}`, entityType: 'stock_item', entityId: item.id, after: { delta, onHand: moved.after } });
    await signal(tx, ctx, 'menu', 'stock', item.id);
    return { onHand: moved.after };
  });
}

/**
 * Takes an order's ingredients off stock (once per order). Returns the stock items that have just run out,
 * so the caller can mark the dishes that need them sold out.
 */
export async function takeForOrder(tx: Tx, ctx: TenantContext, orderId: string, uses: { menuItemId: string; variantId: string | null; quantity: number }[]): Promise<string[]> {
  const b = requireBranch(ctx);
  const done = await tx.select({ id: stockMoves.id }).from(stockMoves).where(and(eq(stockMoves.orgId, b.orgId), eq(stockMoves.orderId, orderId), eq(stockMoves.kind, 'sale'))).limit(1);
  if (done.length) return [];
  const lines = uses.length ? await tx.select().from(recipeLines).where(and(eq(recipeLines.orgId, b.orgId), inArray(recipeLines.menuItemId, [...new Set(uses.map((u) => u.menuItemId))]))) : [];
  const need = new Map<string, number>();
  for (const u of uses) for (const l of linesFor(lines.filter((x) => x.menuItemId === u.menuItemId), u.variantId)) need.set(l.stockItemId, (need.get(l.stockItemId) ?? 0) + l.quantity * u.quantity);
  if (!need.size) return [];
  const costs = new Map((await tx.select({ id: stockItems.id, cost: stockItems.costPer1000Paisa }).from(stockItems).where(and(eq(stockItems.orgId, b.orgId), inArray(stockItems.id, [...need.keys()])))).map((r) => [r.id, r.cost]));
  const ranOut: string[] = [];
  for (const [stockItemId, qty] of need) {
    const moved = await bump(tx, ctx, stockItemId, -qty);
    if (moved.before > 0 && moved.after <= 0) ranOut.push(stockItemId);
    await tx.insert(stockMoves).values({ orgId: b.orgId, branchId: b.branchId, stockItemId, kind: 'sale', quantity: -qty, costPaisa: costOf(qty, costs.get(stockItemId) ?? 0), orderId, actorId: null, createdAt: clock.now() }).onConflictDoNothing();
  }
  return ranOut;
}

/** A cancelled order's ingredients go back, once, and only if they were taken. */
export async function returnForOrder(tx: Tx, ctx: TenantContext, orderId: string): Promise<void> {
  const b = requireBranch(ctx);
  const taken = await tx.select().from(stockMoves).where(and(eq(stockMoves.orgId, b.orgId), eq(stockMoves.orderId, orderId), eq(stockMoves.kind, 'sale')));
  for (const m of taken) {
    const [back] = await tx
      .insert(stockMoves)
      .values({ orgId: b.orgId, branchId: m.branchId, stockItemId: m.stockItemId, kind: 'sale_undo', quantity: -m.quantity, costPaisa: m.costPaisa, orderId, actorId: null, createdAt: clock.now() })
      .onConflictDoNothing()
      .returning({ id: stockMoves.id });
    if (back) await bump(tx, ctx, m.stockItemId, -m.quantity);
  }
}

/** Dishes whose recipe needs any of these stock items. */
export async function dishesUsing(conn: Conn, ctx: TenantContext, stockItemIds: string[]): Promise<string[]> {
  if (!stockItemIds.length) return [];
  const rows = await conn.selectDistinct({ id: recipeLines.menuItemId }).from(recipeLines).where(and(eq(recipeLines.orgId, ctx.orgId), inArray(recipeLines.stockItemId, stockItemIds)));
  return rows.map((r) => r.id);
}
