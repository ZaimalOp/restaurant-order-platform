import { bigint, integer, timestamp, unique, uuid, type AnyPgColumn } from 'drizzle-orm/pg-core';
import { check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

/** Column helpers that keep every table on the conventions of masterplan §7.1. */
export const pk = () => uuid('id').primaryKey().defaultRandom();
export const orgId = () => uuid('org_id').notNull();
export const branchId = () => uuid('branch_id').notNull();
export const branchIdNull = () => uuid('branch_id');
/** Integer paisa. JS numbers are exact far beyond any bill (2^53 paisa ≈ 90 trillion rupees). */
export const paisa = (name: string) => bigint(name, { mode: 'number' });
export const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });
export const createdAt = () => ts('created_at').notNull().defaultNow();
export const updatedAt = () => ts('updated_at').notNull().defaultNow();
export const version = () => integer('version').notNull().default(1);

/** UNIQUE (org_id, id): the target of every composite tenant foreign key. */
export const tenantKey = (table: string, t: { orgId: AnyPgColumn; id: AnyPgColumn }) => unique(`${table}_org_id_key`).on(t.orgId, t.id);
/** UNIQUE (branch_id, id): the target of branch-scoped composite foreign keys. */
export const branchKey = (table: string, t: { branchId: AnyPgColumn; id: AnyPgColumn }) => unique(`${table}_branch_id_key`).on(t.branchId, t.id);

export const oneOf = (name: string, column: AnyPgColumn, values: readonly string[]) =>
  check(name, sql`${column} in (${sql.raw(values.map((v) => `'${v}'`).join(', '))})`);
