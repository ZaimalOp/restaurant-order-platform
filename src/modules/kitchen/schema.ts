import { index, integer, pgTable, text, unique, uuid } from 'drizzle-orm/pg-core';

import { branchId, createdAt, oneOf, orgId, pk, tenantKey, ts, updatedAt, version } from '@/core/db/columns';

export const TICKET_STATUSES = ['NEW', 'ACKNOWLEDGED', 'IN_PROGRESS', 'READY', 'HANDED_OFF', 'CANCELLED'] as const;

export const kitchenTickets = pgTable(
  'kitchen_tickets',
  {
    id: pk(),
    orgId: orgId(),
    branchId: branchId(),
    orderId: uuid('order_id').notNull(),
    stationId: uuid('station_id').notNull(),
    status: text('status').$type<(typeof TICKET_STATUSES)[number]>().notNull().default('NEW'),
    acknowledgedAt: ts('acknowledged_at'),
    startedAt: ts('started_at'),
    readyAt: ts('ready_at'),
    handedOffAt: ts('handed_off_at'),
    cancelledAt: ts('cancelled_at'),
    printedCount: integer('printed_count').notNull().default(0),
    version: version(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    tenantKey('kitchen_tickets', t),
    unique('kitchen_tickets_order_station_key').on(t.orderId, t.stationId),
    index('kitchen_tickets_branch_status_idx').on(t.orgId, t.branchId, t.status),
    oneOf('kitchen_tickets_status_check', t.status, TICKET_STATUSES),
  ],
);

export const kitchenTicketItems = pgTable(
  'kitchen_ticket_items',
  {
    id: pk(),
    orgId: orgId(),
    ticketId: uuid('ticket_id').notNull(),
    orderItemId: uuid('order_item_id').notNull(),
    status: text('status').$type<'pending' | 'ready' | 'cancelled'>().notNull().default('pending'),
  },
  (t) => [
    tenantKey('kitchen_ticket_items', t),
    unique('kitchen_ticket_items_item_key').on(t.orderItemId),
    index('kitchen_ticket_items_ticket_idx').on(t.orgId, t.ticketId),
    oneOf('kitchen_ticket_items_status_check', t.status, ['pending', 'ready', 'cancelled']),
  ],
);

export const kitchenEvents = pgTable(
  'kitchen_events',
  {
    id: pk(),
    orgId: orgId(),
    ticketId: uuid('ticket_id').notNull(),
    fromStatus: text('from_status'),
    toStatus: text('to_status').notNull(),
    actorId: uuid('actor_id'),
    reason: text('reason'),
    createdAt: createdAt(),
  },
  (t) => [tenantKey('kitchen_events', t), index('kitchen_events_ticket_idx').on(t.orgId, t.ticketId)],
);
