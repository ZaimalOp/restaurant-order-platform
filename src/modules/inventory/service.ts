import 'server-only';
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';

import { writeAudit } from '@/core/audit';
import { db, one, withTx, type Conn, type Tx } from '@/core/db';
import { AppError, notFound } from '@/core/errors';
import { signal } from '@/core/realtime';
import { actorId, requireBranch, type TenantContext } from '@/core/tenant';
import { clock } from '@/core/time';
import { averageCost, costOf, linesFor, type StockUnit, type WasteReason } from './client';
import { optionRecipeLines, recipeLines, stockItems, stockLevels, stockMoves, suppliers } from './schema';

export type StockItemRow = typeof stockItems.$inferSelect;

// ── Queries ─────────────────────────────────────────────────────────────────
/** Everything the stock page needs for this branch. */
export async function stockOverview(ctx: TenantContext, conn: Conn = db()) {
  const b = requireBranch(ctx);
  const [items, levels, recipes, optionRecipes] = await Promise.all([
    conn
      .select()
      .from(stockItems)
      .where(and(eq(stockItems.orgId, b.orgId), isNull(stockItems.archivedAt)))
      .orderBy(asc(stockItems.nameEn)),
    conn
      .select()
      .from(stockLevels)
      .where(and(eq(stockLevels.orgId, b.orgId), eq(stockLevels.branchId, b.branchId))),
    conn.select().from(recipeLines).where(eq(recipeLines.orgId, b.orgId)),
    conn.select().from(optionRecipeLines).where(eq(optionRecipeLines.orgId, b.orgId)),
  ]);
  const level = new Map(levels.map((l) => [l.stockItemId, l]));
  return {
    items: items.map((i) => {
      const onHand = level.get(i.id)?.onHand ?? 0;
      const lowAt = level.get(i.id)?.lowAt ?? 0;
      return {
        ...i,
        onHand,
        lowAt,
        parLevel: level.get(i.id)?.parLevel ?? 0,
        low: onHand <= lowAt && lowAt > 0,
        valuePaisa: costOf(Math.max(0, onHand), i.costPer1000Paisa),
      };
    }),
    recipes: recipes.map((r) => ({
      id: r.id,
      menuItemId: r.menuItemId,
      variantId: r.variantId,
      stockItemId: r.stockItemId,
      quantity: r.quantity,
    })),
    optionRecipes: optionRecipes.map((r) => ({
      id: r.id,
      modifierOptionId: r.modifierOptionId,
      stockItemId: r.stockItemId,
      quantity: r.quantity,
    })),
  };
}

/** Cost of one unit of each dish (and size), from its recipe at today's ingredient costs. */
export async function dishCosts(ctx: TenantContext, conn: Conn = db()): Promise<Map<string, number>> {
  const [items, lines] = await Promise.all([
    conn
      .select({ id: stockItems.id, cost: stockItems.costPer1000Paisa })
      .from(stockItems)
      .where(eq(stockItems.orgId, ctx.orgId)),
    conn.select().from(recipeLines).where(eq(recipeLines.orgId, ctx.orgId)),
  ]);
  const cost = new Map(items.map((i) => [i.id, i.cost]));
  const out = new Map<string, number>();
  const keys = new Set(lines.map((l) => `${l.menuItemId}|${l.variantId ?? ''}`));
  for (const k of keys) {
    const [itemId, variant] = k.split('|');
    const mine = lines.filter((l) => l.menuItemId === itemId);
    out.set(
      k,
      linesFor(mine, variant || null).reduce((s, l) => s + costOf(l.quantity, cost.get(l.stockItemId) ?? 0), 0),
    );
  }
  for (const itemId of new Set(lines.map((l) => l.menuItemId)))
    if (!out.has(`${itemId}|`))
      out.set(
        `${itemId}|`,
        linesFor(
          lines.filter((l) => l.menuItemId === itemId),
          null,
        ).reduce((s, l) => s + costOf(l.quantity, cost.get(l.stockItemId) ?? 0), 0),
      );
  return out;
}

