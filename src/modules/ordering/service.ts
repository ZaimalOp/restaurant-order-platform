import 'server-only';
import { and, asc, eq, gte, inArray, sql } from 'drizzle-orm';

import { changed, db, one, type Conn, type Tx } from '@/core/db';
import { AppError } from '@/core/errors';
import { actorId, requireBranch, staffId, type TenantContext } from '@/core/tenant';
import { businessDate, clock } from '@/core/time';
import type { BranchConfig } from '@/modules/config';
import { isCategoryOpen, priceLine, type MenuSnapshot, type PricedLine } from '@/modules/menu';
import { ACTIVE_ORDER, orderMachine, type OrderActor, type OrderStatus } from './domain/order';
import type { CartLine } from './client';
import { orderEvents, orderItemModifiers, orderItems, orders } from './schema';

export type OrderRow = typeof orders.$inferSelect;
export type OrderItemRow = typeof orderItems.$inferSelect;
export type OrderModifierRow = typeof orderItemModifiers.$inferSelect;
export interface OrderWithItems extends OrderRow {
  items: (OrderItemRow & { modifiers: OrderModifierRow[] })[];
}

const scope = (ctx: TenantContext) => {
  const b = requireBranch(ctx);
  return and(eq(orders.orgId, b.orgId), eq(orders.branchId, b.branchId));
};

// ── Queries ─────────────────────────────────────────────────────────────────
async function attachItems(ctx: TenantContext, rows: OrderRow[], conn: Conn): Promise<OrderWithItems[]> {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const items = await conn
    .select()
    .from(orderItems)
    .where(and(eq(orderItems.orgId, ctx.orgId), inArray(orderItems.orderId, ids)))
    .orderBy(asc(orderItems.sortOrder));
  const mods = items.length
    ? await conn
        .select()
        .from(orderItemModifiers)
        .where(
          and(
            eq(orderItemModifiers.orgId, ctx.orgId),
            inArray(
              orderItemModifiers.orderItemId,
              items.map((i) => i.id),
            ),
          ),
        )
    : [];
  return rows.map((r) => ({
    ...r,
    items: items
      .filter((i) => i.orderId === r.id)
      .map((i) => ({ ...i, modifiers: mods.filter((m) => m.orderItemId === i.id) })),
  }));
}

export async function getOrder(ctx: TenantContext, id: string, conn: Conn = db()): Promise<OrderWithItems> {
  const rows = await conn
    .select()
    .from(orders)
    .where(and(scope(ctx), eq(orders.id, id)));
  return (await attachItems(ctx, [one(rows, 'Order not found')], conn))[0];
}

export async function lockOrder(tx: Tx, ctx: TenantContext, id: string): Promise<OrderWithItems> {
  const rows = await tx
    .select()
    .from(orders)
    .where(and(scope(ctx), eq(orders.id, id)))
    .for('update');
  return (await attachItems(ctx, [one(rows, 'Order not found')], tx))[0];
}

export async function ordersOfVisit(ctx: TenantContext, visitId: string, conn: Conn = db()): Promise<OrderWithItems[]> {
  const rows = await conn
    .select()
    .from(orders)
    .where(and(scope(ctx), eq(orders.sessionId, visitId)))
    .orderBy(asc(orders.createdAt));
  return attachItems(ctx, rows, conn);
}

export async function ordersOfVisits(
  ctx: TenantContext,
  visitIds: string[],
  conn: Conn = db(),
): Promise<OrderWithItems[]> {
  if (!visitIds.length) return [];
  const rows = await conn
    .select()
    .from(orders)
    .where(and(scope(ctx), inArray(orders.sessionId, visitIds)))
    .orderBy(asc(orders.createdAt));
  return attachItems(ctx, rows, conn);
}

export async function ordersByIds(
  ctx: TenantContext,
  ids: string[],
  conn: Conn = db(),
): Promise<Map<string, OrderWithItems>> {
  if (!ids.length) return new Map();
  const rows = await conn
    .select()
    .from(orders)
    .where(and(scope(ctx), inArray(orders.id, [...new Set(ids)])));
  return new Map((await attachItems(ctx, rows, conn)).map((o) => [o.id, o]));
}

export async function ordersInStatus(
  ctx: TenantContext,
  statuses: OrderStatus[],
  conn: Conn = db(),
): Promise<OrderWithItems[]> {
  const rows = await conn
    .select()
    .from(orders)
    .where(and(scope(ctx), inArray(orders.status, statuses)))
    .orderBy(asc(orders.createdAt));
  return attachItems(ctx, rows, conn);
}

