import 'server-only';
import { writeAudit } from '@/core/audit';
import { withTx, type Tx } from '@/core/db';
import { AppError } from '@/core/errors';
import { emit } from '@/core/outbox';
import { rateLimit } from '@/core/ratelimit';
import { signal } from '@/core/realtime';
import type { BranchContext } from '@/core/tenant';
import { clock, isOpenAt } from '@/core/time';
import { getConfig, getConfigVersion, type BranchConfig } from '@/modules/config';
import { lockTable } from '@/modules/floor';
import { cancelTicketItemFor, cancelTickets, createTickets } from '@/modules/kitchen';
import { linkVisit, memberOfVisit } from '@/modules/loyalty';
import { currentMenu, soldOutIds } from '@/modules/menu';
import {
  activeOrderCount,
  cancelItem,
  findByIdempotency,
  findByTableAndKey,
  getOrder,
  guestMayCancel,
  insertOrder,
  lockOrder,
  moveOrder,
  moveOrdersToVisit,
  ordersInLastHour,
  ordersOfVisit,
  validateCart,
  visitHasOrders,
  wouldBeWastage,
  type OrderWithItems,
  type PlaceOrderInput,
} from '@/modules/ordering';
import { moveRequestsToVisit } from '@/modules/service';
import {
  blockGuestsOfVisit,
  getVisit,
  guestOf,
  isDeviceBlocked,
  JOINED,
  joinVisit,
  liveVisitAtTable,
  takeawayVisitOfDevice,
  lockVisit,
  moveGuests,
  moveVisitStatus,
  openVisitTx,
  orderingAllowed,
  pendingVisitsOlderThan,
  touchVisit,
  visitForPhone,
  waitingAtTable,
  type VisitRow,
} from '@/modules/session';
import { backgroundContext } from './context';
import { settleOrderFromTickets } from './kitchen';

export interface PlacedOrder {
  order: OrderWithItems;
  visit: VisitRow;
  repeated: boolean;
}

/** Why a guest cannot order right now; null when they can. Also drives the guest screen. */
export function orderingBlock(ctx: BranchContext, config: BranchConfig, flags: { qr: boolean }, table: { qrOrderingPaused: boolean }): string | null {
  if (ctx.org.status === 'suspended' || ctx.org.status === 'cancelled') return 'suspended';
  if (ctx.branch.status === 'closed') return 'branch_closed';
  if (ctx.branch.status === 'paused') return 'branch_paused';
  if (ctx.branch.qrOrderingPaused || table.qrOrderingPaused) return 'paused';
  if (!flags.qr) return 'qr_off';
  if (config.ordering.respectOpeningHours && !isOpenAt(config.hours as Record<string, { open: string; close: string }[]>, clock.now(), ctx.branch.timezone)) return 'closed_hours';
  return null;
}

/** Tickets go to the kitchen the moment an order is submitted; never while it waits for approval. */
async function sendToKitchen(tx: Tx, ctx: BranchContext, order: OrderWithItems): Promise<void> {
  await createTickets(tx, ctx, order);
  await signal(tx, ctx, ['orders', 'kitchen'], 'order', order.id);
  await emit(tx, ctx, 'order.submitted', { orderId: order.id });
}

/** Cards one table may have waiting at once. A big party on many phones fits; a flood from a shared photo does not (D-90). */
const MAX_WAITING_PER_TABLE = 12;

interface PlaceOptions {
  tableId: string;
  input: PlaceOrderInput;
  source: 'guest_qr' | 'staff';
  device?: { hash: string; locale: string };
  qrEnabled?: boolean;
}

/**
 * The critical path (§3.6). One transaction: lock the table, find or open the visit, validate against the
 * published menu, write order + snapshots + number + tickets. Idempotent by key.
 */
