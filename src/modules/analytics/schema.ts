import { date, index, integer, jsonb, pgTable, primaryKey, uniqueIndex, uuid } from 'drizzle-orm/pg-core';

import { branchId, createdAt, orgId, paisa, pk, tenantKey, ts } from '@/core/db/columns';

export interface TimingStat {
  n: number;
  median: number | null;
  p90: number | null;
}

export const branchDailyMetrics = pgTable(
  'branch_daily_metrics',
  {
    orgId: orgId(),
    branchId: branchId(),
    businessDate: date('business_date', { mode: 'string' }).notNull(),
    orders: integer('orders').notNull().default(0),
    qrOrders: integer('qr_orders').notNull().default(0),
    staffOrders: integer('staff_orders').notNull().default(0),
    grossPaisa: paisa('gross_paisa').notNull().default(0),
    discountPaisa: paisa('discount_paisa').notNull().default(0),
    taxPaisa: paisa('tax_paisa').notNull().default(0),
    netPaisa: paisa('net_paisa').notNull().default(0),
    aovPaisa: paisa('aov_paisa'),
    aovQrPaisa: paisa('aov_qr_paisa'),
    aovStaffPaisa: paisa('aov_staff_paisa'),
    cancellations: integer('cancellations').notNull().default(0),
    timings: jsonb('timings').$type<Record<string, TimingStat>>().notNull().default({}),
    hourly: jsonb('hourly').$type<Record<string, { orders: number; paisa: number }>>().notNull().default({}),
    methods: jsonb('methods').$type<Record<string, { count: number; paisa: number }>>().notNull().default({}),
    computedAt: ts('computed_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.branchId, t.businessDate] }), index('branch_daily_metrics_org_idx').on(t.orgId, t.businessDate)],
);

export const itemDailyMetrics = pgTable(
  'item_daily_metrics',
  {
    orgId: orgId(),
    branchId: branchId(),
    businessDate: date('business_date', { mode: 'string' }).notNull(),
    itemId: uuid('item_id').notNull(),
    quantity: integer('quantity').notNull().default(0),
    revenuePaisa: paisa('revenue_paisa').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.branchId, t.businessDate, t.itemId] }), index('item_daily_metrics_org_idx').on(t.orgId, t.businessDate)],
);

/** Morning summaries already sent (D-71): one per branch per business day, so a second sweep sends nothing. */
export const ownerDigests = pgTable(
  'owner_digests',
  {
    id: pk(),
    orgId: orgId(),
    branchId: branchId(),
    businessDate: date('business_date', { mode: 'string' }).notNull(),
    alerts: integer('alerts').notNull().default(0),
    pushed: integer('pushed').notNull().default(0),
    emailed: integer('emailed').notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [tenantKey('owner_digests', t), uniqueIndex('owner_digests_day_key').on(t.orgId, t.branchId, t.businessDate)],
);
