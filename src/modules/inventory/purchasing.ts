import 'server-only';
import { and, asc, desc, eq, gte, inArray, isNull, lte, sql } from 'drizzle-orm';

import { writeAudit } from '@/core/audit';
import { db, one, withTx, type Conn } from '@/core/db';
import { AppError, notFound } from '@/core/errors';
import { signal } from '@/core/realtime';
import { actorId, requireBranch, type TenantContext } from '@/core/tenant';
import { clock } from '@/core/time';
import { runningBalance } from './client';
import {
  stockItems,
  stockLevels,
  stockMoves,
  stockPurchases,
  supplierPayments,
  suppliers,
  SUPPLIER_PAY_WAYS,
} from './schema';
import { moveStockTx } from './service';

type PayWay = (typeof SUPPLIER_PAY_WAYS)[number];
export type SupplierRow = typeof suppliers.$inferSelect;

// ── Suppliers ───────────────────────────────────────────────────────────────
export async function listSuppliers(ctx: TenantContext, conn: Conn = db()): Promise<SupplierRow[]> {
  return conn.select().from(suppliers).where(eq(suppliers.orgId, ctx.orgId)).orderBy(asc(suppliers.name));
}

export async function saveSupplier(
  ctx: TenantContext,
  i: { id?: string; name: string; phone?: string | null; note?: string | null },
): Promise<SupplierRow> {
  return withTx(async (tx) => {
    const values = { name: i.name, phone: i.phone || null, note: i.note || null, updatedAt: clock.now() };
    const row = i.id
      ? one(
          await tx
            .update(suppliers)
            .set(values)
            .where(and(eq(suppliers.orgId, ctx.orgId), eq(suppliers.id, i.id)))
            .returning(),
          'Supplier not found',
        )
      : (
          await tx
            .insert(suppliers)
            .values({ orgId: ctx.orgId, ...values })
            .returning()
        )[0];
    await writeAudit(tx, ctx, {
      action: i.id ? 'supplier.update' : 'supplier.create',
      entityType: 'supplier',
      entityId: row.id,
      after: values,
    });
    return row;
  });
}

export async function setSupplierArchived(ctx: TenantContext, id: string, archived: boolean): Promise<void> {
  await withTx(async (tx) => {
    one(
      await tx
        .update(suppliers)
        .set({ archivedAt: archived ? clock.now() : null })
        .where(and(eq(suppliers.orgId, ctx.orgId), eq(suppliers.id, id)))
        .returning(),
      'Supplier not found',
    );
    await writeAudit(tx, ctx, {
      action: archived ? 'supplier.archive' : 'supplier.restore',
      entityType: 'supplier',
      entityId: id,
    });
  });
}

/** What this branch owes each supplier now: bills minus what was paid on them, minus payments. */
export async function supplierBalances(
  ctx: TenantContext,
  conn: Conn = db(),
): Promise<Map<string, { billedPaisa: number; paidPaisa: number; owedPaisa: number; lastBoughtOn: string | null }>> {
  const b = requireBranch(ctx);
  const [bills, paid] = await Promise.all([
    conn
      .select({
        id: stockPurchases.supplierId,
        total: sql<string>`sum(${stockPurchases.totalPaisa})`,
        paid: sql<string>`sum(${stockPurchases.paidPaisa})`,
        last: sql<string | null>`max(${stockPurchases.purchasedOn})::text`,
      })
      .from(stockPurchases)
      .where(
        and(
          eq(stockPurchases.orgId, b.orgId),
          eq(stockPurchases.branchId, b.branchId),
          isNull(stockPurchases.voidedAt),
        ),
      )
      .groupBy(stockPurchases.supplierId),
    conn
      .select({ id: supplierPayments.supplierId, total: sql<string>`sum(${supplierPayments.amountPaisa})` })
      .from(supplierPayments)
      .where(
        and(
          eq(supplierPayments.orgId, b.orgId),
          eq(supplierPayments.branchId, b.branchId),
          isNull(supplierPayments.voidedAt),
        ),
      )
      .groupBy(supplierPayments.supplierId),
  ]);
  const out = new Map<
    string,
    { billedPaisa: number; paidPaisa: number; owedPaisa: number; lastBoughtOn: string | null }
  >();
  for (const r of bills)
    if (r.id)
      out.set(r.id, {
        billedPaisa: Number(r.total),
        paidPaisa: Number(r.paid),
        owedPaisa: Number(r.total) - Number(r.paid),
        lastBoughtOn: r.last,
      });
  for (const r of paid) {
    const x = out.get(r.id) ?? { billedPaisa: 0, paidPaisa: 0, owedPaisa: 0, lastBoughtOn: null };
    x.paidPaisa += Number(r.total);
    x.owedPaisa -= Number(r.total);
    out.set(r.id, x);
  }
  return out;
}

