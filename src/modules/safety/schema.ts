import { boolean, check, date, index, integer, jsonb, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

import { branchId, createdAt, oneOf, orgId, pk, tenantKey, updatedAt } from '@/core/db/columns';

import { CHECK_SLOTS, UNIT_KINDS, type CheckItem } from './client';

/** A branch's checklist for one moment of the day (D-78). Made from the defaults the first time anyone looks. */
export const safetyChecklists = pgTable(
  'safety_checklists',
  {
    id: pk(),
    orgId: orgId(),
    branchId: branchId(),
    slot: text('slot').$type<(typeof CHECK_SLOTS)[number]>().notNull(),
    items: jsonb('items').$type<CheckItem[]>().notNull(),
    updatedAt: updatedAt(),
    createdAt: createdAt(),
  },
  (t) => [
    tenantKey('safety_checklists', t),
    uniqueIndex('safety_checklists_slot_key').on(t.orgId, t.branchId, t.slot),
    oneOf('safety_checklists_slot_check', t.slot, CHECK_SLOTS),
  ],
);

/** A checklist done on a day: every line ticked or marked as a problem, by whom and when. Once per day and slot. */
export const safetyChecks = pgTable(
  'safety_checks',
  {
    id: pk(),
    orgId: orgId(),
    branchId: branchId(),
    slot: text('slot').$type<(typeof CHECK_SLOTS)[number]>().notNull(),
    workDate: date('work_date', { mode: 'string' }).notNull(),
    /** Each line as it read that day, so a later change of the list never rewrites the record. */
    results: jsonb('results').$type<{ key: string; en: string; ur: string; ok: boolean; note: string | null }[]>().notNull(),
    problems: integer('problems').notNull(),
    doneBy: uuid('done_by'),
    doneByName: text('done_by_name'),
    createdAt: createdAt(),
  },
  (t) => [
    tenantKey('safety_checks', t),
    uniqueIndex('safety_checks_day_key').on(t.orgId, t.branchId, t.slot, t.workDate),
    index('safety_checks_branch_day_idx').on(t.orgId, t.branchId, t.workDate),
    oneOf('safety_checks_slot_check', t.slot, CHECK_SLOTS),
  ],
);

/** Something whose temperature is logged: a fridge, a freezer, a hot counter. */
export const safetyUnits = pgTable(
  'safety_units',
  {
    id: pk(),
    orgId: orgId(),
    branchId: branchId(),
    name: text('name').notNull(),
    kind: text('kind').$type<(typeof UNIT_KINDS)[number]>().notNull(),
    active: boolean('active').notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [tenantKey('safety_units', t), index('safety_units_branch_idx').on(t.orgId, t.branchId), oneOf('safety_units_kind_check', t.kind, UNIT_KINDS)],
);

/** One temperature reading, in tenths of a degree Celsius. Never edited: a wrong one is followed by a right one. */
export const temperatureLogs = pgTable(
  'temperature_logs',
  {
    id: pk(),
    orgId: orgId(),
    branchId: branchId(),
    unitId: uuid('unit_id').notNull(),
    tenths: integer('tenths').notNull(),
    ok: boolean('ok').notNull(),
    workDate: date('work_date', { mode: 'string' }).notNull(),
    note: text('note'),
    byId: uuid('by_id'),
    byName: text('by_name'),
    createdAt: createdAt(),
  },
  (t) => [
    tenantKey('temperature_logs', t),
    index('temperature_logs_branch_day_idx').on(t.orgId, t.branchId, t.workDate),
    check('temperature_logs_range_check', sql`${t.tenths} between -500 and 1500`),
  ],
);