export async function placeOrder(ctx: BranchContext, o: PlaceOptions): Promise<PlacedOrder> {
  const current = await getConfig(ctx);
  return withTx(async (tx) => {
    // Everything at one table happens in order: double taps and two phones cannot race (D-14).
    const table = await lockTable(tx, ctx, o.tableId);
    if (!table.isActive) throw new AppError('QR_INACTIVE');
    // At a takeaway point each guest has a visit of their own; staff counter orders always start a new one (D-60).
    const takeaway = table.kind === 'takeaway';
    const guest = o.source === 'guest_qr';
    const seated = takeaway ? null : await liveVisitAtTable(ctx, o.tableId, tx);
    // Staff order for whoever sits there. A phone orders into that visit only once it was let in; until then it has its own (D-90).
    const anyPhone = seated ? !(await getConfigVersion(ctx, seated.configVersion, tx)).config.session.tableCode : false;
    let visit = takeaway
      ? o.device
        ? await takeawayVisitOfDevice(ctx, o.tableId, o.device.hash, tx)
        : null
      : guest
        ? await visitForPhone(ctx, { tableId: o.tableId, seated, deviceHash: o.device?.hash ?? null, anyPhone }, tx)
        : seated;

    const earlier = visit ? await findByIdempotency(ctx, visit.id, o.input.idempotencyKey, tx) : await findByTableAndKey(ctx, o.tableId, o.input.idempotencyKey, tx);
    if (earlier) {
      const order = await getOrder(ctx, earlier.id, tx);
      return { order, visit: visit ?? (await lockVisit(tx, ctx, earlier.sessionId)), repeated: true };
    }

    const pinned = visit ? await getConfigVersion(ctx, visit.configVersion, tx) : current;
    const config = pinned.config;

    if (guest) {
      const block = orderingBlock(ctx, current.config, { qr: o.qrEnabled ?? true }, table);
      if (block) throw new AppError(block === 'suspended' ? 'ORG_SUSPENDED' : 'ORDERING_CLOSED', block, { reason: block });
      if (o.device && (await isDeviceBlocked(ctx, o.device.hash, tx))) throw new AppError('GUEST_BLOCKED');
      if (!visit && !seated && !takeaway && config.session.opening === 'staff_opens') throw new AppError('ORDERING_CLOSED', 'staff_opens', { reason: 'staff_opens' });
      if (!takeaway && config.ordering.scope === 'after_first_order' && !(seated && (await visitHasOrders(ctx, seated.id, tx)))) throw new AppError('ORDERING_CLOSED', 'first_order_by_staff', { reason: 'first_order_by_staff' });
    }
    if (visit) {
      const state = orderingAllowed(visit.status, config.ordering.allowOrdersAfterBillRequested || !guest);
      if (state === 'closed') throw new AppError('VISIT_CLOSED');
      if (state === 'bill_open') throw new AppError('ORDERING_CLOSED', 'bill_open', { reason: 'bill_open' });
      if (state === 'bill_requested') throw new AppError('ORDERING_CLOSED', 'bill_requested', { reason: 'bill_requested' });
      if (guest && (await ordersInLastHour(ctx, visit.id, tx)) >= config.ordering.maxOrdersPerVisitPerHour) throw new AppError('RATE_LIMITED', 'Too many orders', { rule: 'maxOrdersPerVisitPerHour' });
    }

    const menu = await currentMenu(ctx, tx);
    if (!menu) throw new AppError('ORDERING_CLOSED', 'no_menu', { reason: 'no_menu' });
    const cart = validateCart(menu.snapshot, await soldOutIds(ctx, tx), config, o.input.lines, { at: clock.now(), timeZone: ctx.branch.timezone, staff: !guest });

    const party = visit ?? seated;
    const isFirst = !party || !(await visitHasOrders(ctx, party.id, tx));
    if (!visit) {
      // At an open table a phone nobody let in always waits for a yes, whatever the opening mode (D-90).
      const status = guest && (seated || config.session.opening === 'guest_with_staff_approval') ? 'PENDING_APPROVAL' : 'OPEN';
      if (status === 'PENDING_APPROVAL' && !takeaway && (await waitingAtTable(ctx, o.tableId, tx)) >= MAX_WAITING_PER_TABLE) throw new AppError('RATE_LIMITED', 'Too many orders wait at this table', { rule: 'maxWaitingPerTable' });
      const pickup = takeaway ? pickupFor(current.config, o.input.pickup, guest) : undefined;
      visit = await openVisitTx(tx, ctx, { tableId: o.tableId, status, via: guest ? 'guest' : 'staff', configVersion: pinned.version, takeaway: pickup });
    } else if (visit.status === 'BILL_REQUESTED') {
      visit = await moveVisitStatus(tx, ctx, visit, 'OPEN');
    }
    const device = o.device ? await joinVisit(tx, ctx, visit.id, o.device.hash, o.device.locale) : null;
    const order = await insertOrder(tx, ctx, {
      visitId: visit.id,
      tableId: visit.tableId,
      status: visit.status === 'PENDING_APPROVAL' ? 'PENDING_APPROVAL' : 'SUBMITTED',
      source: o.source,
      guestId: device?.id ?? null,
      menuVersionId: menu.versionId,
      configVersion: visit.configVersion,
      idempotencyKey: o.input.idempotencyKey,
      cart,
      note: o.input.note || null,
      isFirst,
    });
    if (order.status === 'SUBMITTED') await sendToKitchen(tx, ctx, order);
    else {
      await signal(tx, ctx, ['orders', 'service'], 'order', order.id);
      await emit(tx, ctx, 'visit.pending', { visitId: visit.id, tableId: visit.tableId });
    }
    await touchVisit(tx, ctx, visit.id);
    await signal(tx, ctx, 'tables', 'visit', visit.id);
    return { order, visit, repeated: false };
  });
}