// ── Supplier bills ──────────────────────────────────────────────────────────
export interface PurchaseInput {
  supplierId: string | null;
  billNo?: string | null;
  purchasedOn: string;
  lines: { stockItemId: string; quantity: number; costPaisa: number }[];
  paidPaisa: number;
  payWay?: PayWay | null;
  note?: string | null;
  idempotencyKey: string;
  /** A stored photo of the bill (D-69). */
  receiptPath?: string | null;
}

/**
 * Records a supplier's bill (D-68): each line comes into stock at what it cost (moving the average cost), the
 * total is the server's sum of the lines, and whatever was not paid on the spot is owed to the supplier.
 * The same idempotency key twice returns the first bill.
 */
export async function addPurchase(ctx: TenantContext, i: PurchaseInput): Promise<{ id: string; totalPaisa: number }> {
  const b = requireBranch(ctx);
  if (!i.lines.length) throw new AppError('VALIDATION', 'Add at least one item');
  if (new Set(i.lines.map((l) => l.stockItemId)).size !== i.lines.length)
    throw new AppError('VALIDATION', 'Each item once per bill');
  const total = i.lines.reduce((s, l) => s + l.costPaisa, 0);
  const paid = i.supplierId ? i.paidPaisa : total;
  if (paid > total) throw new AppError('VALIDATION', 'Paid is more than the bill');
  return withTx(async (tx) => {
    const [seen] = await tx
      .select()
      .from(stockPurchases)
      .where(and(eq(stockPurchases.orgId, b.orgId), eq(stockPurchases.idempotencyKey, i.idempotencyKey)));
    if (seen) {
      if (seen.branchId !== b.branchId) throw notFound('Purchase not found');
      return { id: seen.id, totalPaisa: seen.totalPaisa };
    }
    if (i.supplierId)
      one(
        await tx
          .select({ id: suppliers.id })
          .from(suppliers)
          .where(and(eq(suppliers.orgId, b.orgId), eq(suppliers.id, i.supplierId), isNull(suppliers.archivedAt))),
        'Supplier not found',
      );
    const [row] = await tx
      .insert(stockPurchases)
      .values({
        orgId: b.orgId,
        branchId: b.branchId,
        supplierId: i.supplierId,
        billNo: i.billNo || null,
        receiptPath: i.receiptPath ?? null,
        purchasedOn: i.purchasedOn,
        totalPaisa: total,
        paidPaisa: paid,
        payWay: paid > 0 ? (i.payWay ?? 'cash') : null,
        note: i.note || null,
        actorId: actorId(ctx),
        idempotencyKey: i.idempotencyKey,
      })
      .returning();
    for (const l of i.lines)
      await moveStockTx(tx, ctx, {
        stockItemId: l.stockItemId,
        kind: 'receive',
        quantity: l.quantity,
        paidPaisa: l.costPaisa,
        purchaseId: row.id,
        note: i.billNo ? `Bill ${i.billNo}` : null,
      });
    // A supplier on the bill becomes the usual supplier of items that had none.
    if (i.supplierId)
      await tx
        .update(stockItems)
        .set({ supplierId: i.supplierId })
        .where(
          and(
            eq(stockItems.orgId, b.orgId),
            inArray(
              stockItems.id,
              i.lines.map((l) => l.stockItemId),
            ),
            isNull(stockItems.supplierId),
          ),
        );
    await writeAudit(tx, ctx, {
      action: 'stock.purchase',
      entityType: 'stock_purchase',
      entityId: row.id,
      after: { supplierId: i.supplierId, totalPaisa: total, paidPaisa: paid, lines: i.lines.length },
    });
    await signal(tx, ctx, 'menu', 'stock');
    return { id: row.id, totalPaisa: total };
  });
}

/**
 * A bill entered by mistake (D-68): what it brought in goes back out (as negative receipts carrying the bill),
 * and it stops counting towards what is owed. Average costs are left as they are.
 */
