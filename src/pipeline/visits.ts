import 'server-only';
import { writeAudit } from '@/core/audit';
import { withTx } from '@/core/db';
import { AppError } from '@/core/errors';
import { isEnabled } from '@/core/flags';
import { emit } from '@/core/outbox';
import { signal } from '@/core/realtime';
import type { BranchContext } from '@/core/tenant';
import { hasBillableItems, liveBillOfVisit } from '@/modules/billing';
import { getConfig, getConfigVersion, type MethodType, type RequestType } from '@/modules/config';
import { getTable, lockTable } from '@/modules/floor';
import { handOffTickets } from '@/modules/kitchen';
import { activeOrderCount, lockOrder, moveOrder, ordersOfVisit } from '@/modules/ordering';
import { cancelRequestsOfVisit, completeRequestTx, completeTaskTx, insertRequest, moveTasksToTable, type RequestRow } from '@/modules/service';
import { addFeedback, getVisit, liveVisitAtTable, lockVisit, moveVisitStatus, openVisitTx, setGuestCount, setVisitTable, type VisitRow, setPayMethod } from '@/modules/session';
import { endClaimTasks } from './billing';

export async function openVisit(ctx: BranchContext, i: { tableId: string; guestCount?: number | null; notes?: string | null }): Promise<VisitRow> {
  const cfg = await getConfig(ctx);
  return withTx(async (tx) => {
    await lockTable(tx, ctx, i.tableId);
    const existing = await liveVisitAtTable(ctx, i.tableId, tx);
    if (existing) throw new AppError('CONFLICT', 'This table already has an open visit');
    const visit = await openVisitTx(tx, ctx, { tableId: i.tableId, status: 'OPEN', via: 'staff', configVersion: cfg.version, guestCount: i.guestCount, notes: i.notes });
    await writeAudit(tx, ctx, { action: 'visit.open', entityType: 'visit', entityId: visit.id });
    await signal(tx, ctx, 'tables', 'visit', visit.id);
    return visit;
  });
}

export async function updateGuestCount(ctx: BranchContext, visitId: string, guestCount: number): Promise<void> {
  await withTx(async (tx) => {
    await lockVisit(tx, ctx, visitId);
    await setGuestCount(tx, ctx, visitId, guestCount);
    await signal(tx, ctx, 'tables', 'visit', visitId);
  });
}

/** Guest or staff asks for something at a table. Works before any visit exists ("Call waiter" is always available). */
export async function createServiceRequest(
  ctx: BranchContext,
  i: { tableId: string; visitId: string | null; type: RequestType; note?: string | null; guestId?: string | null; deviceHash?: string | null },
): Promise<RequestRow> {
  const { config } = await getConfig(ctx);
  if (!config.service.requestTypes.includes(i.type)) throw new AppError('VALIDATION', 'This request is switched off');
  return withTx(async (tx) => {
    await getTable(ctx, i.tableId, tx);
    const row = await insertRequest(tx, ctx, { ...i, cooldownSeconds: config.service.duplicateRequestCooldownSeconds });
    await emit(tx, ctx, 'service_request.created', { requestId: row.id, tableId: i.tableId, kind: i.type });
    await signal(tx, ctx, 'service', 'request', row.id);
    return row;
  });
}

/**
 * The guest rates the visit (D-57). A low rating while the guest is still seated (PAID, not yet closed)
 * becomes a "check on this table" task through the outbox, so staff can put it right before the guest leaves.
 */
export async function leaveFeedback(ctx: BranchContext, i: { visit: VisitRow; rating: number; comment?: string | null }): Promise<{ alerted: boolean }> {
  const { config } = await getConfig(ctx);
  const low = config.feedback.alertAtOrBelow > 0 && i.rating <= config.feedback.alertAtOrBelow;
  const alert = low && i.visit.status === 'PAID' && (await isEnabled(ctx, 'service.tasks'));
  return withTx(async (tx) => {
    const row = await addFeedback(tx, ctx, { visitId: i.visit.id, rating: i.rating, comment: i.comment });
    if (!row || !alert) return { alerted: false };
    await emit(tx, ctx, 'feedback.low', { feedbackId: row.id, tableId: i.visit.tableId });
    return { alerted: true };
  });
}

/** Visit → BILL_REQUESTED (§8.3). Works with the service module off; the request row is an extra when it is on. */
export async function requestBill(ctx: BranchContext, visitId: string, opts: { withRequest: boolean; guestId?: string | null; deviceHash?: string | null; method?: MethodType | null }): Promise<void> {
  const { config } = await getConfig(ctx);
  if (ctx.actor.type === 'guest' && config.billing.billRequestBy === 'staff_only') throw new AppError('FORBIDDEN', 'Staff bring the bill here');
  if (opts.method && !config.payments.methods.some((m) => m.type === opts.method)) throw new AppError('VALIDATION', 'This payment method is not offered');
  await withTx(async (tx) => {
    // The guest says how they will pay, so the cashier makes the bill with the right tax (D-67).
    if (opts.method) await setPayMethod(tx, ctx, visitId, opts.method);
    const visit = await lockVisit(tx, ctx, visitId);
    if (visit.status === 'BILL_REQUESTED' || visit.status === 'BILL_OPEN') return; // asked already
    await moveVisitStatus(tx, ctx, visit, 'BILL_REQUESTED');
    if (opts.withRequest && config.service.requestTypes.includes('bill')) {
      const row = await insertRequest(tx, ctx, { visitId, tableId: visit.tableId, type: 'bill', guestId: opts.guestId, deviceHash: opts.deviceHash, cooldownSeconds: 0 });
      await emit(tx, ctx, 'service_request.created', { requestId: row.id, tableId: visit.tableId, kind: 'bill' });
    }
    await signal(tx, ctx, ['bills', 'tables', 'service'], 'visit', visitId);
  });
}

