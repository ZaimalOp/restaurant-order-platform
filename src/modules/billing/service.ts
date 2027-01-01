import 'server-only';
import { and, asc, desc, eq, inArray, ne, notInArray, sql } from 'drizzle-orm';

import { writeAudit } from '@/core/audit';
import { changed, db, isUniqueViolation, one, type Conn, type Tx } from '@/core/db';
import { AppError, forbidden, invalid } from '@/core/errors';
import { randomToken } from '@/core/ids';
import { actorId, requireBranch, staffId, type TenantContext } from '@/core/tenant';
import { clock } from '@/core/time';
import { getTaxProfile, type BranchConfig, type MethodType } from '@/modules/config';
import { isBillable, ordersOfVisit, type OrderWithItems } from '@/modules/ordering';
import { billMachine, statusForPaid, type BillStatus } from './domain/bill';
import { calculateBill, type CalcInput, type CalcResult, type CalcTax } from './domain/calc';
import { billAdjustments, billEvents, billLines, bills } from './schema';

export type BillRow = typeof bills.$inferSelect;
export type BillLineRow = typeof billLines.$inferSelect;
export type AdjustmentRow = typeof billAdjustments.$inferSelect;
export interface FullBill extends BillRow {
  lines: BillLineRow[];
  adjustments: AdjustmentRow[];
}

const scope = (ctx: TenantContext) => {
  const b = requireBranch(ctx);
  return and(eq(bills.orgId, b.orgId), eq(bills.branchId, b.branchId));
};

// ── Queries ─────────────────────────────────────────────────────────────────
async function full(ctx: TenantContext, row: BillRow, conn: Conn): Promise<FullBill> {
  const [lines, adjustments] = await Promise.all([
    conn
      .select()
      .from(billLines)
      .where(and(eq(billLines.orgId, ctx.orgId), eq(billLines.billId, row.id)))
      .orderBy(asc(billLines.sortOrder)),
    conn
      .select()
      .from(billAdjustments)
      .where(and(eq(billAdjustments.orgId, ctx.orgId), eq(billAdjustments.billId, row.id)))
      .orderBy(asc(billAdjustments.createdAt)),
  ]);
  return { ...row, lines, adjustments };
}

export async function getBill(ctx: TenantContext, id: string, conn: Conn = db()): Promise<FullBill> {
  const rows = await conn
    .select()
    .from(bills)
    .where(and(scope(ctx), eq(bills.id, id)));
  return full(ctx, one(rows, 'Bill not found'), conn);
}

export async function lockBill(tx: Tx, ctx: TenantContext, id: string): Promise<FullBill> {
  const rows = await tx
    .select()
    .from(bills)
    .where(and(scope(ctx), eq(bills.id, id)))
    .for('update');
  return full(ctx, one(rows, 'Bill not found'), tx);
}

export async function liveBillOfVisit(ctx: TenantContext, visitId: string, conn: Conn = db()): Promise<FullBill | null> {
  const [row] = await conn
    .select()
    .from(bills)
    .where(and(scope(ctx), eq(bills.sessionId, visitId), ne(bills.status, 'VOIDED')));
  return row ? full(ctx, row, conn) : null;
}

export async function liveBillsOfVisits(ctx: TenantContext, visitIds: string[]): Promise<BillRow[]> {
  if (!visitIds.length) return [];
  return db()
    .select()
    .from(bills)
    .where(and(scope(ctx), inArray(bills.sessionId, visitIds), ne(bills.status, 'VOIDED')));
}

export async function searchBills(ctx: TenantContext, q: { billNumber?: number; businessDate?: string; limit?: number }): Promise<BillRow[]> {
  return db()
    .select()
    .from(bills)
    .where(and(scope(ctx), q.billNumber ? eq(bills.billNumber, q.billNumber) : undefined, q.businessDate ? eq(bills.businessDate, q.businessDate) : undefined, notInArray(bills.status, ['DRAFT'])))
    .orderBy(desc(bills.createdAt))
    .limit(q.limit ?? 50);
}

/** Public receipt lookup by its random token; runs before a TenantContext exists. */
export async function resolveReceipt(token: string): Promise<{ orgId: string; branchId: string; billId: string } | null> {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const [row] = await db().select({ orgId: bills.orgId, branchId: bills.branchId, billId: bills.id, status: bills.status }).from(bills).where(eq(bills.receiptToken, token));
  return row && row.status !== 'DRAFT' ? row : null;
}