export async function voidPurchase(ctx: TenantContext, id: string, reason: string): Promise<void> {
  const b = requireBranch(ctx);
  await withTx(async (tx) => {
    const p = one(
      await tx
        .select()
        .from(stockPurchases)
        .where(
          and(eq(stockPurchases.orgId, b.orgId), eq(stockPurchases.branchId, b.branchId), eq(stockPurchases.id, id)),
        )
        .for('update'),
      'Purchase not found',
    );
    if (p.voidedAt) throw new AppError('CONFLICT', 'This bill was voided already');
    const moves = await tx
      .select()
      .from(stockMoves)
      .where(and(eq(stockMoves.orgId, b.orgId), eq(stockMoves.purchaseId, id), eq(stockMoves.kind, 'receive')));
    for (const m of moves) {
      if (m.quantity <= 0) continue;
      await tx
        .insert(stockLevels)
        .values({ orgId: b.orgId, branchId: b.branchId, stockItemId: m.stockItemId, onHand: -m.quantity })
        .onConflictDoUpdate({
          target: [stockLevels.branchId, stockLevels.stockItemId],
          set: {
            onHand: sql`${stockLevels.onHand} - ${m.quantity}`,
            version: sql`${stockLevels.version} + 1`,
            updatedAt: clock.now(),
          },
        });
      await tx.insert(stockMoves).values({
        orgId: b.orgId,
        branchId: b.branchId,
        stockItemId: m.stockItemId,
        kind: 'receive',
        quantity: -m.quantity,
        costPaisa: m.costPaisa,
        purchaseId: id,
        note: `Void: ${reason}`,
        actorId: actorId(ctx),
        createdAt: clock.now(),
      });
    }
    await tx
      .update(stockPurchases)
      .set({ voidedAt: clock.now(), voidReason: reason })
      .where(and(eq(stockPurchases.orgId, b.orgId), eq(stockPurchases.id, id)));
    await writeAudit(tx, ctx, {
      action: 'stock.purchase.void',
      entityType: 'stock_purchase',
      entityId: id,
      after: { reason },
    });
    await signal(tx, ctx, 'menu', 'stock');
  });
}

/** Where the photo of one of this branch's supplier bills is stored, if it has one (D-69). */
export async function purchaseReceipt(ctx: TenantContext, id: string, conn: Conn = db()): Promise<string | null> {
  const b = requireBranch(ctx);
  return one(
    await conn
      .select({ p: stockPurchases.receiptPath })
      .from(stockPurchases)
      .where(
        and(eq(stockPurchases.orgId, b.orgId), eq(stockPurchases.branchId, b.branchId), eq(stockPurchases.id, id)),
      ),
    'Purchase not found',
  ).p;
}

/** This branch's supplier bills between two days, with their lines, newest first. */
export async function listPurchases(ctx: TenantContext, from: string, to: string, conn: Conn = db()) {
  const b = requireBranch(ctx);
  const rows = await conn
    .select()
    .from(stockPurchases)
    .where(
      and(
        eq(stockPurchases.orgId, b.orgId),
        eq(stockPurchases.branchId, b.branchId),
        gte(stockPurchases.purchasedOn, from),
        lte(stockPurchases.purchasedOn, to),
      ),
    )
    .orderBy(desc(stockPurchases.purchasedOn), desc(stockPurchases.createdAt))
    .limit(500);
  const lines = rows.length
    ? await conn
        .select({
          purchaseId: stockMoves.purchaseId,
          stockItemId: stockMoves.stockItemId,
          quantity: stockMoves.quantity,
          costPaisa: stockMoves.costPaisa,
        })
        .from(stockMoves)
        .where(
          and(
            eq(stockMoves.orgId, b.orgId),
            inArray(
              stockMoves.purchaseId,
              rows.map((r) => r.id),
            ),
            eq(stockMoves.kind, 'receive'),
            sql`${stockMoves.quantity} > 0`,
          ),
        )
    : [];
  return rows.map((r) => ({
    ...r,
    lines: lines
      .filter((l) => l.purchaseId === r.id)
      .map((l) => ({ stockItemId: l.stockItemId, quantity: l.quantity, costPaisa: l.costPaisa })),
  }));
}

// ── Paying suppliers ────────────────────────────────────────────────────────
export async function addSupplierPayment(
  ctx: TenantContext,
  i: {
    supplierId: string;
    amountPaisa: number;
    paidOn: string;
    payWay: PayWay;
    note?: string | null;
    idempotencyKey: string;
  },
): Promise<{ id: string }> {
  const b = requireBranch(ctx);
  return withTx(async (tx) => {
    const [seen] = await tx
      .select()
      .from(supplierPayments)
      .where(and(eq(supplierPayments.orgId, b.orgId), eq(supplierPayments.idempotencyKey, i.idempotencyKey)));
    if (seen) {
      if (seen.branchId !== b.branchId) throw notFound('Payment not found');
      return { id: seen.id };
    }
    one(
      await tx
        .select({ id: suppliers.id })
        .from(suppliers)
        .where(and(eq(suppliers.orgId, b.orgId), eq(suppliers.id, i.supplierId))),
      'Supplier not found',
    );
    const [row] = await tx
      .insert(supplierPayments)
      .values({
        orgId: b.orgId,
        branchId: b.branchId,
        supplierId: i.supplierId,
        amountPaisa: i.amountPaisa,
        paidOn: i.paidOn,
        payWay: i.payWay,
        note: i.note || null,
        actorId: actorId(ctx),
        idempotencyKey: i.idempotencyKey,
      })
      .returning();
    await writeAudit(tx, ctx, {
      action: 'supplier.payment',
      entityType: 'supplier_payment',
      entityId: row.id,
      after: { supplierId: i.supplierId, amountPaisa: i.amountPaisa, payWay: i.payWay },
    });
    return { id: row.id };
  });
}