export async function activeOrderCount(ctx: TenantContext, visitId: string, conn: Conn = db()): Promise<number> {
  const [{ n }] = await conn
    .select({ n: sql<number>`count(*)::int` })
    .from(orders)
    .where(and(scope(ctx), eq(orders.sessionId, visitId), inArray(orders.status, [...ACTIVE_ORDER])));
  return n;
}

export async function findByIdempotency(
  ctx: TenantContext,
  visitId: string,
  key: string,
  conn: Conn = db(),
): Promise<OrderRow | null> {
  const [row] = await conn
    .select()
    .from(orders)
    .where(and(scope(ctx), eq(orders.sessionId, visitId), eq(orders.idempotencyKey, key)));
  return row ?? null;
}

/** Same device and key, whatever visit it landed on: a retry after the first order opened a visit finds it. */
export async function findByTableAndKey(
  ctx: TenantContext,
  tableId: string,
  key: string,
  conn: Conn,
): Promise<OrderRow | null> {
  const [row] = await conn
    .select()
    .from(orders)
    .where(
      and(
        scope(ctx),
        eq(orders.tableId, tableId),
        eq(orders.idempotencyKey, key),
        gte(orders.createdAt, new Date(clock.now().getTime() - 12 * 3_600_000)),
      ),
    )
    .limit(1);
  return row ?? null;
}

export async function ordersInLastHour(ctx: TenantContext, visitId: string, conn: Conn): Promise<number> {
  const [{ n }] = await conn
    .select({ n: sql<number>`count(*)::int` })
    .from(orders)
    .where(
      and(
        scope(ctx),
        eq(orders.sessionId, visitId),
        eq(orders.source, 'guest_qr'),
        gte(orders.createdAt, new Date(clock.now().getTime() - 3_600_000)),
      ),
    );
  return n;
}

/** Whether the restaurant ever took an order in any branch: from then on its currency is fixed (D-89). */
export async function orgHasOrders(ctx: TenantContext, conn: Conn = db()): Promise<boolean> {
  return (await conn.select({ id: orders.id }).from(orders).where(eq(orders.orgId, ctx.orgId)).limit(1)).length > 0;
}

/** Whether this branch has taken any order yet (the Getting started checklist, D-70). */
export async function branchHasOrders(ctx: TenantContext, conn: Conn = db()): Promise<boolean> {
  const rows = await conn.select({ id: orders.id }).from(orders).where(scope(ctx)).limit(1);
  return rows.length > 0;
}

/** A waiting phone joins the open visit of its table: its orders go onto that visit, and so onto that bill (D-90). */
export async function moveOrdersToVisit(tx: Tx, ctx: TenantContext, fromVisitId: string, toVisitId: string): Promise<void> {
  const first = !(await visitHasOrders(ctx, toVisitId, tx));
  await tx
    .update(orders)
    .set({ sessionId: toVisitId, ...(first ? {} : { isFirst: false }), version: sql`${orders.version} + 1` })
    .where(and(scope(ctx), eq(orders.sessionId, fromVisitId)));
}

export async function visitHasOrders(ctx: TenantContext, visitId: string, conn: Conn): Promise<boolean> {
  const rows = await conn
    .select({ id: orders.id })
    .from(orders)
    .where(and(scope(ctx), eq(orders.sessionId, visitId)))
    .limit(1);
  return rows.length > 0;
}

export async function visitHasOrdersAtTable(
  ctx: TenantContext,
  visitId: string,
  tableId: string,
  conn: Conn = db(),
): Promise<boolean> {
  const rows = await conn
    .select({ id: orders.id })
    .from(orders)
    .where(and(scope(ctx), eq(orders.sessionId, visitId), eq(orders.tableId, tableId)))
    .limit(1);
  return rows.length > 0;
}

// ── Numbers: business-day counters incremented inside the caller's transaction ──
async function nextNumber(
  tx: Tx,
  ctx: TenantContext,
  column: 'last_order_number' | 'last_bill_number',
): Promise<{ number: number; businessDate: string }> {
  const b = requireBranch(ctx);
  const date = businessDate(clock.now(), b.branch.businessDayStartsAt, b.branch.timezone);
  const col = sql.raw(column);
  const [row] = await tx.execute<{ n: number }>(sql`
    insert into branch_counters (org_id, branch_id, business_date, ${col}) values (${b.orgId}, ${b.branchId}, ${date}::date, 1)
    on conflict (branch_id, business_date) do update set ${col} = branch_counters.${col} + 1 returning ${col} as n`);
  return { number: Number(row.n), businessDate: date };
}
export const allocateOrderNumber = (tx: Tx, ctx: TenantContext) => nextNumber(tx, ctx, 'last_order_number');
export const allocateBillNumber = (tx: Tx, ctx: TenantContext) => nextNumber(tx, ctx, 'last_bill_number');

