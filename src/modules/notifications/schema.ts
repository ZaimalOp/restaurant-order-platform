import { index, jsonb, pgTable, text, unique, uuid } from 'drizzle-orm/pg-core';

import { createdAt, orgId, pk, tenantKey } from '@/core/db/columns';

export const pushSubscriptions = pgTable(
  'push_subscriptions',
  {
    id: pk(),
    orgId: orgId(),
    userId: uuid('user_id').notNull(),
    endpoint: text('endpoint').notNull(),
    keys: jsonb('keys').$type<{ p256dh: string; auth: string }>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [tenantKey('push_subscriptions', t), unique('push_subscriptions_endpoint_key').on(t.orgId, t.endpoint), index('push_subscriptions_user_idx').on(t.orgId, t.userId)],
);

export const notificationLog = pgTable(
  'notification_log',
  {
    id: pk(),
    orgId: orgId(),
    channel: text('channel').notNull(),
    recipientRef: text('recipient_ref').notNull(),
    template: text('template').notNull(),
    status: text('status').notNull(),
    createdAt: createdAt(),
  },
  (t) => [tenantKey('notification_log', t), index('notification_log_org_idx').on(t.orgId, t.createdAt)],
);
