import { boolean, char, index, integer, jsonb, pgTable, text, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

import { createdAt, oneOf, orgId, paisa, pk, tenantKey, ts, updatedAt, version } from '@/core/db/columns';
import type { CurrencyCode } from '@/core/money';
import type { CountryCode } from '@/core/region';

export const organizations = pgTable(
  'organizations',
  {
    id: pk(),
    slug: text('slug').notNull().unique(),
    name: text('name').notNull(),
    logoPath: text('logo_path'),
    brandColor: text('brand_color').notNull().default('#1766d6'),
    /** Brand scheme (D-86): a second colour for highlights, the screens' background tone, and whether staff screens
     * use the restaurant's colours too (otherwise they keep the product's). */
    accentColor: text('accent_color').notNull().default('#ffb224'),
    surface: text('surface').$type<'light' | 'warm' | 'cool' | 'dark'>().notNull().default('light'),
    staffTheme: boolean('staff_theme').notNull().default(false),
    status: text('status').$type<'trial' | 'active' | 'past_due' | 'suspended' | 'cancelled'>().notNull().default('trial'),
    isDemo: boolean('is_demo').notNull().default(false),
    trialEndsAt: ts('trial_ends_at'),
    defaultLocale: text('default_locale').notNull().default('en'),
    /** The country decides the currency every price, bill and payment of the restaurant is in (D-89). */
    country: char('country', { length: 2 }).$type<CountryCode>().notNull().default('PK'),
    currency: char('currency', { length: 3 }).$type<CurrencyCode>().notNull().default('PKR'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    oneOf('organizations_status_check', t.status, ['trial', 'active', 'past_due', 'suspended', 'cancelled']),
    oneOf('organizations_surface_check', t.surface, ['light', 'warm', 'cool', 'dark']),
  ],
);

export const branches = pgTable(
  'branches',
  {
    id: pk(),
    orgId: orgId(),
    slug: text('slug').notNull(),
    name: text('name').notNull(),
    address: text('address'),
    phone: text('phone'),
    timezone: text('timezone').notNull().default('Asia/Karachi'),
    businessDayStartsAt: text('business_day_starts_at').notNull().default('05:00'),
    status: text('status').$type<'active' | 'paused' | 'closed'>().notNull().default('active'),
    qrOrderingPaused: boolean('qr_ordering_paused').notNull().default(false),
    currentMenuVersionId: uuid('current_menu_version_id'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    tenantKey('branches', t),
    unique('branches_org_slug_key').on(t.orgId, t.slug),
    oneOf('branches_status_check', t.status, ['active', 'paused', 'closed']),
  ],
);

export interface PlanEntitlements {
  flags: Record<string, boolean>;
  limits: { branches: number; tables: number; staff: number; ai_messages_month: number; ai_messages_day: number };
}

/** What a plan costs in one currency, in its smallest unit. */
export interface PlanMoney {
  setupFeePaisa: number;
  monthlyFeePaisa: number;
  branchFeePaisa: number;
}

export const plans = pgTable('plans', {
  id: pk(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  entitlements: jsonb('entitlements').$type<PlanEntitlements>().notNull(),
  setupFeePaisa: paisa('setup_fee_paisa').notNull().default(0),
  monthlyFeePaisa: paisa('monthly_fee_paisa').notNull().default(0),
  /** Per branch a month beyond `includedBranches` (D-81): Growth Rs 3,999 per extra branch, Chain Rs 6,999 per branch. */
  branchFeePaisa: paisa('branch_fee_paisa').notNull().default(0),
  includedBranches: integer('included_branches').notNull().default(1),
  /** The set-up fee is charged for each branch rather than once. */
  setupPerBranch: boolean('setup_per_branch').notNull().default(false),
  /** Prices outside Pakistan, by currency (D-89). The three columns above are the rupee prices. */
  prices: jsonb('prices').$type<Partial<Record<CurrencyCode, PlanMoney>>>().notNull().default({}),
  active: boolean('active').notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const orgSubscriptions = pgTable(
  'org_subscriptions',
  {
    id: pk(),
    orgId: orgId(),
    planId: uuid('plan_id').notNull(),
    status: text('status').$type<'trial' | 'active' | 'past_due' | 'suspended' | 'cancelled'>().notNull().default('trial'),
    /** Per-org changes to the plan, e.g. a feature switched on or a higher limit. */
    overrides: jsonb('overrides').$type<Partial<PlanEntitlements>>().notNull().default({}),
    currentPeriodStart: ts('current_period_start'),
    currentPeriodEnd: ts('current_period_end'),
    notes: text('notes'),
    version: version(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    tenantKey('org_subscriptions', t),
    uniqueIndex('org_subscriptions_one_per_org').on(t.orgId),
    oneOf('org_subscriptions_status_check', t.status, ['trial', 'active', 'past_due', 'suspended', 'cancelled']),
  ],
);

export const subscriptionPayments = pgTable(
  'subscription_payments',
  {
    id: pk(),
    orgId: orgId(),
    kind: text('kind').$type<'setup' | 'monthly' | 'other'>().notNull(),
    amountPaisa: paisa('amount_paisa').notNull(),
    currency: char('currency', { length: 3 }).$type<CurrencyCode>().notNull().default('PKR'),
    method: text('method').notNull(),
    reference: text('reference'),
    receivedAt: ts('received_at').notNull(),
    recordedBy: uuid('recorded_by'),
    createdAt: createdAt(),
  },
  (t) => [
    tenantKey('subscription_payments', t),
    index('subscription_payments_org_idx').on(t.orgId, t.receivedAt),
    oneOf('subscription_payments_kind_check', t.kind, ['setup', 'monthly', 'other']),
  ],
);

/** Kill switches. `enabled = true` means the switch is thrown and the feature is forced off. */
export const platformFlags = pgTable(
  'platform_flags',
  {
    id: pk(),
    scope: text('scope').$type<'global' | 'org'>().notNull(),
    orgId: uuid('org_id'),
    flagKey: text('flag_key').notNull(),
    enabled: boolean('enabled').notNull().default(true),
    reason: text('reason'),
    setBy: uuid('set_by'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('platform_flags_key').on(t.scope, sql`coalesce(${t.orgId}, '00000000-0000-0000-0000-000000000000'::uuid)`, t.flagKey),
    oneOf('platform_flags_scope_check', t.scope, ['global', 'org']),
  ],
);

/** Platform staff (founder). Bootstrapped from PLATFORM_ADMIN_EMAILS. */
export const platformUsers = pgTable(
  'platform_users',
  {
    userId: uuid('user_id').primaryKey(),
    email: text('email').notNull().unique(),
    role: text('role').$type<'platform_admin' | 'platform_support'>().notNull().default('platform_admin'),
    totpSecret: text('totp_secret'),
    totpConfirmedAt: ts('totp_confirmed_at'),
    totpLastStep: integer('totp_last_step'),
    createdAt: createdAt(),
  },
  (t) => [oneOf('platform_users_role_check', t.role, ['platform_admin', 'platform_support'])],
);
