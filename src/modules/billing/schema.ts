import { char, check, date, index, integer, jsonb, pgTable, text, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

import { branchId, createdAt, oneOf, orgId, paisa, pk, tenantKey, ts, updatedAt, version } from '@/core/db/columns';
import type { CurrencyCode } from '@/core/money';

export const BILL_STATUSES = ['DRAFT', 'ISSUED', 'PARTIALLY_PAID', 'PAID', 'VOIDED'] as const;

export const bills = pgTable(
  'bills',
  {
    id: pk(),
    orgId: orgId(),
    branchId: branchId(),
    sessionId: uuid('session_id').notNull(),
    billNumber: integer('bill_number').notNull(),
    businessDate: date('business_date', { mode: 'string' }).notNull(),
    status: text('status').$type<(typeof BILL_STATUSES)[number]>().notNull().default('DRAFT'),
    mode: text('mode').$type<'internal' | 'companion'>().notNull().default('internal'),
    currency: char('currency', { length: 3 }).$type<CurrencyCode>().notNull().default('PKR'),
    subtotalPaisa: paisa('subtotal_paisa').notNull().default(0),
    discountPaisa: paisa('discount_paisa').notNull().default(0),
    serviceChargePaisa: paisa('service_charge_paisa').notNull().default(0),
    taxPaisa: paisa('tax_paisa').notNull().default(0),
    roundingPaisa: paisa('rounding_paisa').notNull().default(0),
    totalPaisa: paisa('total_paisa').notNull().default(0),
    paidPaisa: paisa('paid_paisa').notNull().default(0),
    taxProfileId: uuid('tax_profile_id'),
    taxBasisMethod: text('tax_basis_method'),
    calcInput: jsonb('calc_input').$type<unknown>(),
    externalInvoiceRef: text('external_invoice_ref'),
    receiptToken: text('receipt_token').notNull().unique(),
    issuedAt: ts('issued_at'),
    issuedBy: uuid('issued_by'),
    paidAt: ts('paid_at'),
    voidedAt: ts('voided_at'),
    voidReason: text('void_reason'),
    version: version(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    tenantKey('bills', t),
    unique('bills_number_key').on(t.branchId, t.businessDate, t.billNumber),
    // Two cashiers issuing at once can only ever make one live bill.
    uniqueIndex('bills_one_live_per_session')
      .on(t.sessionId)
      .where(sql`${t.status} <> 'VOIDED'`),
    index('bills_branch_status_idx').on(t.orgId, t.branchId, t.status),
    index('bills_branch_date_idx').on(t.orgId, t.branchId, t.businessDate),
    oneOf('bills_status_check', t.status, BILL_STATUSES),
    oneOf('bills_mode_check', t.mode, ['internal', 'companion']),
    check('bills_amounts_check', sql`${t.totalPaisa} >= 0 and ${t.paidPaisa} >= 0 and ${t.discountPaisa} >= 0`),
  ],
);

export const billLines = pgTable(
  'bill_lines',
  {
    id: pk(),
    orgId: orgId(),
    billId: uuid('bill_id').notNull(),
    orderId: uuid('order_id').notNull(),
    orderItemId: uuid('order_item_id').notNull(),
    descriptionEn: text('description_en').notNull(),
    descriptionUr: text('description_ur'),
    quantity: integer('quantity').notNull(),
    unitPricePaisa: paisa('unit_price_paisa').notNull(),
    lineTotalPaisa: paisa('line_total_paisa').notNull(),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (t) => [
    tenantKey('bill_lines', t),
    unique('bill_lines_item_key').on(t.billId, t.orderItemId),
    index('bill_lines_bill_idx').on(t.orgId, t.billId),
    // For the foreign keys to orders and their lines: without them a restaurant's deletion reads every bill line per order (D-91).
    index('bill_lines_order_idx').on(t.orgId, t.orderId),
    index('bill_lines_order_item_idx').on(t.orgId, t.orderItemId),
  ],
);

export const billAdjustments = pgTable(
  'bill_adjustments',
  {
    id: pk(),
    orgId: orgId(),
    billId: uuid('bill_id').notNull(),
    type: text('type').$type<'discount_percent' | 'discount_amount' | 'service_charge' | 'comp'>().notNull(),
    /** Basis points for percent, paisa for amount and comp. */
    value: paisa('value').notNull(),
    amountPaisa: paisa('amount_paisa').notNull().default(0),
    reason: text('reason').notNull(),
    /** 'loyalty' for a stamp-card reward (D-59): not counted against the cashier's discount limit. */
    source: text('source').$type<'staff' | 'loyalty' | 'offer'>().notNull().default('staff'),
    appliedBy: uuid('applied_by'),
    createdAt: createdAt(),
  },
  (t) => [
    tenantKey('bill_adjustments', t),
    index('bill_adjustments_bill_idx').on(t.orgId, t.billId),
    oneOf('bill_adjustments_type_check', t.type, ['discount_percent', 'discount_amount', 'service_charge', 'comp']),
    oneOf('bill_adjustments_source_check', t.source, ['staff', 'loyalty', 'offer']),
    check('bill_adjustments_value_check', sql`${t.value} >= 0`),
  ],
);

export const billEvents = pgTable(
  'bill_events',
  {
    id: pk(),
    orgId: orgId(),
    billId: uuid('bill_id').notNull(),
    fromStatus: text('from_status'),
    toStatus: text('to_status').notNull(),
    actorId: uuid('actor_id'),
    reason: text('reason'),
    createdAt: createdAt(),
  },
  (t) => [tenantKey('bill_events', t), index('bill_events_bill_idx').on(t.orgId, t.billId)],
);
