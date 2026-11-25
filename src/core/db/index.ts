import 'server-only';
import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';

import { AppError } from '../errors';
import { cleanDatabaseUrl, sslFor } from './ssl';

export type Db = PostgresJsDatabase;
/** A transaction. Repositories accept this so that a pipeline command can span modules. */
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
export type Conn = Db | Tx;

interface Holder {
  client: postgres.Sql;
  raw: postgres.Sql;
  db: Db;
}
const g = globalThis as unknown as { __db?: Holder };

function connect(): Holder {
  const url = cleanDatabaseUrl(process.env.DATABASE_URL ?? '');
  if (!url) throw new Error('DATABASE_URL is not set. See .env.example.');
  if (!URL.canParse(url)) throw new Error('DATABASE_URL is not a valid address. Paste the Transaction pooler address from Supabase again (pnpm cloud:password --copy).');
  const options = {
    // Transaction-mode poolers cannot keep prepared statements (D-06).
    prepare: false,
    ssl: sslFor(url),
    idle_timeout: 20,
    connect_timeout: 15,
    onnotice: () => {},
    connection: { application_name: 'app', timezone: 'UTC' },
  };
  const client = postgres(url, { ...options, max: Number(process.env.DB_POOL_MAX ?? 10) });
  // Drizzle replaces this client's date and JSON handling, so plain SQL gets a small client of its own.
  const raw = postgres(url, { ...options, max: 3 });
  return { client, raw, db: drizzle(client) };
}

/** Server database handle. Bypasses RLS by design; isolation here is TenantContext + repositories + composite FKs. */
export function db(): Db {
  g.__db ??= connect();
  return g.__db.db;
}

export function rawSql(): postgres.Sql {
  g.__db ??= connect();
  return g.__db.raw;
}

export async function closeDb(): Promise<void> {
  const held = g.__db;
  g.__db = undefined;
  await Promise.all([held?.client.end({ timeout: 5 }), held?.raw.end({ timeout: 5 })]);
}

interface PgError {
  code?: string;
  constraint_name?: string;
  cause?: unknown;
}

function pgError(e: unknown): PgError | undefined {
  let cur: unknown = e;
  for (let i = 0; i < 4 && cur && typeof cur === 'object'; i++) {
    const c = cur as PgError;
    if (typeof c.code === 'string' && /^[0-9A-Z]{5}$/.test(c.code)) return c;
    cur = c.cause;
  }
  return undefined;
}

export function isUniqueViolation(e: unknown, constraint?: string): boolean {
  const p = pgError(e);
  return p?.code === '23505' && (!constraint || p.constraint_name === constraint);
}

export function isForeignKeyViolation(e: unknown): boolean {
  return pgError(e)?.code === '23503';
}

const RETRYABLE = new Set(['40001', '40P01']);

/** Runs one transaction. Serialization failures and deadlocks are retried; nothing else is. */
export async function withTx<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await db().transaction(fn);
    } catch (e) {
      const code = pgError(e)?.code;
      if (code && RETRYABLE.has(code) && attempt < 4) {
        await new Promise((r) => setTimeout(r, 15 * attempt + Math.random() * 25));
        continue;
      }
      throw e;
    }
  }
}

/** One row or a typed NOT_FOUND. */
export function one<T>(rows: T[], what = 'Not found'): T {
  if (!rows[0]) throw new AppError('NOT_FOUND', what);
  return rows[0];
}

/** A conditional update that matched nothing means somebody else got there first. */
export function changed<T>(rows: T[], what = 'This has changed since you loaded it'): T {
  if (!rows[0]) throw new AppError('CONFLICT', what);
  return rows[0];
}