/** Who collects a takeaway order and when, checked against the branch's takeaway settings (D-60). */
function pickupFor(config: BranchConfig, pickup: PlaceOrderInput['pickup'], guest: boolean): { name: string | null; at: Date | null } {
  if (guest && !config.takeaway.enabled) throw new AppError('ORDERING_CLOSED', 'takeaway_off', { reason: 'takeaway_off' });
  if (guest && !pickup?.name) throw new AppError('VALIDATION', 'Name for pickup needed', { field: 'pickup.name' });
  const at = pickup?.at ? new Date(pickup.at) : null;
  if (at) {
    if (!config.takeaway.orderAhead) throw new AppError('VALIDATION', 'Order-ahead is off', { field: 'pickup.at' });
    const now = clock.now().getTime();
    // A minute of slack for the clock on the guest's phone.
    if (at.getTime() < now + (config.takeaway.leadMinutes - 1) * 60_000) throw new AppError('VALIDATION', 'Pickup time too soon', { field: 'pickup.at', leadMinutes: config.takeaway.leadMinutes });
    if (at.getTime() > now + config.takeaway.aheadHours * 3_600_000) throw new AppError('VALIDATION', 'Pickup time too far ahead', { field: 'pickup.at', aheadHours: config.takeaway.aheadHours });
  }
  return { name: pickup?.name ?? null, at };
}

/** Every order waiting in this visit goes to the kitchen (D-31). */
async function submitPending(tx: Tx, ctx: BranchContext, visitId: string, by: 'staff' | 'system' = 'staff'): Promise<number> {
  let n = 0;
  for (const o of await ordersOfVisit(ctx, visitId, tx)) {
    if (o.status !== 'PENDING_APPROVAL') continue;
    const moved = await moveOrder(tx, ctx, o, 'SUBMITTED', by);
    await sendToKitchen(tx, ctx, { ...moved, items: o.items });
    n++;
  }
  return n;
}

/**
 * A waiting phone joins the open visit of its table (D-90): itself, its orders, what it asked for and its stamp
 * card. The waiting visit ends. The caller holds the table lock. Returns how many orders went to the kitchen.
 */