export async function markPickedUp(ctx: BranchContext, orderId: string): Promise<void> {
  await withTx(async (tx) => {
    const order = await lockOrder(tx, ctx, orderId);
    const { config } = await getConfigVersion(ctx, order.configVersion, tx);
    if (!config.service.pickupStep) throw new AppError('ILLEGAL_TRANSITION', 'Pickup step is switched off');
    await moveOrder(tx, ctx, order, 'PICKED_UP', 'staff');
    await handOffTickets(tx, ctx, orderId);
    await signal(tx, ctx, ['orders', 'kitchen'], 'order', orderId);
  });
}

export async function markServed(ctx: BranchContext, orderId: string): Promise<void> {
  await withTx(async (tx) => {
    const order = await lockOrder(tx, ctx, orderId);
    await moveOrder(tx, ctx, order, 'SERVED', 'staff');
    await handOffTickets(tx, ctx, orderId);
    await completeTaskTx(tx, ctx, 'serve_order', orderId);
    await emit(tx, ctx, 'order.served', { orderId });
    await signal(tx, ctx, ['orders', 'kitchen', 'service'], 'order', orderId);
  });
}

export async function setRequestStatus(ctx: BranchContext, requestId: string, to: 'acknowledged' | 'completed' | 'cancelled'): Promise<void> {
  await withTx(async (tx) => {
    const { getRequest } = await import('@/modules/service');
    await getRequest(ctx, requestId, tx);
    await completeRequestTx(tx, ctx, requestId, to);
    await signal(tx, ctx, 'service', 'request', requestId);
  });
}

/** Frees the table. Unpaid bills or food in progress need a manager override with a reason (§8.3). */
export async function closeVisit(ctx: BranchContext, visitId: string, opts: { override: boolean; reason?: string; billingEnabled: boolean }): Promise<void> {
  await withTx(async (tx) => {
    const visit = await lockVisit(tx, ctx, visitId);
    const [active, bill, orders] = await Promise.all([activeOrderCount(ctx, visitId, tx), liveBillOfVisit(ctx, visitId, tx), ordersOfVisit(ctx, visitId, tx)]);
    const unpaid = opts.billingEnabled && hasBillableItems(orders) && bill?.status !== 'PAID';
    if (!opts.override) {
      if (active > 0) throw new AppError('ACTIVE_ORDERS', 'Orders are still in progress', { active });
      if (unpaid) throw new AppError('BILL_UNPAID', 'The bill is not paid');
    } else if (!opts.reason || opts.reason.trim().length < 3) throw new AppError('REASON_REQUIRED');
    await moveVisitStatus(tx, ctx, visit, 'CLOSED', { reason: opts.reason });
    await cancelRequestsOfVisit(tx, ctx, visitId);
    if (bill) await endClaimTasks(tx, ctx, bill.id);
    await writeAudit(tx, ctx, { action: opts.override ? 'visit.close_override' : 'visit.close', entityType: 'visit', entityId: visitId, reason: opts.reason, after: { active, unpaid } });
    await emit(tx, ctx, 'visit.closed', { visitId });
    await signal(tx, ctx, ['tables', 'bills', 'service'], 'visit', visitId);
  });
}

export async function moveVisit(ctx: BranchContext, visitId: string, toTableId: string): Promise<void> {
  await withTx(async (tx) => {
    const { tableId: fromTableId } = await getVisit(ctx, visitId, tx);
    if (fromTableId === toTableId) return;
    // Tables before the visit, in id order, so two moves or an approval cannot deadlock.
    for (const id of [fromTableId, toTableId].sort()) await lockTable(tx, ctx, id);
    const visit = await lockVisit(tx, ctx, visitId);
    if (visit.tableId !== fromTableId) throw new AppError('CONFLICT', 'This visit was just moved');
    // A phone that waits for a yes is not at a table yet (D-90): say yes or no first.
    if (visit.status === 'PENDING_APPROVAL') throw new AppError('ILLEGAL_TRANSITION', 'Approve the order first');
    if (await liveVisitAtTable(ctx, toTableId, tx)) throw new AppError('CONFLICT', 'The other table already has an open visit');
    await setVisitTable(tx, ctx, visit, toTableId);
    await moveTasksToTable(tx, ctx, visit.tableId, toTableId);
    await writeAudit(tx, ctx, { action: 'visit.move', entityType: 'visit', entityId: visitId, before: { tableId: visit.tableId }, after: { tableId: toTableId } });
    await signal(tx, ctx, ['tables', 'kitchen', 'service', 'orders'], 'visit', visitId);
  });
}