// ── Validation against the published menu and live availability (§10.3) ─────
export interface LineError {
  index: number;
  itemId: string;
  problem: string;
  groupId?: string;
}
export interface ValidCart {
  lines: { priced: PricedLine; cart: CartLine }[];
  totalPaisa: number;
}

export function validateCart(
  menu: MenuSnapshot,
  soldOut: ReadonlySet<string>,
  config: BranchConfig,
  lines: CartLine[],
  opts: { at: Date; timeZone: string; staff: boolean },
): ValidCart {
  const errors: LineError[] = [];
  const categories = new Map(menu.categories.map((c) => [c.id, c]));
  const totalItems = lines.reduce((s, l) => s + l.quantity, 0);
  if (totalItems > config.ordering.maxItemsPerOrder)
    throw new AppError('VALIDATION', 'Too many items in one order', {
      limit: config.ordering.maxItemsPerOrder,
      rule: 'maxItemsPerOrder',
    });

  const priced: ValidCart['lines'] = [];
  const changedPrices: { index: number; itemId: string; seenPaisa: number; nowPaisa: number }[] = [];
  lines.forEach((l, index) => {
    if (l.quantity > config.ordering.maxQuantityPerLine)
      throw new AppError('VALIDATION', 'Quantity too large', {
        limit: config.ordering.maxQuantityPerLine,
        rule: 'maxQuantityPerLine',
      });
    if (l.note && !config.ordering.allowItemNotes)
      throw new AppError('VALIDATION', 'Notes are switched off', { rule: 'allowItemNotes' });
    if (l.note && l.note.length > config.ordering.noteMaxLength)
      throw new AppError('VALIDATION', 'Note is too long', {
        limit: config.ordering.noteMaxLength,
        rule: 'noteMaxLength',
      });
    if (soldOut.has(l.itemId)) return void errors.push({ index, itemId: l.itemId, problem: 'SOLD_OUT' });
    // Priced at this moment: a happy hour that is on now lowers the price (D-58).
    const r = priceLine(menu, l, opts.at);
    if (!r.ok) return void errors.push({ index, itemId: l.itemId, problem: r.problem, groupId: r.groupId });
    const category = categories.get(r.line.item.categoryId);
    if (!opts.staff && category && !isCategoryOpen(category, opts.at, opts.timeZone))
      return void errors.push({ index, itemId: l.itemId, problem: 'CATEGORY_CLOSED' });
    if (r.line.unitPaisa !== l.seenUnitPaisa)
      changedPrices.push({ index, itemId: l.itemId, seenPaisa: l.seenUnitPaisa, nowPaisa: r.line.unitPaisa });
    priced.push({ priced: r.line, cart: l });
  });
  if (errors.length) throw new AppError('ITEMS_UNAVAILABLE', 'Some items cannot be ordered', { lines: errors });
  if (changedPrices.length) throw new AppError('PRICE_CHANGED', 'Prices changed', { lines: changedPrices });
  return { lines: priced, totalPaisa: priced.reduce((s, l) => s + l.priced.unitPaisa * l.cart.quantity, 0) };
}

// ── Commands ────────────────────────────────────────────────────────────────
export async function recordOrderEvent(
  tx: Tx,
  ctx: TenantContext,
  orderId: string,
  from: string | null,
  to: string,
  reason?: string | null,
): Promise<void> {
  const a = ctx.actor;
  await tx
    .insert(orderEvents)
    .values({
      orgId: ctx.orgId,
      orderId,
      fromStatus: from,
      toStatus: to,
      actorType: a.type === 'platform' ? 'staff' : a.type,
      actorId: actorId(ctx),
      reason: reason ?? null,
      createdAt: clock.now(),
    });
}

