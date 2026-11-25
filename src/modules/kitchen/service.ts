import 'server-only';
import { and, asc, eq, gte, inArray, or, sql } from 'drizzle-orm';

import { changed, db, one, type Conn, type Tx } from '@/core/db';
import { AppError } from '@/core/errors';
import { actorId, requireBranch, type TenantContext } from '@/core/tenant';
import { clock } from '@/core/time';
import type { OrderWithItems } from '@/modules/ordering';
import { RECALL_SECONDS, ticketMachine, type TicketActor, type TicketStatus } from './domain/ticket';
import { kitchenEvents, kitchenTicketItems, kitchenTickets } from './schema';

export type TicketRow = typeof kitchenTickets.$inferSelect;
export type TicketItemRow = typeof kitchenTicketItems.$inferSelect;
export interface TicketWithItems extends TicketRow {
  items: TicketItemRow[];
}

const scope = (ctx: TenantContext) => {
  const b = requireBranch(ctx);
  return and(eq(kitchenTickets.orgId, b.orgId), eq(kitchenTickets.branchId, b.branchId));
};

async function withItems(ctx: TenantContext, rows: TicketRow[], conn: Conn): Promise<TicketWithItems[]> {
  if (!rows.length) return [];
  const items = await conn
    .select()
    .from(kitchenTicketItems)
    .where(
      and(
        eq(kitchenTicketItems.orgId, ctx.orgId),
        inArray(
          kitchenTicketItems.ticketId,
          rows.map((r) => r.id),
        ),
      ),
    );
  return rows.map((r) => ({ ...r, items: items.filter((i) => i.ticketId === r.id) }));
}

/** Live tickets, plus the ones finished in the last few minutes so nothing vanishes from the board by surprise. */
export async function boardTickets(ctx: TenantContext, stationId?: string): Promise<TicketWithItems[]> {
  const recent = new Date(clock.now().getTime() - 10 * 60_000);
  const rows = await db()
    .select()
    .from(kitchenTickets)
    .where(
      and(
        scope(ctx),
        stationId ? eq(kitchenTickets.stationId, stationId) : undefined,
        or(inArray(kitchenTickets.status, ['NEW', 'ACKNOWLEDGED', 'IN_PROGRESS', 'READY']), and(eq(kitchenTickets.status, 'CANCELLED'), gte(kitchenTickets.cancelledAt, recent))),
      ),
    )
    .orderBy(asc(kitchenTickets.createdAt));
  return withItems(ctx, rows, db());
}

export async function ticketsOfOrder(ctx: TenantContext, orderId: string, conn: Conn = db()): Promise<TicketWithItems[]> {
  const rows = await conn
    .select()
    .from(kitchenTickets)
    .where(and(scope(ctx), eq(kitchenTickets.orderId, orderId)))
    .orderBy(asc(kitchenTickets.createdAt));
  return withItems(ctx, rows, conn);
}

export async function openTickets(ctx: TenantContext): Promise<TicketRow[]> {
  return db()
    .select()
    .from(kitchenTickets)
    .where(and(scope(ctx), inArray(kitchenTickets.status, ['NEW', 'ACKNOWLEDGED', 'IN_PROGRESS'])));
}

/** The ticket and, first, its order are locked in a fixed order so two screens cannot deadlock. */
export async function ticketOrderId(ctx: TenantContext, ticketId: string, conn: Conn): Promise<string> {
  const [row] = await conn
    .select({ orderId: kitchenTickets.orderId })
    .from(kitchenTickets)
    .where(and(scope(ctx), eq(kitchenTickets.id, ticketId)));
  return one(row ? [row] : [], 'Ticket not found').orderId;
}

export async function ticketItemTicketId(ctx: TenantContext, ticketItemId: string, conn: Conn): Promise<string> {
  const [row] = await conn
    .select({ ticketId: kitchenTicketItems.ticketId })
    .from(kitchenTicketItems)
    .innerJoin(kitchenTickets, and(eq(kitchenTickets.orgId, kitchenTicketItems.orgId), eq(kitchenTickets.id, kitchenTicketItems.ticketId)))
    .where(and(scope(ctx), eq(kitchenTicketItems.id, ticketItemId)));
  return one(row ? [row] : [], 'Ticket item not found').ticketId;
}

