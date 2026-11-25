import { readFileSync } from 'node:fs';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';

import { sslFor } from '../src/core/db/ssl';
import { localUrl } from './lib-pg';

export async function ensureDatabase(name: string): Promise<void> {
  const admin = postgres(localUrl('postgres'), { max: 1, onnotice: () => {} });
  try {
    const found = await admin`select 1 from pg_database where datname = ${name}`;
    if (found.length === 0) await admin.unsafe(`create database "${name}"`);
  } finally {
    await admin.end();
  }
}

export async function dropDatabase(name: string): Promise<void> {
  const admin = postgres(localUrl('postgres'), { max: 1, onnotice: () => {} });
  try {
    await admin.unsafe(`drop database if exists "${name}" with (force)`);
  } finally {
    await admin.end();
  }
}

/** Applies the Supabase shim on plain Postgres only, then every migration. */
export async function migrateUrl(url: string): Promise<{ shim: boolean }> {
  const sql = postgres(url, { max: 1, prepare: false, ssl: sslFor(url), onnotice: () => {} });
  try {
    const [{ exists }] = await sql<{ exists: boolean }[]>`select exists (select 1 from pg_namespace where nspname = 'auth') as exists`;
    const isShimmed = exists
      ? (await sql<{ ok: boolean }[]>`select exists (select 1 from information_schema.tables where table_schema = 'auth' and table_name = 'local_sessions') as ok`)[0].ok
      : false;
    if (!exists || isShimmed) await sql.unsafe(readFileSync('scripts/sql/supabase-shim.sql', 'utf8'));
    await migrate(drizzle(sql), { migrationsFolder: 'drizzle' });
    return { shim: !exists || isShimmed };
  } finally {
    await sql.end();
  }
}
