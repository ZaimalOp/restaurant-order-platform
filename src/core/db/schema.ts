import { boolean, index, integer, jsonb, pgTable, primaryKey, text, uuid } from 'drizzle-orm/pg-core';

import { branchIdNull, createdAt, oneOf, orgId, pk, tenantKey, ts } from './columns';

/** Infrastructure tables owned by core (§7.2 core, audit). */
export const outboxEvents = pgTable(
  'outbox_events',
  {
    id: pk(),
    orgId: orgId(),
    branchId: branchIdNull(),
    type: text('type').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    status: text('status').$type<'pending' | 'processing' | 'done' | 'failed' | 'dead'>().notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    nextAttemptAt: ts('next_attempt_at').notNull().defaultNow(),
    lockedAt: ts('locked_at'),
    lastError: text('last_error'),
    createdAt: createdAt(),
  },
  (t) => [
    tenantKey('outbox_events', t),
    index('outbox_events_org_status_idx').on(t.orgId, t.status, t.nextAttemptAt),
    index('outbox_events_due_idx').on(t.status, t.nextAttemptAt),
    oneOf('outbox_events_status_check', t.status, ['pending', 'processing', 'done', 'failed', 'dead']),
  ],
);

export const outboxHandlerRuns = pgTable(
  'outbox_handler_runs',
  { eventId: uuid('event_id').notNull(), handlerName: text('handler_name').notNull(), ranAt: createdAt() },
  (t) => [primaryKey({ columns: [t.eventId, t.handlerName] })],
);

export const realtimeSignals = pgTable(
  'realtime_signals',
  {
    id: pk(),
    orgId: orgId(),
    branchId: uuid('branch_id').notNull(),
    topic: text('topic').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: uuid('entity_id'),
    createdAt: createdAt(),
  },
  (t) => [
    tenantKey('realtime_signals', t),
    index('realtime_signals_branch_idx').on(t.branchId, t.createdAt),
    oneOf('realtime_signals_topic_check', t.topic, [
      'orders',
      'kitchen',
      'service',
      'bills',
      'payments',
      'tables',
      'menu',
      'config',
    ]),
  ],
);

export const rateLimitCounters = pgTable(
  'rate_limit_counters',
  {
    key: text('key').notNull(),
    windowStart: ts('window_start').notNull(),
    count: integer('count').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.key, t.windowStart] }), index('rate_limit_window_idx').on(t.windowStart)],
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: pk(),
    orgId: uuid('org_id'),
    branchId: uuid('branch_id'),
    actorType: text('actor_type').notNull(),
    actorId: text('actor_id'),
    actorName: text('actor_name'),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id'),
    before: jsonb('before'),
    after: jsonb('after'),
    reason: text('reason'),
    ipHash: text('ip_hash'),
    userAgent: text('user_agent'),
    supportSessionId: uuid('support_session_id'),
    viaDemo: boolean('via_demo').notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [
    index('audit_logs_org_created_idx').on(t.orgId, t.createdAt),
    index('audit_logs_org_entity_idx').on(t.orgId, t.entityType, t.entityId),
    oneOf('audit_logs_actor_check', t.actorType, ['staff', 'guest', 'platform', 'system']),
  ],
);

/** One-time links to choose a new password (D-70). Only a hash of the token is kept; the link works once, for 30 minutes. */
export const passwordResets = pgTable(
  'password_resets',
  {
    id: pk(),
    userId: uuid('user_id').notNull(),
    tokenHash: text('token_hash').notNull(),
    expiresAt: ts('expires_at').notNull(),
    usedAt: ts('used_at'),
    createdAt: createdAt(),
  },
  (t) => [
    index('password_resets_token_idx').on(t.tokenHash),
    index('password_resets_user_idx').on(t.userId, t.createdAt),
  ],
);
