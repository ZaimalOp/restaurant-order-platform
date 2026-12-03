import { check, date, index, integer, pgTable, primaryKey, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

import { branchId, createdAt, oneOf, orgId, paisa, pk, tenantKey, ts, updatedAt, version } from '@/core/db/columns';

/**
 * Loyalty by phone number (D-59). The number itself is never stored: only a keyed hash, so the same number
 * finds the same card, and the last four digits, so the cashier can confirm it is the right guest.
 */
export const loyaltyMembers = pgTable(
  'loyalty_members',
  {
    id: pk(),
    orgId: orgId(),
    phoneHash: text('phone_hash').notNull(),
    phoneLast4: text('phone_last4').notNull(),
    name: text('name'),
    stamps: integer('stamps').notNull().default(0),
    visits: integer('visits').notNull().default(0),
    rewardsUsed: integer('rewards_used').notNull().default(0),
    lastVisitAt: ts('last_visit_at'),
    /** When the guest agreed to keep a card. */
    consentAt: ts('consent_at').notNull(),
    version: version(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [tenantKey('loyalty_members', t), uniqueIndex('loyalty_members_phone_key').on(t.orgId, t.phoneHash), check('loyalty_members_stamps_check', sql`${t.stamps} >= 0`)],
);

/** Which card a visit belongs to. One per visit; the latest number given wins. */
export const loyaltyLinks = pgTable(
  'loyalty_links',
  {
    orgId: orgId(),
    branchId: branchId(),
    sessionId: uuid('session_id').notNull(),
    memberId: uuid('member_id').notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.branchId, t.sessionId] }), index('loyalty_links_member_idx').on(t.orgId, t.memberId)],
);

export const LOYALTY_EVENTS = ['stamp', 'reward', 'reward_undone'] as const;

/** Every change to a card, append-only. A bill earns at most one stamp. */
export const loyaltyEvents = pgTable(
  'loyalty_events',
  {
    id: pk(),
    orgId: orgId(),
    branchId: branchId(),
    memberId: uuid('member_id').notNull(),
    type: text('type').$type<(typeof LOYALTY_EVENTS)[number]>().notNull(),
    stamps: integer('stamps').notNull(),
    billId: uuid('bill_id'),
    actorId: uuid('actor_id'),
    createdAt: createdAt(),
  },
  (t) => [
    tenantKey('loyalty_events', t),
    index('loyalty_events_member_idx').on(t.orgId, t.memberId, t.createdAt),
    index('loyalty_events_branch_idx').on(t.orgId, t.branchId, t.createdAt),
    uniqueIndex('loyalty_events_one_stamp_key')
      .on(t.orgId, t.billId)
      .where(sql`${t.type} = 'stamp'`),
    oneOf('loyalty_events_type_check', t.type, LOYALTY_EVENTS),
  ],
);

/**
 * A guest who signed up for the sign-up offer (D-79): contact details given with consent, for the restaurant's own
 * follow-ups, and one code for a later visit. One sign-up per mobile number per restaurant. The terms (amount,
 * minimum bill, dates) are copied in when the code is made, so a later change of settings never changes it.
 */
export const guestSignups = pgTable(
  'guest_signups',
  {
    id: pk(),
    orgId: orgId(),
    /** Where they signed up. The code works at every branch of the restaurant. */
    branchId: branchId(),
    name: text('name').notNull(),
    /** +923001234567 */
    phone: text('phone').notNull(),
    email: text('email').notNull(),
    birthday: date('birthday', { mode: 'string' }).notNull(),
    consentAt: ts('consent_at').notNull(),
    code: text('code').notNull(),
    titleEn: text('title_en').notNull(),
    titleUr: text('title_ur'),
    rewardPaisa: paisa('reward_paisa').notNull(),
    minBillPaisa: paisa('min_bill_paisa').notNull(),
    validFrom: date('valid_from', { mode: 'string' }).notNull(),
    validTo: date('valid_to', { mode: 'string' }).notNull(),
    redeemedAt: ts('redeemed_at'),
    redeemedBillId: uuid('redeemed_bill_id'),
    redeemedBranchId: uuid('redeemed_branch_id'),
    /** The guest's phone (hashed device id) that signed up, to stop one phone collecting many codes. */
    deviceHash: text('device_hash'),
    createdAt: createdAt(),
  },
  (t) => [
    tenantKey('guest_signups', t),
    uniqueIndex('guest_signups_phone_key').on(t.orgId, t.phone),
    uniqueIndex('guest_signups_code_key').on(t.orgId, t.code),
    index('guest_signups_branch_idx').on(t.orgId, t.branchId, t.createdAt),
    check('guest_signups_dates_check', sql`${t.validTo} >= ${t.validFrom}`),
    check('guest_signups_reward_check', sql`${t.rewardPaisa} > 0 and ${t.minBillPaisa} >= 0`),
  ],
);