// ── Catalogue commands ──────────────────────────────────────────────────────
export async function saveStockItem(
  ctx: TenantContext,
  i: {
    id?: string;
    nameEn: string;
    nameUr?: string | null;
    unit: StockUnit;
    costPer1000Paisa: number;
    lowAt?: number | null;
    parLevel?: number | null;
    supplierId?: string | null;
  },
): Promise<StockItemRow> {
  const b = requireBranch(ctx);
  return withTx(async (tx) => {
    if (i.supplierId)
      one(
        await tx
          .select({ id: suppliers.id })
          .from(suppliers)
          .where(and(eq(suppliers.orgId, b.orgId), eq(suppliers.id, i.supplierId))),
        'Supplier not found',
      );
    const values = {
      nameEn: i.nameEn,
      nameUr: i.nameUr || null,
      unit: i.unit,
      costPer1000Paisa: i.costPer1000Paisa,
      ...(i.supplierId !== undefined ? { supplierId: i.supplierId } : {}),
    };
    const row = i.id
      ? one(
          await tx
            .update(stockItems)
            .set(values)
            .where(and(eq(stockItems.orgId, b.orgId), eq(stockItems.id, i.id), isNull(stockItems.archivedAt)))
            .returning(),
          'Stock item not found',
        )
      : (
          await tx
            .insert(stockItems)
            .values({ orgId: b.orgId, ...values })
            .returning()
        )[0];
    const levels = {
      ...(i.lowAt !== undefined && i.lowAt !== null ? { lowAt: i.lowAt } : {}),
      ...(i.parLevel !== undefined && i.parLevel !== null ? { parLevel: i.parLevel } : {}),
    };
    if (Object.keys(levels).length) {
      await tx
        .insert(stockLevels)
        .values({ orgId: b.orgId, branchId: b.branchId, stockItemId: row.id, ...levels })
        .onConflictDoUpdate({ target: [stockLevels.branchId, stockLevels.stockItemId], set: levels });
    }
    await writeAudit(tx, ctx, {
      action: i.id ? 'stock.item.update' : 'stock.item.create',
      entityType: 'stock_item',
      entityId: row.id,
      after: { ...values, ...levels },
    });
    return row;
  });
}

export async function archiveStockItem(ctx: TenantContext, id: string): Promise<void> {
  await withTx(async (tx) => {
    one(
      await tx
        .update(stockItems)
        .set({ archivedAt: clock.now() })
        .where(and(eq(stockItems.orgId, ctx.orgId), eq(stockItems.id, id)))
        .returning(),
      'Stock item not found',
    );
    await tx.delete(recipeLines).where(and(eq(recipeLines.orgId, ctx.orgId), eq(recipeLines.stockItemId, id)));
    await writeAudit(tx, ctx, { action: 'stock.item.archive', entityType: 'stock_item', entityId: id });
  });
}

/** Replaces one dish's recipe (all sizes). Menu ids are checked by the caller and by composite keys. */
export async function saveRecipe(
  ctx: TenantContext,
  menuItemId: string,
  lines: { variantId: string | null; stockItemId: string; quantity: number }[],
): Promise<void> {
  await withTx(async (tx) => {
    const ids = [...new Set(lines.map((l) => l.stockItemId))];
    if (ids.length) {
      const found = await tx
        .select({ id: stockItems.id })
        .from(stockItems)
        .where(and(eq(stockItems.orgId, ctx.orgId), inArray(stockItems.id, ids), isNull(stockItems.archivedAt)));
      if (found.length !== ids.length) throw notFound('Stock item not found');
    }
    await tx.delete(recipeLines).where(and(eq(recipeLines.orgId, ctx.orgId), eq(recipeLines.menuItemId, menuItemId)));
    if (lines.length)
      await tx
        .insert(recipeLines)
        .values(
          lines.map((l) => ({
            orgId: ctx.orgId,
            menuItemId,
            variantId: l.variantId,
            stockItemId: l.stockItemId,
            quantity: l.quantity,
          })),
        );
    await writeAudit(tx, ctx, { action: 'stock.recipe', entityType: 'menu_item', entityId: menuItemId, after: lines });
  });
}