export async function insertOrder(
  tx: Tx,
  ctx: TenantContext,
  i: {
    visitId: string;
    tableId: string;
    status: 'PENDING_APPROVAL' | 'SUBMITTED';
    source: 'guest_qr' | 'staff';
    guestId: string | null;
    menuVersionId: string;
    configVersion: number;
    idempotencyKey: string;
    cart: ValidCart;
    note: string | null;
    isFirst: boolean;
  },
): Promise<OrderWithItems> {
  const b = requireBranch(ctx);
  const now = clock.now();
  const n = await allocateOrderNumber(tx, ctx);
  const [order] = await tx
    .insert(orders)
    .values({
      orgId: b.orgId,
      branchId: b.branchId,
      sessionId: i.visitId,
      tableId: i.tableId,
      orderNumber: n.number,
      businessDate: n.businessDate,
      source: i.source,
      placedByGuestId: i.guestId,
      placedByUserId: i.source === 'staff' ? staffId(ctx) : null,
      status: i.status,
      menuVersionId: i.menuVersionId,
      configVersion: i.configVersion,
      idempotencyKey: i.idempotencyKey,
      itemsTotalPaisa: i.cart.totalPaisa,
      guestNote: i.note,
      isFirst: i.isFirst,
      submittedAt: i.status === 'SUBMITTED' ? now : null,
      createdAt: now,
    })
    .returning();
  const items = await tx
    .insert(orderItems)
    .values(
      i.cart.lines.map(({ priced, cart }, sortOrder) => ({
        orgId: b.orgId,
        orderId: order.id,
        menuItemId: priced.item.id,
        variantId: priced.variant?.id ?? null,
        nameEn: priced.item.nameEn,
        nameUr: priced.item.nameUr,
        variantNameEn: priced.variant?.nameEn ?? null,
        variantNameUr: priced.variant?.nameUr ?? null,
        unitPricePaisa: priced.unitPaisa,
        listUnitPaisa: priced.listUnitPaisa,
        dealId: priced.deal?.id ?? null,
        dealNameEn: priced.deal?.nameEn ?? null,
        dealNameUr: priced.deal?.nameUr ?? null,
        quantity: cart.quantity,
        note: cart.note || null,
        stationId: priced.item.stationId,
        sortOrder,
      })),
    )
    .returning();
  const mods = i.cart.lines.flatMap(({ priced }, idx) =>
    priced.options.map((o) => ({
      orgId: b.orgId,
      orderItemId: items[idx].id,
      modifierOptionId: o.option.id,
      groupNameEn: o.group.nameEn,
      optionNameEn: o.option.nameEn,
      optionNameUr: o.option.nameUr,
      priceDeltaPaisa: o.option.deltaPaisa,
    })),
  );
  const modRows = mods.length ? await tx.insert(orderItemModifiers).values(mods).returning() : [];
  await recordOrderEvent(tx, ctx, order.id, null, i.status);
  return { ...order, items: items.map((it) => ({ ...it, modifiers: modRows.filter((m) => m.orderItemId === it.id) })) };
}

const STAMP: Partial<Record<OrderStatus, keyof OrderRow>> = {
  SUBMITTED: 'submittedAt',
  ACCEPTED: 'acceptedAt',
  PREPARING: 'preparingAt',
  READY: 'readyAt',
  PICKED_UP: 'pickedUpAt',
  SERVED: 'servedAt',
  REJECTED: 'rejectedAt',
  CANCELLED: 'cancelledAt',
};

/** The only way an order changes status: legal transition, conditional update, event row. */
export async function moveOrder(
  tx: Tx,
  ctx: TenantContext,
  order: OrderRow,
  to: OrderStatus,
  actor: OrderActor,
  opts: { reason?: string; wastage?: boolean } = {},
): Promise<OrderRow> {
  orderMachine.transition(order.status, to, actor);
  const stamp = STAMP[to];
  const keepStamp = to === 'PREPARING' && order.preparingAt; // recall keeps the original start time
  const row = changed(
    await tx
      .update(orders)
      .set({
        status: to,
        ...(stamp && !keepStamp ? { [stamp]: clock.now() } : {}),
        ...(order.status === 'READY' && to === 'PREPARING' ? { readyAt: null } : {}),
        ...(to === 'REJECTED' ? { rejectionReason: opts.reason ?? null } : {}),
        ...(to === 'CANCELLED' ? { cancelReason: opts.reason ?? null, isWastage: opts.wastage ?? false } : {}),
        version: sql`${orders.version} + 1`,
      })
      .where(
        and(scope(ctx), eq(orders.id, order.id), eq(orders.status, order.status), eq(orders.version, order.version)),
      )
      .returning(),
  );
  await recordOrderEvent(tx, ctx, order.id, order.status, to, opts.reason);
  return row;
}

/** Cancels one line and recomputes the informational total. Returns what is left. */
export async function cancelItem(
  tx: Tx,
  ctx: TenantContext,
  order: OrderWithItems,
  orderItemId: string,
  reason: string,
): Promise<{ item: OrderItemRow; remaining: number }> {
  const item = order.items.find((x) => x.id === orderItemId);
  if (!item) throw new AppError('NOT_FOUND', 'Order item not found');
  changed(
    await tx
      .update(orderItems)
      .set({ status: 'cancelled', cancelReason: reason })
      .where(and(eq(orderItems.orgId, ctx.orgId), eq(orderItems.id, orderItemId), eq(orderItems.status, 'active')))
      .returning(),
    'This item is already cancelled',
  );
  const left = order.items.filter((x) => x.id !== orderItemId && x.status === 'active');
  await tx
    .update(orders)
    .set({ itemsTotalPaisa: left.reduce((s, x) => s + x.unitPricePaisa * x.quantity, 0) })
    .where(and(scope(ctx), eq(orders.id, order.id)));
  return { item, remaining: left.length };
}