async function joinOpenVisit(tx: Tx, ctx: BranchContext, waiting: VisitRow, seated: VisitRow, by: 'staff' | 'system'): Promise<number> {
  const open = await lockVisit(tx, ctx, seated.id);
  if (open.status === 'BILL_REQUESTED') await moveVisitStatus(tx, ctx, open, 'OPEN');
  await moveOrdersToVisit(tx, ctx, waiting.id, open.id);
  await moveGuests(tx, ctx, waiting.id, open.id);
  await moveRequestsToVisit(tx, ctx, waiting.id, open.id);
  const member = await memberOfVisit(ctx, waiting.id, tx);
  if (member && !(await memberOfVisit(ctx, open.id, tx))) await linkVisit(tx, ctx, open.id, member.id);
  await moveVisitStatus(tx, ctx, waiting, 'CANCELLED', { reason: JOINED });
  const orders = await submitPending(tx, ctx, open.id, by);
  await touchVisit(tx, ctx, open.id);
  await emit(tx, ctx, 'visit.decided', { visitId: waiting.id });
  await signal(tx, ctx, ['tables', 'service', 'orders'], 'visit', open.id);
  return orders;
}

/** Staff say yes to one phone. It opens the table, or joins the visit that is open there already (D-90). */
export async function approveVisit(ctx: BranchContext, visitId: string): Promise<{ orders: number; visitId: string }> {
  return withTx(async (tx) => {
    // The table first, as in placeOrder: two approvals at one table happen one after the other.
    await lockTable(tx, ctx, (await getVisit(ctx, visitId, tx)).tableId);
    const visit = await lockVisit(tx, ctx, visitId);
    if (visit.status !== 'PENDING_APPROVAL') {
      // Another waiter was faster with a yes. After a no there is nothing left to approve.
      if (visit.closeReason !== JOINED && (visit.status === 'CANCELLED' || visit.status === 'CLOSED')) throw new AppError('ILLEGAL_TRANSITION', 'Already refused or expired');
      return { orders: 0, visitId };
    }
    const seated = visit.kind === 'dine_in' ? await liveVisitAtTable(ctx, visit.tableId, tx) : null;
    if (seated) {
      if (orderingAllowed(seated.status, true) !== 'ok') throw new AppError('TABLE_BUSY', 'The last bill at this table is still open');
      const orders = await joinOpenVisit(tx, ctx, visit, seated, 'staff');
      await writeAudit(tx, ctx, { action: 'visit.approve', entityType: 'visit', entityId: seated.id, after: { joined: visitId } });
      return { orders, visitId: seated.id };
    }
    await moveVisitStatus(tx, ctx, visit, 'OPEN');
    const orders = await submitPending(tx, ctx, visitId);
    await writeAudit(tx, ctx, { action: 'visit.approve', entityType: 'visit', entityId: visitId });
    await emit(tx, ctx, 'visit.decided', { visitId });
    await signal(tx, ctx, ['tables', 'service'], 'visit', visitId);
    return { orders, visitId };
  });
}

/**
 * A phone at an open table types the code from the first phone (D-90). Knowing it is as good as the waiter's yes:
 * the phone is in, and an order it had waiting goes to the kitchen.
 */
export async function joinWithCode(ctx: BranchContext, i: { tableId: string; deviceHash: string; locale: string; code: string }): Promise<{ visitId: string; orders: number }> {
  await rateLimit('tableCodePerDevice', `${ctx.orgId}:${i.deviceHash}`);
  await rateLimit('tableCodePerTable', i.tableId);
  return withTx(async (tx) => {
    await lockTable(tx, ctx, i.tableId);
    if (await isDeviceBlocked(ctx, i.deviceHash, tx)) throw new AppError('GUEST_BLOCKED');
    const seated = await liveVisitAtTable(ctx, i.tableId, tx);
    if (!seated || seated.status === 'PAID') throw new AppError('VISIT_CLOSED');
    if (await guestOf(ctx, seated.id, i.deviceHash, tx)) return { visitId: seated.id, orders: 0 };
    if (!seated.joinCode || seated.joinCode !== i.code) throw new AppError('WRONG_CODE');
    const { config } = await getConfigVersion(ctx, seated.configVersion, tx);
    const waiting = await visitForPhone(ctx, { tableId: i.tableId, seated, deviceHash: i.deviceHash, anyPhone: false }, tx);
    if (!waiting) {
      await joinVisit(tx, ctx, seated.id, i.deviceHash, i.locale);
      await signal(tx, ctx, 'tables', 'visit', seated.id);
      return { visitId: seated.id, orders: 0 };
    }
    const state = orderingAllowed(seated.status, config.ordering.allowOrdersAfterBillRequested);
    if (state !== 'ok') throw new AppError('ORDERING_CLOSED', state, { reason: state });
    const orders = await joinOpenVisit(tx, ctx, await lockVisit(tx, ctx, waiting.id), seated, 'system');
    return { visitId: seated.id, orders };
  });
}