export async function voidSupplierPayment(ctx: TenantContext, id: string, reason: string): Promise<void> {
  const b = requireBranch(ctx);
  await withTx(async (tx) => {
    const rows = await tx
      .update(supplierPayments)
      .set({ voidedAt: clock.now(), voidReason: reason })
      .where(
        and(
          eq(supplierPayments.orgId, b.orgId),
          eq(supplierPayments.branchId, b.branchId),
          eq(supplierPayments.id, id),
          isNull(supplierPayments.voidedAt),
        ),
      )
      .returning({ id: supplierPayments.id });
    if (!rows.length) throw notFound('Payment not found');
    await writeAudit(tx, ctx, {
      action: 'supplier.payment.void',
      entityType: 'supplier_payment',
      entityId: id,
      after: { reason },
    });
  });
}

/** One supplier's account with this branch: every bill and payment, oldest first, with the balance after each. */
export async function supplierStatement(ctx: TenantContext, supplierId: string, conn: Conn = db()) {
  const b = requireBranch(ctx);
  one(
    await conn
      .select({ id: suppliers.id })
      .from(suppliers)
      .where(and(eq(suppliers.orgId, b.orgId), eq(suppliers.id, supplierId))),
    'Supplier not found',
  );
  const [bills, payments] = await Promise.all([
    conn
      .select()
      .from(stockPurchases)
      .where(
        and(
          eq(stockPurchases.orgId, b.orgId),
          eq(stockPurchases.branchId, b.branchId),
          eq(stockPurchases.supplierId, supplierId),
        ),
      ),
    conn
      .select()
      .from(supplierPayments)
      .where(
        and(
          eq(supplierPayments.orgId, b.orgId),
          eq(supplierPayments.branchId, b.branchId),
          eq(supplierPayments.supplierId, supplierId),
        ),
      ),
  ]);
  const entries = [
    ...bills.map((p) => ({
      kind: 'bill' as const,
      id: p.id,
      on: p.purchasedOn,
      at: p.createdAt.toISOString(),
      ref: p.billNo,
      totalPaisa: p.totalPaisa,
      paidPaisa: p.paidPaisa,
      payWay: p.payWay,
      voided: Boolean(p.voidedAt),
      note: p.voidReason ?? p.note,
      owedPaisa: p.voidedAt ? 0 : p.totalPaisa - p.paidPaisa,
    })),
    ...payments.map((p) => ({
      kind: 'payment' as const,
      id: p.id,
      on: p.paidOn,
      at: p.createdAt.toISOString(),
      ref: null,
      totalPaisa: 0,
      paidPaisa: p.amountPaisa,
      payWay: p.payWay,
      voided: Boolean(p.voidedAt),
      note: p.voidReason ?? p.note,
      owedPaisa: p.voidedAt ? 0 : -p.amountPaisa,
    })),
  ].sort((x, y) => (x.on === y.on ? x.at.localeCompare(y.at) : x.on.localeCompare(y.on)));
  return runningBalance(entries);
}

// ── Stock history ───────────────────────────────────────────────────────────
/** Every stock movement in this branch between two instants, newest first (at most 1,000). */
export async function stockLedger(
  ctx: TenantContext,
  f: { from: Date; to: Date; stockItemId?: string | null; kinds?: string[] | null },
  conn: Conn = db(),
) {
  const b = requireBranch(ctx);
  const rows = await conn
    .select({
      id: stockMoves.id,
      stockItemId: stockMoves.stockItemId,
      kind: stockMoves.kind,
      quantity: stockMoves.quantity,
      costPaisa: stockMoves.costPaisa,
      reason: stockMoves.reason,
      note: stockMoves.note,
      orderId: stockMoves.orderId,
      purchaseId: stockMoves.purchaseId,
      actorId: stockMoves.actorId,
      at: stockMoves.createdAt,
    })
    .from(stockMoves)
    .where(
      and(
        eq(stockMoves.orgId, b.orgId),
        eq(stockMoves.branchId, b.branchId),
        gte(stockMoves.createdAt, f.from),
        sql`${stockMoves.createdAt} < ${f.to.toISOString()}`,
        f.stockItemId ? eq(stockMoves.stockItemId, f.stockItemId) : undefined,
        f.kinds?.length ? inArray(stockMoves.kind, f.kinds as never[]) : undefined,
      ),
    )
    .orderBy(desc(stockMoves.createdAt))
    .limit(1000);
  return rows.map((r) => ({ ...r, at: r.at.toISOString() }));
}
