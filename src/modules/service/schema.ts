import { date, index, integer, pgTable, primaryKey, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

import { branchId, createdAt, oneOf, orgId, pk, tenantKey, ts, updatedAt, version } from '@/core/db/columns';

export const REQUEST_TYPES = ['call_waiter', 'water', 'cutlery', 'napkins', 'bill', 'help', 'cancel_item'] as const;
export const TASK_STATUSES = ['OPEN', 'ASSIGNED', 'ACCEPTED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'] as const;
export const TASK_TYPES = ['serve_order', 'service_request', 'verify_payment', 'approve_visit', 'check_table'] as const;

export const staffPresence = pgTable(
  'staff_presence',
  {
    orgId: orgId(),
    branchId: branchId(),
    userId: uuid('user_id').notNull(),
    status: text('status').$type<'on_shift' | 'break' | 'off'>().notNull().default('off'),
    lastSeenAt: ts('last_seen_at').notNull().defaultNow(),
    lastAssignedAt: ts('last_assigned_at'),
  },
  (t) => [primaryKey({ columns: [t.branchId, t.userId] }), oneOf('staff_presence_status_check', t.status, ['on_shift', 'break', 'off'])],
);

export const staffSections = pgTable(
  'staff_sections',
  {
    orgId: orgId(),
    branchId: branchId(),
    userId: uuid('user_id').notNull(),
    areaId: uuid('area_id').notNull(),
    businessDate: date('business_date', { mode: 'string' }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.branchId, t.businessDate, t.userId, t.areaId] })],
);

export const serviceRequests = pgTable(
  'service_requests',
  {
    id: pk(),
    orgId: orgId(),
    branchId: branchId(),
    sessionId: uuid('session_id'),
    tableId: uuid('table_id').notNull(),
    type: text('type').notNull(),
    note: text('note'),
    status: text('status').$type<'open' | 'acknowledged' | 'completed' | 'cancelled'>().notNull().default('open'),
    createdByGuestId: uuid('created_by_guest_id'),
    deviceHash: text('device_hash'),
    createdAt: createdAt(),
    acknowledgedAt: ts('acknowledged_at'),
    completedAt: ts('completed_at'),
    version: version(),
  },
  (t) => [
    tenantKey('service_requests', t),
    index('service_requests_branch_idx').on(t.orgId, t.branchId, t.status),
    index('service_requests_table_idx').on(t.orgId, t.tableId, t.createdAt),
    oneOf('service_requests_status_check', t.status, ['open', 'acknowledged', 'completed', 'cancelled']),
  ],
);

export const staffTasks = pgTable(
  'staff_tasks',
  {
    id: pk(),
    orgId: orgId(),
    branchId: branchId(),
    type: text('type').$type<(typeof TASK_TYPES)[number]>().notNull(),
    refType: text('ref_type').notNull(),
    refId: uuid('ref_id').notNull(),
    tableId: uuid('table_id').notNull(),
    priority: integer('priority').notNull().default(0),
    status: text('status').$type<(typeof TASK_STATUSES)[number]>().notNull().default('OPEN'),
    assignedTo: uuid('assigned_to'),
    assignedAt: ts('assigned_at'),
    acceptedAt: ts('accepted_at'),
    startedAt: ts('started_at'),
    completedAt: ts('completed_at'),
    escalationLevel: integer('escalation_level').notNull().default(0),
    escalatedAt: ts('escalated_at'),
    version: version(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    tenantKey('staff_tasks', t),
    // One live task per thing to do: duplicates from retries are impossible.
    uniqueIndex('staff_tasks_one_live_per_ref')
      .on(t.type, t.refId)
      .where(sql`${t.status} not in ('COMPLETED','CANCELLED')`),
    index('staff_tasks_branch_status_idx').on(t.orgId, t.branchId, t.status),
    oneOf('staff_tasks_status_check', t.status, TASK_STATUSES),
    oneOf('staff_tasks_type_check', t.type, TASK_TYPES),
  ],
);

export const staffTaskEvents = pgTable(
  'staff_task_events',
  {
    id: pk(),
    orgId: orgId(),
    taskId: uuid('task_id').notNull(),
    event: text('event').notNull(),
    actorId: uuid('actor_id'),
    detail: text('detail'),
    createdAt: createdAt(),
  },
  (t) => [
    tenantKey('staff_task_events', t),
    index('staff_task_events_task_idx').on(t.orgId, t.taskId),
    oneOf('staff_task_events_event_check', t.event, ['created', 'assigned', 'accepted', 'started', 'completed', 'cancelled', 'escalated', 'reassigned']),
  ],
);