/** Replaces what one extra uses (D-65). */
export async function saveOptionRecipe(
  ctx: TenantContext,
  modifierOptionId: string,
  lines: { stockItemId: string; quantity: number }[],
): Promise<void> {
  await withTx(async (tx) => {
    const ids = [...new Set(lines.map((l) => l.stockItemId))];
    if (ids.length) {
      const found = await tx
        .select({ id: stockItems.id })
        .from(stockItems)
        .where(and(eq(stockItems.orgId, ctx.orgId), inArray(stockItems.id, ids), isNull(stockItems.archivedAt)));
      if (found.length !== ids.length) throw notFound('Stock item not found');
    }
    await tx
      .delete(optionRecipeLines)
      .where(and(eq(optionRecipeLines.orgId, ctx.orgId), eq(optionRecipeLines.modifierOptionId, modifierOptionId)));
    if (lines.length)
      await tx
        .insert(optionRecipeLines)
        .values(
          lines.map((l) => ({ orgId: ctx.orgId, modifierOptionId, stockItemId: l.stockItemId, quantity: l.quantity })),
        );
    await writeAudit(tx, ctx, {
      action: 'stock.option_recipe',
      entityType: 'modifier_option',
      entityId: modifierOptionId,
      after: lines,
    });
  });
}

export interface StockUse {
  menuItemId: string;
  variantId: string | null;
  optionIds: string[];
  quantity: number;
}

/** Ingredients for some order lines: the dish's recipe for its size, plus each extra's, times the quantity. */
async function usage(tx: Tx, ctx: TenantContext, uses: StockUse[]): Promise<Map<string, number>> {
  const need = new Map<string, number>();
  if (!uses.length) return need;
  const dishIds = [...new Set(uses.map((u) => u.menuItemId))];
  const optionIds = [...new Set(uses.flatMap((u) => u.optionIds))];
  const [lines, extras] = await Promise.all([
    tx
      .select()
      .from(recipeLines)
      .where(and(eq(recipeLines.orgId, ctx.orgId), inArray(recipeLines.menuItemId, dishIds))),
    optionIds.length
      ? tx
          .select()
          .from(optionRecipeLines)
          .where(and(eq(optionRecipeLines.orgId, ctx.orgId), inArray(optionRecipeLines.modifierOptionId, optionIds)))
      : Promise.resolve([]),
  ]);
  const add = (id: string, q: number) => need.set(id, (need.get(id) ?? 0) + q);
  for (const u of uses) {
    for (const l of linesFor(
      lines.filter((x) => x.menuItemId === u.menuItemId),
      u.variantId,
    ))
      add(l.stockItemId, l.quantity * u.quantity);
    for (const o of u.optionIds)
      for (const l of extras.filter((x) => x.modifierOptionId === o)) add(l.stockItemId, l.quantity * u.quantity);
  }
  return need;
}

// ── Stock movements ─────────────────────────────────────────────────────────
async function bump(
  tx: Tx,
  ctx: TenantContext,
  stockItemId: string,
  delta: number,
): Promise<{ before: number; after: number; lowAt: number }> {
  const b = requireBranch(ctx);
  const [row] = await tx
    .insert(stockLevels)
    .values({ orgId: b.orgId, branchId: b.branchId, stockItemId, onHand: delta })
    .onConflictDoUpdate({
      target: [stockLevels.branchId, stockLevels.stockItemId],
      set: {
        onHand: sql`${stockLevels.onHand} + ${delta}`,
        version: sql`${stockLevels.version} + 1`,
        updatedAt: clock.now(),
      },
    })
    .returning();
  return { before: row.onHand - delta, after: row.onHand, lowAt: row.lowAt };
}

export interface MoveInput {
  stockItemId: string;
  kind: 'receive' | 'waste' | 'count';
  quantity: number;
  paidPaisa?: number | null;
  reason?: WasteReason | null;
  note?: string | null;
  purchaseId?: string | null;
}

