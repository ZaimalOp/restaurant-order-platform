import { index, integer, pgTable, primaryKey, text, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

import { branchIdNull, createdAt, oneOf, orgId, pk, tenantKey, ts, updatedAt } from '@/core/db/columns';

/** One row per auth user. `user_id` is the Supabase (or local) auth user id. */
export const profiles = pgTable('profiles', {
  userId: uuid('user_id').primaryKey(),
  displayName: text('display_name').notNull(),
  phone: text('phone'),
  locale: text('locale').notNull().default('en'),
  /** Two-step login (D-83): the authenticator secret, sealed with the server key; on once confirmed. */
  totpSecret: text('totp_secret'),
  totpConfirmedAt: ts('totp_confirmed_at'),
  /** The last 30-second step used, so a code works once. */
  totpLastStep: integer('totp_last_step'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const memberships = pgTable(
  'memberships',
  {
    id: pk(),
    userId: uuid('user_id').notNull(),
    orgId: orgId(),
    /** null = every branch of the org */
    branchId: branchIdNull(),
    roleKey: text('role_key').notNull(),
    username: text('username'),
    status: text('status').$type<'active' | 'disabled'>().notNull().default('active'),
    createdBy: uuid('created_by'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    tenantKey('memberships', t),
    uniqueIndex('memberships_org_username_key')
      .on(t.orgId, sql`lower(${t.username})`)
      .where(sql`${t.username} is not null`),
    uniqueIndex('memberships_user_scope_key').on(t.orgId, t.userId, sql`coalesce(${t.branchId}, '00000000-0000-0000-0000-000000000000'::uuid)`),
    index('memberships_user_idx').on(t.userId),
    oneOf('memberships_status_check', t.status, ['active', 'disabled']),
  ],
);

export const orgRoles = pgTable(
  'org_roles',
  {
    id: pk(),
    orgId: orgId(),
    key: text('key').notNull(),
    name: text('name').notNull(),
    permissions: text('permissions').array().notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [tenantKey('org_roles', t), unique('org_roles_org_key').on(t.orgId, t.key)],
);

export const staffPins = pgTable(
  'staff_pins',
  {
    userId: uuid('user_id').notNull(),
    orgId: orgId(),
    pinHash: text('pin_hash').notNull(),
    failedAttempts: integer('failed_attempts').notNull().default(0),
    lockedUntil: ts('locked_until'),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.orgId, t.userId] })],
);

export const supportSessions = pgTable(
  'support_sessions',
  {
    id: pk(),
    platformUserId: uuid('platform_user_id').notNull(),
    orgId: orgId(),
    reason: text('reason').notNull(),
    startedAt: ts('started_at').notNull().defaultNow(),
    expiresAt: ts('expires_at').notNull(),
    endedAt: ts('ended_at'),
  },
  (t) => [tenantKey('support_sessions', t), index('support_sessions_user_idx').on(t.platformUserId, t.expiresAt)],
);
