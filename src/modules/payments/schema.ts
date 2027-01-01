import { boolean, char, check, index, jsonb, pgTable, text, unique, uuid } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

import { branchId, createdAt, oneOf, orgId, paisa, pk, tenantKey, ts, updatedAt, version } from '@/core/db/columns';
import type { CurrencyCode } from '@/core/money';

export const PAYMENT_STATUSES = ['CREATED', 'CLAIMED', 'PENDING', 'SUCCEEDED', 'REJECTED', 'FAILED', 'EXPIRED', 'CANCELLED'] as const;

export const paymentAttempts = pgTable(
  'payment_attempts',
  {
    id: pk(),
    orgId: orgId(),
    branchId: branchId(),
    billId: uuid('bill_id').notNull(),
    methodType: text('method_type').$type<'cash' | 'card_counter' | 'static_qr' | 'provider'>().notNull(),
    methodConfigId: uuid('method_config_id'),
    providerKey: text('provider_key'),
    amountPaisa: paisa('amount_paisa').notNull(),
    currency: char('currency', { length: 3 }).$type<CurrencyCode>().notNull().default('PKR'),
    status: text('status').$type<(typeof PAYMENT_STATUSES)[number]>().notNull().default('CREATED'),
    guestClaimedAt: ts('guest_claimed_at'),
    guestReferenceText: text('guest_reference_text'),
    cashTenderedPaisa: paisa('cash_tendered_paisa'),
    changePaisa: paisa('change_paisa'),
    verifiedBy: uuid('verified_by'),
    verifiedAt: ts('verified_at'),
    verificationSource: text('verification_source').$type<'staff' | 'provider_webhook' | 'provider_inquiry'>(),
    providerReference: text('provider_reference'),
    failureReason: text('failure_reason'),
    idempotencyKey: text('idempotency_key').notNull(),
    version: version(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    tenantKey('payment_attempts', t),
    unique('payment_attempts_idempotency_key').on(t.billId, t.idempotencyKey),
    index('payment_attempts_bill_idx').on(t.orgId, t.billId),
    index('payment_attempts_branch_status_idx').on(t.orgId, t.branchId, t.status),
    index('payment_attempts_provider_ref_idx').on(t.providerKey, t.providerReference),
    oneOf('payment_attempts_status_check', t.status, PAYMENT_STATUSES),
    oneOf('payment_attempts_method_check', t.methodType, ['cash', 'card_counter', 'static_qr', 'provider']),
    check('payment_attempts_amount_check', sql`${t.amountPaisa} > 0`),
    // A payment can be SUCCEEDED only with a recorded verification (hard rule 7).
    check('payment_attempts_verified_check', sql`${t.status} <> 'SUCCEEDED' or (${t.verificationSource} is not null and ${t.verifiedAt} is not null)`),
  ],
);

export const paymentEvents = pgTable(
  'payment_events',
  {
    id: pk(),
    orgId: orgId(),
    attemptId: uuid('attempt_id').notNull(),
    fromStatus: text('from_status'),
    toStatus: text('to_status').notNull(),
    actorId: uuid('actor_id'),
    reason: text('reason'),
    createdAt: createdAt(),
  },
  (t) => [tenantKey('payment_events', t), index('payment_events_attempt_idx').on(t.orgId, t.attemptId)],
);

export const paymentWebhookEvents = pgTable(
  'payment_webhook_events',
  {
    id: pk(),
    providerKey: text('provider_key').notNull(),
    providerEventId: text('provider_event_id').notNull(),
    orgId: uuid('org_id'),
    payload: jsonb('payload').$type<unknown>().notNull(),
    signatureValid: boolean('signature_valid').notNull(),
    processedAt: ts('processed_at'),
    result: text('result'),
    createdAt: createdAt(),
  },
  (t) => [unique('payment_webhook_events_event_key').on(t.providerKey, t.providerEventId)],
);

export const refunds = pgTable(
  'refunds',
  {
    id: pk(),
    orgId: orgId(),
    billId: uuid('bill_id').notNull(),
    paymentAttemptId: uuid('payment_attempt_id').notNull(),
    amountPaisa: paisa('amount_paisa').notNull(),
    reason: text('reason').notNull(),
    status: text('status').$type<'recorded' | 'pending' | 'succeeded' | 'failed'>().notNull().default('recorded'),
    createdBy: uuid('created_by'),
    providerReference: text('provider_reference'),
    createdAt: createdAt(),
  },
  (t) => [
    tenantKey('refunds', t),
    index('refunds_bill_idx').on(t.orgId, t.billId),
    oneOf('refunds_status_check', t.status, ['recorded', 'pending', 'succeeded', 'failed']),
    check('refunds_amount_check', sql`${t.amountPaisa} > 0`),
  ],
);