/** One stock movement inside the caller's transaction. Returns the change and what is on hand after it. */
export async function moveStockTx(
  tx: Tx,
  ctx: TenantContext,
  i: MoveInput,
): Promise<{ delta: number; onHand: number; costPaisa: number }> {
  const b = requireBranch(ctx);
  const item = one(
    await tx
      .select()
      .from(stockItems)
      .where(and(eq(stockItems.orgId, b.orgId), eq(stockItems.id, i.stockItemId), isNull(stockItems.archivedAt)))
      .for('update'),
    'Stock item not found',
  );
  const [level] = await tx
    .select()
    .from(stockLevels)
    .where(and(eq(stockLevels.branchId, b.branchId), eq(stockLevels.stockItemId, item.id)));
  const onHand = level?.onHand ?? 0;
  const delta = i.kind === 'receive' ? i.quantity : i.kind === 'waste' ? -i.quantity : i.quantity - onHand;
  if (i.kind !== 'count' && i.quantity <= 0) throw new AppError('VALIDATION', 'Quantity must be more than zero');
  if (i.kind === 'receive' && i.paidPaisa) {
    await tx
      .update(stockItems)
      .set({ costPer1000Paisa: averageCost(onHand, item.costPer1000Paisa, i.quantity, i.paidPaisa) })
      .where(and(eq(stockItems.orgId, b.orgId), eq(stockItems.id, item.id)));
  }
  const moved = await bump(tx, ctx, item.id, delta);
  const costPaisa = i.kind === 'receive' && i.paidPaisa ? i.paidPaisa : costOf(Math.abs(delta), item.costPer1000Paisa);
  await tx
    .insert(stockMoves)
    .values({
      orgId: b.orgId,
      branchId: b.branchId,
      stockItemId: item.id,
      kind: i.kind,
      quantity: delta,
      costPaisa,
      purchaseId: i.purchaseId ?? null,
      reason: i.kind === 'waste' ? (i.reason ?? 'other') : null,
      note: i.note || null,
      actorId: actorId(ctx),
      createdAt: clock.now(),
    });
  return { delta, onHand: moved.after, costPaisa };
}

/** Receive a delivery (with what it cost), write off waste (with why), or set the count after counting. */
export async function moveStock(ctx: TenantContext, i: MoveInput): Promise<{ onHand: number }> {
  return withTx(async (tx) => {
    const r = await moveStockTx(tx, ctx, i);
    await writeAudit(tx, ctx, {
      action: `stock.${i.kind}`,
      entityType: 'stock_item',
      entityId: i.stockItemId,
      after: { delta: r.delta, onHand: r.onHand, reason: i.reason ?? null },
    });
    await signal(tx, ctx, 'menu', 'stock', i.stockItemId);
    return { onHand: r.onHand };
  });
}

/**
 * A full count (D-68): every counted item is set to what was found, in one go. Returns each difference and what
 * it is worth, so the owner sees what went missing (or turned up) since the last count.
 */
export async function countStock(
  ctx: TenantContext,
  counts: { stockItemId: string; counted: number }[],
  note?: string | null,
): Promise<{ stockItemId: string; delta: number; valuePaisa: number }[]> {
  return withTx(async (tx) => {
    const out: { stockItemId: string; delta: number; valuePaisa: number }[] = [];
    for (const c of counts) {
      const r = await moveStockTx(tx, ctx, {
        stockItemId: c.stockItemId,
        kind: 'count',
        quantity: c.counted,
        note: note ?? null,
      });
      out.push({ stockItemId: c.stockItemId, delta: r.delta, valuePaisa: r.delta < 0 ? -r.costPaisa : r.costPaisa });
    }
    await writeAudit(tx, ctx, {
      action: 'stock.count_all',
      entityType: 'branch',
      entityId: requireBranch(ctx).branchId,
      after: {
        items: counts.length,
        missingPaisa: out.filter((x) => x.valuePaisa < 0).reduce((s, x) => s - x.valuePaisa, 0),
      },
    });
    await signal(tx, ctx, 'menu', 'stock');
    return out;
  });
}

/**
 * Takes an order's ingredients off stock (once per order). Returns the stock items that have just run out,
 * so the caller can mark the dishes that need them sold out.
 */
export async function takeForOrder(tx: Tx, ctx: TenantContext, orderId: string, uses: StockUse[]): Promise<string[]> {
  const b = requireBranch(ctx);
  const done = await tx
    .select({ id: stockMoves.id })
    .from(stockMoves)
    .where(and(eq(stockMoves.orgId, b.orgId), eq(stockMoves.orderId, orderId), eq(stockMoves.kind, 'sale')))
    .limit(1);
  if (done.length) return [];
  const need = await usage(tx, ctx, uses);
  if (!need.size) return [];
  const costs = new Map(
    (
      await tx
        .select({ id: stockItems.id, cost: stockItems.costPer1000Paisa })
        .from(stockItems)
        .where(and(eq(stockItems.orgId, b.orgId), inArray(stockItems.id, [...need.keys()])))
    ).map((r) => [r.id, r.cost]),
  );
  const ranOut: string[] = [];
  for (const [stockItemId, qty] of need) {
    const moved = await bump(tx, ctx, stockItemId, -qty);
    if (moved.before > 0 && moved.after <= 0) ranOut.push(stockItemId);
    await tx
      .insert(stockMoves)
      .values({
        orgId: b.orgId,
        branchId: b.branchId,
        stockItemId,
        kind: 'sale',
        quantity: -qty,
        costPaisa: costOf(qty, costs.get(stockItemId) ?? 0),
        orderId,
        actorId: null,
        createdAt: clock.now(),
      })
      .onConflictDoNothing();
  }
  return ranOut;
}

