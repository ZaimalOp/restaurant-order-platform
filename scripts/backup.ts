/**
 * pnpm db:backup — every row of the database into backups/<time>.sql.gz (data; the schema is in drizzle/).
 *   --pg-dump   use pg_dump instead (schema + data, custom format); needs PostgreSQL client tools
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, renameSync, statSync } from 'node:fs';
import path from 'node:path';

import { backup } from './lib-backup';
import { loadEnv } from './lib-env';
import { startPg } from './lib-pg';

loadEnv();
const url = process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set');
if (url.includes('127.0.0.1')) await startPg();

mkdirSync('backups', { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const host = new URL(url).hostname;

if (process.argv.includes('--pg-dump')) {
  const file = path.join('backups', `${stamp}.dump`);
  // The connection goes through the environment, never the command line where other programs could read it.
  const u = new URL(url);
  const r = spawnSync('pg_dump', ['--format=custom', '--no-owner', '--schema=public', '--schema=app', `--file=${file}`], {
    stdio: 'inherit',
    env: { ...process.env, PGHOST: u.hostname, PGPORT: u.port || '5432', PGUSER: decodeURIComponent(u.username), PGPASSWORD: decodeURIComponent(u.password), PGDATABASE: u.pathname.slice(1), PGSSLMODE: u.hostname === '127.0.0.1' ? 'disable' : 'require' },
  });
  if (r.status !== 0) {
    console.error(r.error ? 'pg_dump was not found. Install the PostgreSQL client tools, or run without --pg-dump.' : 'pg_dump failed');
    process.exit(1);
  }
  console.log(`Saved ${file} (${Math.round(statSync(file).size / 1024)} KB) from ${host}`);
} else {
  const file = path.join('backups', `${stamp}.sql.gz`);
  // A half-written file must never look like a backup.
  const partial = `${file}.partial`;
  const counts = await backup(url, partial);
  renameSync(partial, file);
  console.log(`Saved ${file} (${Math.round(statSync(file).size / 1024)} KB) from ${host}: ${counts.length} tables, ${counts.reduce((s, c) => s + c.rows, 0)} rows`);
  console.log('Check it with: pnpm db:restore-test');
}
console.log('This file holds customer and staff data. Keep it private and copy it to another place.');
