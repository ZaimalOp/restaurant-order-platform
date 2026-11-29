import { boolean, check, date, index, integer, pgTable, primaryKey, text, unique, uuid } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

import { branchId, branchKey, createdAt, oneOf, orgId, paisa, pk, tenantKey, ts, updatedAt, version } from '@/core/db/columns';

export const ORDER_STATUSES = ['PENDING_APPROVAL', 'SUBMITTED', 'ACCEPTED', 'PREPARING', 'READY', 'PICKED_UP', 'SERVED', 'REJECTED', 'CANCELLED'] as const;

export const orders = pgTable(
  'orders',
  {
    id: pk(),
    orgId: orgId(),
    branchId: branchId(),
    sessionId: uuid('session_id').notNull(),
    /** Table the order was placed at. The visit's table is authoritative after a move. */
    tableId: uuid('table_id').notNull(),
    orderNumber: integer('order_number').notNull(),
    businessDate: date('business_date', { mode: 'string' }).notNull(),
    source: text('source').$type<'guest_qr' | 'staff'>().notNull(),
    placedByGuestId: uuid('placed_by_guest_id'),
    placedByUserId: uuid('placed_by_user_id'),
    status: text('status').$type<(typeof ORDER_STATUSES)[number]>().notNull(),
    menuVersionId: uuid('menu_version_id').notNull(),
    configVersion: integer('config_version').notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    itemsTotalPaisa: paisa('items_total_paisa').notNull(),
    guestNote: text('guest_note'),
    rejectionReason: text('rejection_reason'),
    cancelReason: text('cancel_reason'),
    isWastage: boolean('is_wastage').notNull().default(false),
    isFirst: boolean('is_first').notNull().default(false),
    submittedAt: ts('submitted_at'),
    acceptedAt: ts('accepted_at'),
    preparingAt: ts('preparing_at'),
    readyAt: ts('ready_at'),
    pickedUpAt: ts('picked_up_at'),
    servedAt: ts('served_at'),
    rejectedAt: ts('rejected_at'),
    cancelledAt: ts('cancelled_at'),
    version: version(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    tenantKey('orders', t),
    branchKey('orders', t),
    unique('orders_session_idempotency_key').on(t.sessionId, t.idempotencyKey),
    unique('orders_number_key').on(t.branchId, t.businessDate, t.orderNumber),
    index('orders_branch_status_idx').on(t.orgId, t.branchId, t.status),
    index('orders_branch_date_idx').on(t.orgId, t.branchId, t.businessDate),
    index('orders_session_idx').on(t.orgId, t.sessionId),
    oneOf('orders_status_check', t.status, ORDER_STATUSES),
    oneOf('orders_source_check', t.source, ['guest_qr', 'staff']),
  ],
);

export const orderItems = pgTable(
  'order_items',
  {
    id: pk(),
    orgId: orgId(),
    orderId: uuid('order_id').notNull(),
    menuItemId: uuid('menu_item_id').notNull(),
    variantId: uuid('variant_id'),
    nameEn: text('name_en').notNull(),
    nameUr: text('name_ur'),
    variantNameEn: text('variant_name_en'),
    variantNameUr: text('variant_name_ur'),
    unitPricePaisa: paisa('unit_price_paisa').notNull(),
    /** Set when a timed deal lowered the price (D-58): the price before the deal, and the deal's name at the time. */
    listUnitPaisa: paisa('list_unit_paisa'),
    dealId: uuid('deal_id'),
    dealNameEn: text('deal_name_en'),
    dealNameUr: text('deal_name_ur'),
    quantity: integer('quantity').notNull(),
    note: text('note'),
    stationId: uuid('station_id').notNull(),
    status: text('status').$type<'active' | 'cancelled'>().notNull().default('active'),
    cancelReason: text('cancel_reason'),
    taxCategory: text('tax_category'),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (t) => [
    tenantKey('order_items', t),
    index('order_items_order_idx').on(t.orgId, t.orderId),
    oneOf('order_items_status_check', t.status, ['active', 'cancelled']),
    check('order_items_quantity_check', sql`${t.quantity} > 0`),
    check('order_items_price_check', sql`${t.unitPricePaisa} >= 0`),
  ],
);

export const orderItemModifiers = pgTable(
  'order_item_modifiers',
  {
    id: pk(),
    orgId: orgId(),
    orderItemId: uuid('order_item_id').notNull(),
    modifierOptionId: uuid('modifier_option_id').notNull(),
    groupNameEn: text('group_name_en').notNull(),
    optionNameEn: text('option_name_en').notNull(),
    optionNameUr: text('option_name_ur'),
    priceDeltaPaisa: paisa('price_delta_paisa').notNull(),
  },
  (t) => [tenantKey('order_item_modifiers', t), index('order_item_modifiers_item_idx').on(t.orgId, t.orderItemId)],
);

export const orderEvents = pgTable(
  'order_events',
  {
    id: pk(),
    orgId: orgId(),
    orderId: uuid('order_id').notNull(),
    fromStatus: text('from_status'),
    toStatus: text('to_status').notNull(),
    actorType: text('actor_type').notNull(),
    actorId: uuid('actor_id'),
    reason: text('reason'),
    createdAt: createdAt(),
  },
  (t) => [tenantKey('order_events', t), index('order_events_order_idx').on(t.orgId, t.orderId)],
);

export const branchCounters = pgTable(
  'branch_counters',
  {
    orgId: orgId(),
    branchId: branchId(),
    businessDate: date('business_date', { mode: 'string' }).notNull(),
    lastOrderNumber: integer('last_order_number').notNull().default(0),
    lastBillNumber: integer('last_bill_number').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.branchId, t.businessDate] })],
);
