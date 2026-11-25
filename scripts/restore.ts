/**
 * pnpm db:restore <file> [--production] — loads a backup into an EMPTY, migrated database.
 * Refuses if any restaurant already exists there, so it can never overwrite live data.
 */
import { existsSync } from 'node:fs';

import postgres from 'postgres';

import { sslFor } from '../src/core/db/ssl';

import { countRows, restore } from './lib-backup';
import { loadEnv } from './lib-env';

loadEnv();
const url = process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL;
const file = process.argv.slice(2).find((a) => !a.startsWith('--'));
if (!url || !file || !existsSync(file)) {
  console.error('Usage: pnpm db:restore backups/<file>.sql.gz [--production]');
  process.exit(1);
}
const sql = postgres(url, { max: 1, prepare: false, ssl: sslFor(url), onnotice: () => {} });
const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from organizations`;
const [{ p }] = await sql<{ p: number }[]>`select count(*)::int as p from plans`;
if (n > 0) {
  await sql.end();
  console.error(`REFUSED: ${new URL(url).hostname} already holds ${n} restaurant(s). Restore only into an empty database.`);
  process.exit(1);
}
// Plans may have been seeded; the backup brings its own.
if (p > 0) await sql`delete from plans`;
await sql.end();
const expected = await restore(url, file);
const actual = await countRows(
  url,
  expected.map((e) => e.table),
);
const wrong = expected.filter((e) => actual.get(e.table) !== e.rows);
for (const w of wrong) console.error(`  ${w.table}: expected ${w.rows}, found ${actual.get(w.table)}`);
console.log(wrong.length ? 'RESTORE INCOMPLETE' : `Restored ${expected.length} tables, ${expected.reduce((s, e) => s + e.rows, 0)} rows`);
process.exitCode = wrong.length ? 1 : 0;
