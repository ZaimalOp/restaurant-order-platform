import { boolean, check, index, integer, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

import { branchId, branchKey, createdAt, oneOf, orgId, pk, tenantKey, ts, updatedAt } from '@/core/db/columns';

export const diningAreas = pgTable(
  'dining_areas',
  {
    id: pk(),
    orgId: orgId(),
    branchId: branchId(),
    nameEn: text('name_en').notNull(),
    nameUr: text('name_ur'),
    sortOrder: integer('sort_order').notNull().default(0),
    archivedAt: ts('archived_at'),
    createdAt: createdAt(),
  },
  (t) => [tenantKey('dining_areas', t), branchKey('dining_areas', t)],
);

export const tables = pgTable(
  'tables',
  {
    id: pk(),
    orgId: orgId(),
    branchId: branchId(),
    areaId: uuid('area_id').notNull(),
    label: text('label').notNull(),
    seats: integer('seats').notNull().default(4),
    isActive: boolean('is_active').notNull().default(true),
    qrOrderingPaused: boolean('qr_ordering_paused').notNull().default(false),
    /** 'takeaway': a counter or link where every guest gets a visit of their own (D-60). */
    kind: text('kind').$type<'dine_in' | 'takeaway'>().notNull().default('dine_in'),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    tenantKey('tables', t),
    check('tables_kind_check', sql`${t.kind} in ('dine_in', 'takeaway')`),
    branchKey('tables', t),
    uniqueIndex('tables_branch_label_key')
      .on(t.branchId, sql`lower(${t.label})`)
      .where(sql`${t.isActive}`),
  ],
);

export const tableQrTokens = pgTable(
  'table_qr_tokens',
  {
    id: pk(),
    orgId: orgId(),
    branchId: branchId(),
    tableId: uuid('table_id').notNull(),
    token: text('token').notNull().unique(),
    status: text('status').$type<'active' | 'revoked'>().notNull().default('active'),
    createdAt: createdAt(),
    revokedAt: ts('revoked_at'),
  },
  (t) => [
    tenantKey('table_qr_tokens', t),
    uniqueIndex('table_qr_tokens_one_active')
      .on(t.tableId)
      .where(sql`${t.status} = 'active'`),
    index('table_qr_tokens_branch_idx').on(t.orgId, t.branchId),
    oneOf('table_qr_tokens_status_check', t.status, ['active', 'revoked']),
  ],
);