// ── Calculation ─────────────────────────────────────────────────────────────
export async function taxFor(ctx: TenantContext, config: BranchConfig, method: MethodType | null, conn: Conn): Promise<{ tax: CalcTax | null; profileId: string | null }> {
  const id = config.billing.taxProfileId;
  if (!id) return { tax: null, profileId: null };
  const p = await getTaxProfile(ctx, id, conn);
  const now = clock.now();
  if (p.effectiveFrom > now || (p.effectiveTo && p.effectiveTo < now)) return { tax: null, profileId: null };
  const rate = (method ? p.rules.ratesBps[method] : undefined) ?? p.rules.ratesBps.default;
  return { tax: { rateBps: rate, inclusive: p.rules.inclusive, baseIncludesServiceCharge: p.rules.baseIncludesServiceCharge }, profileId: id };
}

/** The total of this bill for each payment method, from the same calculation (D-67). */
export async function totalsByMethod(ctx: TenantContext, bill: FullBill, config: BranchConfig, methods: MethodType[], conn: Conn = db()): Promise<Map<MethodType, number>> {
  const base = bill.calcInput as CalcInput | null;
  const out = new Map<MethodType, number>();
  if (!base) return out;
  for (const m of methods) out.set(m, calculateBill({ ...base, tax: (await taxFor(ctx, config, m, conn)).tax }).totalPaisa);
  return out;
}

/** The tax rate each method would carry (basis points), for the guest's choice before the bill exists. */
export async function taxRatesByMethod(ctx: TenantContext, config: BranchConfig, methods: MethodType[], conn: Conn = db()): Promise<Map<MethodType, number | null>> {
  const out = new Map<MethodType, number | null>();
  for (const m of methods) out.set(m, (await taxFor(ctx, config, m, conn)).tax?.rateBps ?? null);
  return out;
}

function billableLines(orders: OrderWithItems[]) {
  return orders
    .filter((o) => isBillable(o.status))
    .flatMap((o) => o.items.filter((i) => i.status === 'active').map((i) => ({ order: o, item: i })));
}

export function hasBillableItems(orders: OrderWithItems[]): boolean {
  return billableLines(orders).length > 0;
}

async function recompute(tx: Tx, ctx: TenantContext, bill: FullBill, config: BranchConfig, method: MethodType | null): Promise<{ result: CalcResult; input: CalcInput }> {
  const { tax, profileId } = await taxFor(ctx, config, method, tx);
  const input: CalcInput = {
    lines: bill.lines.map((l) => ({ id: l.id, unitPaisa: l.unitPricePaisa, quantity: l.quantity })),
    adjustments: bill.adjustments.filter((a) => a.type !== 'service_charge').map((a) => ({ type: a.type as 'discount_percent' | 'discount_amount' | 'comp', value: a.value })),
    serviceChargeBps: config.billing.serviceCharge.enabled ? config.billing.serviceCharge.rateBps : 0,
    tax,
    rounding: config.billing.rounding,
  };
  const result = calculateBill(input);
  const discounts = bill.adjustments.filter((a) => a.type !== 'service_charge');
  for (const [i, a] of discounts.entries()) {
    if (a.amountPaisa !== result.adjustmentAmounts[i]) await tx.update(billAdjustments).set({ amountPaisa: result.adjustmentAmounts[i] }).where(and(eq(billAdjustments.orgId, ctx.orgId), eq(billAdjustments.id, a.id)));
  }
  changed(
    await tx
      .update(bills)
      .set({
        subtotalPaisa: result.subtotalPaisa,
        discountPaisa: result.discountPaisa,
        serviceChargePaisa: result.serviceChargePaisa,
        taxPaisa: result.taxPaisa,
        roundingPaisa: result.roundingPaisa,
        totalPaisa: result.totalPaisa,
        taxProfileId: profileId,
        taxBasisMethod: method,
        calcInput: { ...input, taxIsIncluded: result.taxIsIncluded },
        version: sql`${bills.version} + 1`,
      })
      .where(and(scope(ctx), eq(bills.id, bill.id)))
      .returning(),
  );
  return { result, input };
}

