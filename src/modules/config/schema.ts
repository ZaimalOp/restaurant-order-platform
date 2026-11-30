import { boolean, index, integer, jsonb, pgTable, text, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

import { branchId, createdAt, oneOf, orgId, pk, tenantKey, ts, updatedAt, version } from '@/core/db/columns';

export const orgSettings = pgTable('org_settings', {
  orgId: uuid('org_id').primaryKey(),
  config: jsonb('config').$type<unknown>().notNull().default({}),
  version: version(),
  updatedAt: updatedAt(),
});

/** Immutable versions; exactly one current per branch. */
export const branchSettings = pgTable(
  'branch_settings',
  {
    id: pk(),
    orgId: orgId(),
    branchId: branchId(),
    version: integer('version').notNull(),
    config: jsonb('config').$type<unknown>().notNull(),
    createdBy: uuid('created_by'),
    createdAt: createdAt(),
    isCurrent: boolean('is_current').notNull().default(false),
  },
  (t) => [
    tenantKey('branch_settings', t),
    unique('branch_settings_version_key').on(t.branchId, t.version),
    uniqueIndex('branch_settings_one_current')
      .on(t.branchId)
      .where(sql`${t.isCurrent}`),
  ],
);

export interface TaxRules {
  /** Rate per payment method type; `default` is used for anything not listed. */
  ratesBps: { default: number } & Partial<Record<'cash' | 'card_counter' | 'static_qr' | 'provider', number>>;
  inclusive: boolean;
  baseIncludesServiceCharge: boolean;
}

export const taxProfiles = pgTable(
  'tax_profiles',
  {
    id: pk(),
    orgId: orgId(),
    branchId: branchId(),
    name: text('name').notNull(),
    rules: jsonb('rules').$type<TaxRules>().notNull(),
    effectiveFrom: ts('effective_from').notNull().defaultNow(),
    effectiveTo: ts('effective_to'),
    archivedAt: ts('archived_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [tenantKey('tax_profiles', t), index('tax_profiles_branch_idx').on(t.orgId, t.branchId)],
);

export interface MethodDetails {
  accountTitle?: string;
  displayId?: string;
  qrImagePath?: string;
  /** Provider methods (D-61): the restaurant's merchant credentials, sealed with AES-GCM. Never sent to a browser. */
  sealedCredentials?: string;
  /** Provider methods: use the provider's test system. */
  sandbox?: boolean;
}

export const paymentMethodConfigs = pgTable(
  'payment_method_configs',
  {
    id: pk(),
    orgId: orgId(),
    branchId: branchId(),
    methodType: text('method_type').$type<'cash' | 'card_counter' | 'static_qr' | 'provider'>().notNull(),
    labelEn: text('label_en').notNull(),
    labelUr: text('label_ur'),
    details: jsonb('details').$type<MethodDetails>().notNull().default({}),
    providerKey: text('provider_key'),
    enabled: boolean('enabled').notNull().default(true),
    sortOrder: integer('sort_order').notNull().default(0),
    archivedAt: ts('archived_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    tenantKey('payment_method_configs', t),
    index('payment_method_configs_branch_idx').on(t.orgId, t.branchId),
    oneOf('payment_method_configs_type_check', t.methodType, ['cash', 'card_counter', 'static_qr', 'provider']),
  ],
);
