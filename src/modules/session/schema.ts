import { boolean, check, index, integer, pgTable, smallint, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

import { branchId, branchKey, createdAt, oneOf, orgId, pk, tenantKey, ts, updatedAt, version } from '@/core/db/columns';

export const VISIT_STATUSES = ['PENDING_APPROVAL', 'OPEN', 'BILL_REQUESTED', 'BILL_OPEN', 'PAID', 'CLOSED', 'CANCELLED'] as const;

export const tableSessions = pgTable(
  'table_sessions',
  {
    id: pk(),
    orgId: orgId(),
    branchId: branchId(),
    tableId: uuid('table_id').notNull(),
    status: text('status').$type<(typeof VISIT_STATUSES)[number]>().notNull(),
    openedVia: text('opened_via').$type<'guest' | 'staff'>().notNull(),
    openedByUserId: uuid('opened_by_user_id'),
    approvedBy: uuid('approved_by'),
    approvedAt: ts('approved_at'),
    billRequestedAt: ts('bill_requested_at'),
    paidAt: ts('paid_at'),
    closedAt: ts('closed_at'),
    closedBy: uuid('closed_by'),
    closeReason: text('close_reason'),
    configVersion: integer('config_version').notNull(),
    guestCount: integer('guest_count'),
    notes: text('notes'),
    /** Takeaway (D-60): many at one counter at once; the name called out and the pickup time (null = as soon as ready). */
    kind: text('kind').$type<'dine_in' | 'takeaway'>().notNull().default('dine_in'),
    pickupName: text('pickup_name'),
    pickupAt: ts('pickup_at'),
    /** How the guest said they will pay (D-67): cash, card_counter, static_qr or provider. Sets the bill's tax. */
    payMethod: text('pay_method'),
    /** Four digits that let another phone into an open dine-in visit (D-90). Shown to phones already in it and to staff. */
    joinCode: text('join_code'),
    lastActivityAt: ts('last_activity_at').notNull().defaultNow(),
    version: version(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    tenantKey('table_sessions', t),
    branchKey('table_sessions', t),
    // At most one open dine-in visit per table, enforced by the database. Waiting ones do not hold the table (D-90).
    uniqueIndex('table_sessions_one_open_per_table')
      .on(t.tableId)
      .where(sql`${t.status} not in ('PENDING_APPROVAL','CLOSED','CANCELLED') and ${t.kind} = 'dine_in'`),
    check('table_sessions_join_code_check', sql`${t.joinCode} is null or ${t.joinCode} ~ '^[0-9]{4}$'`),
    oneOf('table_sessions_kind_check', t.kind, ['dine_in', 'takeaway']),
    check('table_sessions_pay_method_check', sql`${t.payMethod} is null or ${t.payMethod} in ('cash', 'card_counter', 'static_qr', 'provider')`),
    index('table_sessions_branch_status_idx').on(t.orgId, t.branchId, t.status),
    oneOf('table_sessions_status_check', t.status, VISIT_STATUSES),
    oneOf('table_sessions_opened_via_check', t.openedVia, ['guest', 'staff']),
  ],
);

/** A phone that takes part in a visit. Being here is what lets it see the orders, the bill and the Wi-Fi (D-90). */
export const sessionGuests = pgTable(
  'session_guests',
  {
    id: pk(),
    orgId: orgId(),
    sessionId: uuid('session_id').notNull(),
    deviceTokenHash: text('device_token_hash').notNull(),
    locale: text('locale').notNull().default('en'),
    firstSeenAt: ts('first_seen_at').notNull().defaultNow(),
    lastSeenAt: ts('last_seen_at').notNull().defaultNow(),
    blocked: boolean('blocked').notNull().default(false),
  },
  (t) => [tenantKey('session_guests', t), uniqueIndex('session_guests_device_key').on(t.sessionId, t.deviceTokenHash)],
);

/** Event history (D-25). */
export const sessionEvents = pgTable(
  'session_events',
  {
    id: pk(),
    orgId: orgId(),
    sessionId: uuid('session_id').notNull(),
    fromStatus: text('from_status'),
    toStatus: text('to_status').notNull(),
    actorType: text('actor_type').notNull(),
    actorId: uuid('actor_id'),
    reason: text('reason'),
    createdAt: createdAt(),
  },
  (t) => [tenantKey('session_events', t), index('session_events_session_idx').on(t.orgId, t.sessionId)],
);

/** Guest feedback after payment (§10.2, D-27). */
export const guestFeedback = pgTable(
  'guest_feedback',
  {
    id: pk(),
    orgId: orgId(),
    branchId: branchId(),
    sessionId: uuid('session_id').notNull(),
    rating: smallint('rating').notNull(),
    comment: text('comment'),
    createdAt: createdAt(),
  },
  (t) => [tenantKey('guest_feedback', t), uniqueIndex('guest_feedback_session_key').on(t.sessionId), index('guest_feedback_branch_idx').on(t.orgId, t.branchId, t.createdAt)],
);