async function record(tx: Tx, ctx: TenantContext, billId: string, from: string | null, to: string, reason?: string | null): Promise<void> {
  await tx.insert(billEvents).values({ orgId: ctx.orgId, billId, fromStatus: from, toStatus: to, actorId: actorId(ctx), reason: reason ?? null, createdAt: clock.now() });
}

// ── Commands (called by the pipeline) ───────────────────────────────────────
/** Draft from everything billable in the visit, or refresh the existing draft. One live bill per visit. */
export async function draftBill(tx: Tx, ctx: TenantContext, i: { visitId: string; config: BranchConfig; method: MethodType | null; allocate: () => Promise<{ number: number; businessDate: string }> }): Promise<FullBill> {
  const b = requireBranch(ctx);
  const orders = await ordersOfVisit(ctx, i.visitId, tx);
  const items = billableLines(orders);
  let bill = await liveBillOfVisit(ctx, i.visitId, tx);
  if (!bill) {
    if (!items.length) throw invalid('Nothing to bill');
    const n = await i.allocate();
    try {
      const [row] = await tx
        .insert(bills)
        .values({ orgId: b.orgId, branchId: b.branchId, sessionId: i.visitId, billNumber: n.number, businessDate: n.businessDate, mode: i.config.billing.mode, currency: b.org.currency, receiptToken: randomToken(24), createdAt: clock.now() })
        .returning();
      bill = { ...row, lines: [], adjustments: [] };
    } catch (e) {
      if (isUniqueViolation(e, 'bills_one_live_per_session')) throw new AppError('CONFLICT', 'Another cashier just made this bill');
      throw e;
    }
    await record(tx, ctx, bill.id, null, 'DRAFT');
  }
  if (bill.status !== 'DRAFT') throw new AppError('CONFLICT', 'This bill is already issued');
  const draftId = bill.id;
  // Lines follow the orders while the bill is a draft.
  await tx.delete(billLines).where(and(eq(billLines.orgId, b.orgId), eq(billLines.billId, bill.id)));
  if (items.length) {
    await tx.insert(billLines).values(
      items.map(({ order, item }, sortOrder) => ({
        orgId: b.orgId,
        billId: draftId,
        orderId: order.id,
        orderItemId: item.id,
        // A timed deal shows on the line itself, so the lower price explains itself on the receipt (D-58).
        descriptionEn: [item.nameEn, item.variantNameEn, item.modifiers.map((m) => m.optionNameEn).join(', '), item.dealNameEn].filter(Boolean).join(' · '),
        descriptionUr: item.nameUr ? [item.nameUr, item.variantNameUr ?? item.variantNameEn, item.modifiers.map((m) => m.optionNameUr ?? m.optionNameEn).join('، '), item.dealNameUr ?? item.dealNameEn].filter(Boolean).join(' · ') : null,
        quantity: item.quantity,
        unitPricePaisa: item.unitPricePaisa,
        lineTotalPaisa: item.unitPricePaisa * item.quantity,
        sortOrder,
      })),
    );
  }
  bill = await lockBill(tx, ctx, bill.id);
  await recompute(tx, ctx, bill, i.config, i.method);
  return getBill(ctx, bill.id, tx);
}

export async function moveBill(tx: Tx, ctx: TenantContext, bill: BillRow, to: BillStatus, opts: { reason?: string } = {}): Promise<BillRow> {
  billMachine.transition(bill.status, to, ctx.actor.type === 'system' ? 'system' : 'staff');
  const now = clock.now();
  const row = changed(
    await tx
      .update(bills)
      .set({
        status: to,
        ...(to === 'ISSUED' && bill.status === 'DRAFT' ? { issuedAt: now, issuedBy: staffId(ctx) } : {}),
        ...(to === 'PAID' ? { paidAt: now } : {}),
        ...(to === 'VOIDED' ? { voidedAt: now, voidReason: opts.reason ?? null } : {}),
        version: sql`${bills.version} + 1`,
      })
      .where(and(scope(ctx), eq(bills.id, bill.id), eq(bills.status, bill.status), eq(bills.version, bill.version)))
      .returning(),
    'Another cashier just changed this bill',
  );
  await record(tx, ctx, bill.id, bill.status, to, opts.reason);
  return row;
}