/** One ticket per station (§3.6). Called by placeOrder and approveVisit. */
export async function createTickets(tx: Tx, ctx: TenantContext, order: OrderWithItems): Promise<TicketRow[]> {
  const b = requireBranch(ctx);
  const active = order.items.filter((i) => i.status === 'active');
  const stations = [...new Set(active.map((i) => i.stationId))];
  const now = clock.now();
  const made: TicketRow[] = [];
  for (const stationId of stations) {
    const [t] = await tx.insert(kitchenTickets).values({ orgId: b.orgId, branchId: b.branchId, orderId: order.id, stationId, createdAt: now }).returning();
    await tx.insert(kitchenTicketItems).values(active.filter((i) => i.stationId === stationId).map((i) => ({ orgId: b.orgId, ticketId: t.id, orderItemId: i.id })));
    await tx.insert(kitchenEvents).values({ orgId: b.orgId, ticketId: t.id, fromStatus: null, toStatus: 'NEW', actorId: actorId(ctx), createdAt: now });
    made.push(t);
  }
  return made;
}

const STAMP: Partial<Record<TicketStatus, keyof TicketRow>> = { ACKNOWLEDGED: 'acknowledgedAt', IN_PROGRESS: 'startedAt', READY: 'readyAt', HANDED_OFF: 'handedOffAt', CANCELLED: 'cancelledAt' };

export async function moveTicket(tx: Tx, ctx: TenantContext, ticket: TicketRow, to: TicketStatus, actor: TicketActor, reason?: string): Promise<TicketRow> {
  ticketMachine.transition(ticket.status, to, actor);
  const now = clock.now();
  const recall = ticket.status === 'READY' && to === 'IN_PROGRESS';
  if (recall && ticket.readyAt && now.getTime() - ticket.readyAt.getTime() > RECALL_SECONDS * 1000) throw new AppError('ILLEGAL_TRANSITION', 'Too late to undo');
  const stamp = STAMP[to];
  const row = changed(
    await tx
      .update(kitchenTickets)
      .set({ status: to, ...(recall ? { readyAt: null } : stamp ? { [stamp]: now } : {}), version: sql`${kitchenTickets.version} + 1` })
      .where(and(scope(ctx), eq(kitchenTickets.id, ticket.id), eq(kitchenTickets.status, ticket.status), eq(kitchenTickets.version, ticket.version)))
      .returning(),
  );
  await tx.insert(kitchenEvents).values({ orgId: ctx.orgId, ticketId: ticket.id, fromStatus: ticket.status, toStatus: to, actorId: actorId(ctx), reason: reason ?? null, createdAt: now });
  if (to === 'READY') await setItems(tx, ctx, ticket.id, 'pending', 'ready');
  if (recall) await setItems(tx, ctx, ticket.id, 'ready', 'pending');
  return row;
}

async function setItems(tx: Tx, ctx: TenantContext, ticketId: string, from: 'pending' | 'ready', to: 'pending' | 'ready' | 'cancelled'): Promise<void> {
  await tx
    .update(kitchenTicketItems)
    .set({ status: to })
    .where(and(eq(kitchenTicketItems.orgId, ctx.orgId), eq(kitchenTicketItems.ticketId, ticketId), eq(kitchenTicketItems.status, from)));
}

export async function setTicketItem(tx: Tx, ctx: TenantContext, ticketItemId: string, status: 'ready' | 'pending' | 'cancelled'): Promise<void> {
  changed(
    await tx
      .update(kitchenTicketItems)
      .set({ status })
      .where(and(eq(kitchenTicketItems.orgId, ctx.orgId), eq(kitchenTicketItems.id, ticketItemId)))
      .returning(),
  );
}

export async function cancelTicketItemFor(tx: Tx, ctx: TenantContext, orderItemId: string): Promise<{ ticketId: string } | null> {
  const [row] = await tx
    .update(kitchenTicketItems)
    .set({ status: 'cancelled' })
    .where(and(eq(kitchenTicketItems.orgId, ctx.orgId), eq(kitchenTicketItems.orderItemId, orderItemId)))
    .returning({ ticketId: kitchenTicketItems.ticketId });
  return row ?? null;
}

export async function cancelTickets(tx: Tx, ctx: TenantContext, orderId: string, actor: TicketActor, reason: string): Promise<void> {
  for (const t of await ticketsOfOrder(ctx, orderId, tx)) {
    if (!ticketMachine.terminal.has(t.status)) await moveTicket(tx, ctx, t, 'CANCELLED', actor, reason);
  }
}

export async function handOffTickets(tx: Tx, ctx: TenantContext, orderId: string): Promise<void> {
  for (const t of await ticketsOfOrder(ctx, orderId, tx)) if (t.status === 'READY') await moveTicket(tx, ctx, t, 'HANDED_OFF', 'staff');
}

export async function countPrint(ctx: TenantContext, ticketId: string): Promise<number> {
  const rows = await db()
    .update(kitchenTickets)
    .set({ printedCount: sql`${kitchenTickets.printedCount} + 1` })
    .where(and(scope(ctx), eq(kitchenTickets.id, ticketId)))
    .returning({ n: kitchenTickets.printedCount });
  return one(rows, 'Ticket not found').n;
}