/** A cancelled order's ingredients go back, once, and only what is still out (single lines may have come back already). */
export async function returnForOrder(tx: Tx, ctx: TenantContext, orderId: string): Promise<void> {
  const b = requireBranch(ctx);
  const moves = await tx
    .select()
    .from(stockMoves)
    .where(
      and(
        eq(stockMoves.orgId, b.orgId),
        eq(stockMoves.orderId, orderId),
        inArray(stockMoves.kind, ['sale', 'item_undo']),
      ),
    );
  const out = new Map<string, { qty: number; cost: number; per: number }>();
  for (const m of moves) {
    const o = out.get(m.stockItemId) ?? { qty: 0, cost: 0, per: 0 };
    if (m.kind === 'sale') {
      o.qty += -m.quantity;
      o.cost += m.costPaisa;
      o.per = m.quantity ? m.costPaisa / -m.quantity : 0;
    } else o.qty -= m.quantity;
    out.set(m.stockItemId, o);
  }
  for (const [stockItemId, o] of out) {
    if (o.qty <= 0) continue;
    const [back] = await tx
      .insert(stockMoves)
      .values({
        orgId: b.orgId,
        branchId: b.branchId,
        stockItemId,
        kind: 'sale_undo',
        quantity: o.qty,
        costPaisa: Math.round(o.qty * o.per),
        orderId,
        actorId: null,
        createdAt: clock.now(),
      })
      .onConflictDoNothing()
      .returning({ id: stockMoves.id });
    if (back) await bump(tx, ctx, stockItemId, o.qty);
  }
}

/** One cancelled line's share goes back (D-65), once, never more than the order still has out. */
export async function returnForItem(
  tx: Tx,
  ctx: TenantContext,
  orderId: string,
  orderItemId: string,
  use: StockUse,
): Promise<void> {
  const b = requireBranch(ctx);
  const moves = await tx
    .select()
    .from(stockMoves)
    .where(and(eq(stockMoves.orgId, b.orgId), eq(stockMoves.orderId, orderId)));
  if (!moves.some((m) => m.kind === 'sale') || moves.some((m) => m.kind === 'sale_undo')) return;
  for (const [stockItemId, qty] of await usage(tx, ctx, [use])) {
    const stillOut = moves.filter((m) => m.stockItemId === stockItemId).reduce((s, m) => s - m.quantity, 0);
    const back = Math.min(qty, stillOut);
    if (back <= 0) continue;
    const sale = moves.find((m) => m.stockItemId === stockItemId && m.kind === 'sale');
    const per = sale && sale.quantity ? sale.costPaisa / -sale.quantity : 0;
    const [row] = await tx
      .insert(stockMoves)
      .values({
        orgId: b.orgId,
        branchId: b.branchId,
        stockItemId,
        kind: 'item_undo',
        quantity: back,
        costPaisa: Math.round(back * per),
        orderId,
        orderItemId,
        actorId: null,
        createdAt: clock.now(),
      })
      .onConflictDoNothing()
      .returning({ id: stockMoves.id });
    if (row) await bump(tx, ctx, stockItemId, back);
  }
}

/** Dishes whose recipe needs any of these stock items. */
export async function dishesUsing(conn: Conn, ctx: TenantContext, stockItemIds: string[]): Promise<string[]> {
  if (!stockItemIds.length) return [];
  const rows = await conn
    .selectDistinct({ id: recipeLines.menuItemId })
    .from(recipeLines)
    .where(and(eq(recipeLines.orgId, ctx.orgId), inArray(recipeLines.stockItemId, stockItemIds)));
  return rows.map((r) => r.id);
}