/** Cashiers are capped; managers and above are not (§14.2, D-28). */
export function assertDiscountAllowed(ctx: TenantContext, config: BranchConfig, subtotalPaisa: number, totalDiscountPaisa: number): void {
  if (ctx.actor.type !== 'staff' || ctx.actor.roleKey !== 'cashier') return;
  const cap = Math.floor((subtotalPaisa * config.billing.discountCaps.cashierMaxBps) / 10_000);
  if (totalDiscountPaisa > cap) throw new AppError('DISCOUNT_CAP', 'Above the cashier limit', { capBps: config.billing.discountCaps.cashierMaxBps });
}

export async function addAdjustment(tx: Tx, ctx: TenantContext, bill: FullBill, config: BranchConfig, i: { type: 'discount_percent' | 'discount_amount' | 'comp'; value: number; reason: string }): Promise<FullBill> {
  if (bill.status !== 'DRAFT') throw new AppError('CONFLICT', 'Reopen the bill first');
  if (i.reason.trim().length < 3) throw new AppError('REASON_REQUIRED');
  if (i.type === 'comp' && ctx.actor.type === 'staff' && ctx.actor.roleKey === 'cashier') throw forbidden('Only a manager can give something free');
  await tx.insert(billAdjustments).values({ orgId: ctx.orgId, billId: bill.id, type: i.type, value: i.value, reason: i.reason.trim(), appliedBy: staffId(ctx), createdAt: clock.now() });
  const fresh = await lockBill(tx, ctx, bill.id);
  const { result } = await recompute(tx, ctx, fresh, config, (bill.taxBasisMethod as MethodType) ?? null);
  // Only what staff gave counts against the cashier's limit; a loyalty reward is the programme's (D-59).
  const discounts = fresh.adjustments.filter((a) => a.type !== 'service_charge');
  const byStaff = discounts.reduce((s, a, n) => s + (a.source === 'loyalty' ? 0 : (result.adjustmentAmounts[n] ?? 0)), 0);
  assertDiscountAllowed(ctx, config, result.subtotalPaisa, byStaff);
  await writeAudit(tx, ctx, { action: 'bill.discount', entityType: 'bill', entityId: bill.id, after: i, reason: i.reason });
  return getBill(ctx, bill.id, tx);
}

/** A stamp-card reward as a fixed discount (D-59). The pipeline spends the stamps in the same transaction. */
export async function addLoyaltyReward(tx: Tx, ctx: TenantContext, bill: FullBill, config: BranchConfig, amountPaisa: number, source: 'loyalty' | 'offer' = 'loyalty'): Promise<FullBill> {
  if (bill.status !== 'DRAFT') throw new AppError('CONFLICT', 'Reopen the bill first');
  if (source === 'offer' && bill.adjustments.some((a) => a.source === 'offer')) throw new AppError('CONFLICT', 'An offer code is already on this bill');
  await tx.insert(billAdjustments).values({ orgId: ctx.orgId, billId: bill.id, type: 'discount_amount', value: Math.min(amountPaisa, bill.totalPaisa), reason: source === 'offer' ? 'Sign-up offer' : 'Loyalty reward', source, appliedBy: staffId(ctx), createdAt: clock.now() });
  const fresh = await lockBill(tx, ctx, bill.id);
  await recompute(tx, ctx, fresh, config, (bill.taxBasisMethod as MethodType) ?? null);
  await writeAudit(tx, ctx, { action: source === 'offer' ? 'bill.offer_code' : 'bill.loyalty_reward', entityType: 'bill', entityId: bill.id, after: { amountPaisa } });
  return getBill(ctx, bill.id, tx);
}

export async function removeAdjustment(tx: Tx, ctx: TenantContext, bill: FullBill, config: BranchConfig, adjustmentId: string): Promise<FullBill> {
  if (bill.status !== 'DRAFT') throw new AppError('CONFLICT', 'Reopen the bill first');
  one(
    await tx
      .delete(billAdjustments)
      .where(and(eq(billAdjustments.orgId, ctx.orgId), eq(billAdjustments.billId, bill.id), eq(billAdjustments.id, adjustmentId)))
      .returning(),
    'Discount not found',
  );
  const fresh = await lockBill(tx, ctx, bill.id);
  await recompute(tx, ctx, fresh, config, (bill.taxBasisMethod as MethodType) ?? null);
  await writeAudit(tx, ctx, { action: 'bill.discount_removed', entityType: 'bill', entityId: bill.id, after: { adjustmentId } });
  return getBill(ctx, bill.id, tx);
}