/** Staff say no to one phone. With `block` (nobody was at the table) that phone cannot order or call here for 12 hours (D-90). */
export async function rejectVisit(ctx: BranchContext, visitId: string, reason: string, opts: { block?: boolean } = {}): Promise<void> {
  if (reason.trim().length < 3) throw new AppError('REASON_REQUIRED');
  await withTx(async (tx) => {
    const visit = await lockVisit(tx, ctx, visitId);
    await moveVisitStatus(tx, ctx, visit, 'CANCELLED', { reason });
    for (const o of await ordersOfVisit(ctx, visitId, tx)) if (o.status === 'PENDING_APPROVAL') await moveOrder(tx, ctx, o, 'REJECTED', 'staff', { reason });
    const blocked = opts.block ? await blockGuestsOfVisit(tx, ctx, visitId) : 0;
    await writeAudit(tx, ctx, { action: 'visit.reject', entityType: 'visit', entityId: visitId, reason, ...(blocked ? { after: { blockedPhones: blocked } } : {}) });
    await emit(tx, ctx, 'visit.decided', { visitId });
    await signal(tx, ctx, ['tables', 'orders', 'service'], 'visit', visitId);
  });
}

/** Sweeper: pending visits nobody approved (§8.3, D-30). Each branch uses its own expiry. */
export async function expirePendingVisits(): Promise<number> {
  let n = 0;
  const now = clock.now();
  for (const v of await pendingVisitsOlderThan(new Date(now.getTime() - 60_000))) {
    const ctx = (await backgroundContext(v.orgId, v.branchId, 'expiry')) as BranchContext | null;
    if (!ctx) continue;
    const { config } = await getConfigVersion(ctx, v.configVersion);
    if (now.getTime() - v.createdAt.getTime() < config.session.pendingApprovalExpiryMinutes * 60_000) continue;
    await withTx(async (tx) => {
      const visit = await lockVisit(tx, ctx, v.id);
      if (visit.status !== 'PENDING_APPROVAL') return;
      await moveVisitStatus(tx, ctx, visit, 'CANCELLED', { reason: 'approval_expired' });
      for (const o of await ordersOfVisit(ctx, v.id, tx)) if (o.status === 'PENDING_APPROVAL') await moveOrder(tx, ctx, o, 'CANCELLED', 'system', { reason: 'approval_expired' });
      await emit(tx, ctx, 'visit.decided', { visitId: v.id });
      await signal(tx, ctx, ['tables', 'orders', 'service'], 'visit', v.id);
      n++;
    });
  }
  return n;
}

/** Guest changes their mind before the kitchen starts. */
export async function guestCancelOrder(ctx: BranchContext, visitId: string, orderId: string): Promise<void> {
  await withTx(async (tx) => {
    const order = await lockOrder(tx, ctx, orderId);
    if (order.sessionId !== visitId) throw new AppError('NOT_FOUND', 'Order not found');
    const { config } = await getConfigVersion(ctx, order.configVersion, tx);
    if (!config.ordering.guestCanCancelBeforeAccepted || !guestMayCancel(order.status)) throw new AppError('ILLEGAL_TRANSITION', 'Too late to cancel');
    await moveOrder(tx, ctx, order, 'CANCELLED', 'guest', { reason: 'guest' });
    await cancelTickets(tx, ctx, orderId, 'system', 'guest cancelled');
    const visit = await lockVisit(tx, ctx, visitId);
    // The only order of a visit nobody approved yet: the visit goes too.
    if (visit.status === 'PENDING_APPROVAL' && (await activeOrderCount(ctx, visitId, tx)) === 0) {
      await moveVisitStatus(tx, ctx, visit, 'CANCELLED', { reason: 'guest cancelled' });
      await emit(tx, ctx, 'visit.decided', { visitId });
    }
    await emit(tx, ctx, 'order.cancelled', { orderId });
    await signal(tx, ctx, ['orders', 'kitchen', 'tables'], 'order', orderId);
  });
}

