import 'server-only';
import { writeAudit } from '@/core/audit';
import { withTx, type Tx } from '@/core/db';
import { AppError } from '@/core/errors';
import { emit } from '@/core/outbox';
import { signal } from '@/core/realtime';
import type { BranchContext } from '@/core/tenant';
import { getConfigVersion } from '@/modules/config';
import { deriveOrderStatus, moveTicket, setTicketItem, ticketItemTicketId, ticketOrderId, ticketsOfOrder, type TicketStatus, type TicketWithItems } from '@/modules/kitchen';
import { lockOrder, moveOrder, type OrderRow } from '@/modules/ordering';

/** Moves the order to whatever its tickets now imply. Called after every ticket change. */
async function deriveOrder(tx: Tx, ctx: BranchContext, order: OrderRow): Promise<OrderRow> {
  const tickets = await ticketsOfOrder(ctx, order.id, tx);
  const target = deriveOrderStatus(tickets.map((t) => t.status));
  let o = order;
  if (!target) return o;
  if ((o.status === 'SUBMITTED' || o.status === 'ACCEPTED') && (target === 'PREPARING' || target === 'READY')) o = await moveOrder(tx, ctx, o, 'PREPARING', 'system');
  if (o.status === 'PREPARING' && target === 'READY') {
    o = await moveOrder(tx, ctx, o, 'READY', 'system');
    await emit(tx, ctx, 'order.ready', { orderId: o.id });
  }
  if (o.status === 'READY' && target === 'PREPARING') {
    o = await moveOrder(tx, ctx, o, 'PREPARING', 'system');
    await emit(tx, ctx, 'order.recalled', { orderId: o.id });
  }
  return o;
}

/** After an item was cancelled: an emptied ticket is cancelled, then the order status is derived again. */
export async function settleOrderFromTickets(tx: Tx, ctx: BranchContext, orderId: string, ticketId: string, by: 'kitchen' | 'staff'): Promise<void> {
  const tickets = await ticketsOfOrder(ctx, orderId, tx);
  const t = tickets.find((x) => x.id === ticketId);
  if (t && t.status !== 'CANCELLED' && t.status !== 'HANDED_OFF') {
    const left = t.items.filter((i) => i.status !== 'cancelled');
    if (left.length === 0) await moveTicket(tx, ctx, t, 'CANCELLED', by, 'all items cancelled');
    else if (t.status === 'IN_PROGRESS' && left.every((i) => i.status === 'ready')) await moveTicket(tx, ctx, t, 'READY', 'system');
  }
  const order = await lockOrder(tx, ctx, orderId);
  await deriveOrder(tx, ctx, order);
}

async function onTicket<T>(ctx: BranchContext, ticketId: string, fn: (tx: Tx, ticket: TicketWithItems, order: OrderRow) => Promise<T>): Promise<T> {
  return withTx(async (tx) => {
    // Lock the order before its tickets: the same order everywhere, so screens cannot deadlock.
    const orderId = await ticketOrderId(ctx, ticketId, tx);
    const order = await lockOrder(tx, ctx, orderId);
    const ticket = (await ticketsOfOrder(ctx, orderId, tx)).find((t) => t.id === ticketId);
    if (!ticket) throw new AppError('NOT_FOUND', 'Ticket not found');
    const out = await fn(tx, ticket, order);
    await signal(tx, ctx, ['kitchen', 'orders'], 'ticket', ticketId);
    return out;
  });
}

const ACTIONS: Record<'acknowledge' | 'start' | 'ready' | 'recall', TicketStatus> = { acknowledge: 'ACKNOWLEDGED', start: 'IN_PROGRESS', ready: 'READY', recall: 'IN_PROGRESS' };

/** Two tablets tapping Ready together: one transition, one serve task; the other gets CONFLICT and refetches. */
export async function ticketAction(ctx: BranchContext, ticketId: string, action: keyof typeof ACTIONS): Promise<{ status: TicketStatus; orderStatus: string }> {
  return onTicket(ctx, ticketId, async (tx, ticket, order) => {
    const { config } = await getConfigVersion(ctx, order.configVersion, tx);
    if (action === 'acknowledge' && !config.kitchen.acceptStep) throw new AppError('ILLEGAL_TRANSITION', 'Accept step is switched off');
    if (action === 'start' && config.kitchen.acceptStep && ticket.status === 'NEW') throw new AppError('ILLEGAL_TRANSITION', 'Accept it first');
    if (action === 'recall') {
      if (ticket.status !== 'READY') throw new AppError('ILLEGAL_TRANSITION', 'Nothing to undo');
      if (order.status !== 'READY' && order.status !== 'PREPARING') throw new AppError('ILLEGAL_TRANSITION', 'Already picked up');
    }
    if (action === 'start' && ticket.status === 'READY') throw new AppError('CONFLICT', 'Already ready');
    const moved = await moveTicket(tx, ctx, ticket, ACTIONS[action], 'kitchen');
    let o = order;
    if (action === 'acknowledge' && o.status === 'SUBMITTED') o = await moveOrder(tx, ctx, o, 'ACCEPTED', 'kitchen');
    o = await deriveOrder(tx, ctx, o);
    if (action === 'recall') await writeAudit(tx, ctx, { action: 'kitchen.recall', entityType: 'ticket', entityId: ticketId });
    return { status: moved.status, orderStatus: o.status };
  });
}

/** Item-level ready (only when the branch uses it): the ticket is ready when its last item is. */
export async function ticketItemReady(ctx: BranchContext, ticketItemId: string, ready: boolean): Promise<void> {
  const { db } = await import('@/core/db');
  const ticketId = await ticketItemTicketId(ctx, ticketItemId, db());
  await onTicket(ctx, ticketId, async (tx, ticket, order) => {
    const { config } = await getConfigVersion(ctx, order.configVersion, tx);
    if (!config.kitchen.itemLevelStatus) throw new AppError('VALIDATION', 'Item status is switched off');
    if (ticket.status !== 'IN_PROGRESS') throw new AppError('ILLEGAL_TRANSITION', 'Start the ticket first');
    await setTicketItem(tx, ctx, ticketItemId, ready ? 'ready' : 'pending');
    const left = ticket.items.filter((i) => i.status !== 'cancelled' && i.id !== ticketItemId);
    if (ready && left.every((i) => i.status === 'ready')) {
      await moveTicket(tx, ctx, ticket, 'READY', 'kitchen');
      await deriveOrder(tx, ctx, order);
    }
  });
}