/** Tax can depend on how the guest pays (§14.2): recalculate before any payment and report the difference. */
export async function setTaxBasis(tx: Tx, ctx: TenantContext, bill: FullBill, config: BranchConfig, method: MethodType): Promise<{ bill: FullBill; differencePaisa: number }> {
  if (bill.status !== 'DRAFT' && bill.status !== 'ISSUED') throw new AppError('CONFLICT', 'Part of this bill is already paid');
  if (bill.taxBasisMethod === method) return { bill, differencePaisa: 0 };
  const before = bill.totalPaisa;
  await recompute(tx, ctx, bill, config, method);
  const after = await getBill(ctx, bill.id, tx);
  return { bill: after, differencePaisa: after.totalPaisa - before };
}

/** Applies a verified payment or refund and returns the bill's new status. */
export async function applyPaid(tx: Tx, ctx: TenantContext, billId: string, deltaPaisa: number): Promise<BillRow> {
  const bill = await lockBill(tx, ctx, billId);
  const paid = bill.paidPaisa + deltaPaisa;
  if (paid < 0) throw new AppError('CONFLICT', 'Refund is larger than what was paid');
  if (paid > bill.totalPaisa) throw new AppError('CONFLICT', 'Payment is larger than what is left to pay');
  const [row] = await tx
    .update(bills)
    .set({ paidPaisa: paid, version: sql`${bills.version} + 1` })
    .where(and(scope(ctx), eq(bills.id, billId)))
    .returning();
  const next = statusForPaid(paid, bill.totalPaisa);
  return next === row.status ? row : moveBill(tx, ctx, row, next);
}

export async function setExternalRef(tx: Tx, ctx: TenantContext, billId: string, ref: string): Promise<void> {
  await tx
    .update(bills)
    .set({ externalInvoiceRef: ref })
    .where(and(scope(ctx), eq(bills.id, billId)));
}

/** End-of-day figures for the cashier (§11.4). */
export async function dayTotals(ctx: TenantContext, businessDate: string): Promise<{ bills: number; grossPaisa: number; discountPaisa: number; taxPaisa: number; serviceChargePaisa: number; totalPaisa: number; voids: number; voidedPaisa: number; unpaidPaisa: number }> {
  const [r] = await db()
    .select({
      bills: sql<number>`count(*) filter (where ${bills.status} in ('ISSUED','PARTIALLY_PAID','PAID'))::int`,
      grossPaisa: sql<number>`coalesce(sum(${bills.subtotalPaisa}) filter (where ${bills.status} in ('ISSUED','PARTIALLY_PAID','PAID')),0)::bigint`,
      discountPaisa: sql<number>`coalesce(sum(${bills.discountPaisa}) filter (where ${bills.status} in ('ISSUED','PARTIALLY_PAID','PAID')),0)::bigint`,
      taxPaisa: sql<number>`coalesce(sum(${bills.taxPaisa}) filter (where ${bills.status} in ('ISSUED','PARTIALLY_PAID','PAID')),0)::bigint`,
      serviceChargePaisa: sql<number>`coalesce(sum(${bills.serviceChargePaisa}) filter (where ${bills.status} in ('ISSUED','PARTIALLY_PAID','PAID')),0)::bigint`,
      totalPaisa: sql<number>`coalesce(sum(${bills.totalPaisa}) filter (where ${bills.status} in ('ISSUED','PARTIALLY_PAID','PAID')),0)::bigint`,
      voids: sql<number>`count(*) filter (where ${bills.status} = 'VOIDED')::int`,
      voidedPaisa: sql<number>`coalesce(sum(${bills.totalPaisa}) filter (where ${bills.status} = 'VOIDED'),0)::bigint`,
      unpaidPaisa: sql<number>`coalesce(sum(${bills.totalPaisa} - ${bills.paidPaisa}) filter (where ${bills.status} in ('ISSUED','PARTIALLY_PAID')),0)::bigint`,
    })
    .from(bills)
    .where(and(scope(ctx), eq(bills.businessDate, businessDate)));
  return Object.fromEntries(Object.entries(r).map(([k, v]) => [k, Number(v)])) as Awaited<ReturnType<typeof dayTotals>>;
}

export type { CalcInput, CalcResult };