export async function staffCancelOrder(ctx: BranchContext, orderId: string, reason: string): Promise<void> {
  if (reason.trim().length < 3) throw new AppError('REASON_REQUIRED');
  await withTx(async (tx) => {
    const order = await lockOrder(tx, ctx, orderId);
    const wastage = wouldBeWastage(order.status);
    await moveOrder(tx, ctx, order, 'CANCELLED', 'staff', { reason, wastage });
    await cancelTickets(tx, ctx, orderId, 'staff', reason);
    await writeAudit(tx, ctx, { action: 'order.cancel', entityType: 'order', entityId: orderId, before: { status: order.status }, after: { wastage }, reason });
    await emit(tx, ctx, 'order.cancelled', { orderId });
    await signal(tx, ctx, ['orders', 'kitchen'], 'order', orderId);
  });
}

export async function rejectOrder(ctx: BranchContext, orderId: string, reason: string): Promise<void> {
  if (reason.trim().length < 3) throw new AppError('REASON_REQUIRED');
  await withTx(async (tx) => {
    const order = await lockOrder(tx, ctx, orderId);
    await moveOrder(tx, ctx, order, 'REJECTED', 'kitchen', { reason });
    await cancelTickets(tx, ctx, orderId, 'kitchen', reason);
    await writeAudit(tx, ctx, { action: 'order.reject', entityType: 'order', entityId: orderId, before: { status: order.status }, reason });
    await emit(tx, ctx, 'order.cancelled', { orderId });
    await signal(tx, ctx, ['orders', 'kitchen'], 'order', orderId);
  });
}

/** One line off the order, by the kitchen (unavailable) or the cashier. The rest continues (§8.1). */
export async function cancelOrderItem(ctx: BranchContext, i: { orderId: string; orderItemId: string; reason: string; by: 'kitchen' | 'staff' }): Promise<{ menuItemId: string; orderCancelled: boolean }> {
  if (i.reason.trim().length < 3) throw new AppError('REASON_REQUIRED');
  return withTx(async (tx) => {
    const order = await lockOrder(tx, ctx, i.orderId);
    if (order.status === 'SERVED' && i.by === 'kitchen') throw new AppError('ILLEGAL_TRANSITION', 'Already served');
    if (order.status === 'CANCELLED' || order.status === 'REJECTED') throw new AppError('ILLEGAL_TRANSITION', 'Order is closed');
    const { item, remaining } = await cancelItem(tx, ctx, order, i.orderItemId, i.reason);
    const touched = await cancelTicketItemFor(tx, ctx, i.orderItemId);
    if (remaining === 0 && order.status !== 'SERVED') {
      await moveOrder(tx, ctx, order, 'CANCELLED', i.by === 'kitchen' ? 'system' : 'staff', { reason: i.reason, wastage: wouldBeWastage(order.status) });
      await cancelTickets(tx, ctx, i.orderId, i.by, i.reason);
      await emit(tx, ctx, 'order.cancelled', { orderId: i.orderId });
    } else {
      if (touched) await settleOrderFromTickets(tx, ctx, i.orderId, touched.ticketId, i.by);
      // Cancelled before the kitchen started on it: its ingredients can go back on the shelf (D-65).
      if (!wouldBeWastage(order.status)) await emit(tx, ctx, 'order_item.cancelled', { orderId: i.orderId, orderItemId: i.orderItemId });
    }
    await writeAudit(tx, ctx, { action: 'order.item_cancel', entityType: 'order_item', entityId: i.orderItemId, reason: i.reason, after: { by: i.by } });
    await signal(tx, ctx, ['orders', 'kitchen'], 'order', i.orderId);
    return { menuItemId: item.menuItemId, orderCancelled: remaining === 0 };
  });
}
