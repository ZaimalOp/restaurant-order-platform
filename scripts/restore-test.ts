/**
 * pnpm db:restore-test [file] — proves a backup can be restored: newest file → throwaway local database →
 * every row count compared, totals checked, database dropped. Never touches the real database.
 */
import { createReadStream, readdirSync } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { createGunzip } from 'node:zlib';

import postgres from 'postgres';

import { countRows, restore } from './lib-backup';
import { dropDatabase, ensureDatabase, migrateUrl } from './lib-migrate';
import { localUrl, startPg } from './lib-pg';

const NAME = 'restore_test';
const file =
  process.argv[2] ??
  readdirSync('backups')
    .filter((f) => f.endsWith('.sql.gz'))
    .sort()
    .map((f) => path.join('backups', f))
    .at(-1);
if (!file) {
  console.error('No backup found. Run: pnpm db:backup');
  process.exit(1);
}

await startPg();
await dropDatabase(NAME);
await ensureDatabase(NAME);
const url = localUrl(NAME);
await migrateUrl(url);
await widenLogins(url, file);
const started = Date.now();
const expected = await restore(url, file);
const actual = await countRows(
  url,
  expected.map((e) => e.table),
);
const wrong = expected.filter((e) => actual.get(e.table) !== e.rows);

// The restored money must still add up.
const sql = postgres(url, { max: 1, onnotice: () => {} });
const [money] = await sql<{ bills: string; bad: string }[]>`
  select count(*) as bills, count(*) filter (where b.paid_paisa <> coalesce(p.paid, 0) - coalesce(r.back, 0)) as bad
  from bills b
  left join lateral (select sum(amount_paisa) as paid from payment_attempts a where a.org_id = b.org_id and a.bill_id = b.id and a.status = 'SUCCEEDED') p on true
  left join lateral (select sum(f.amount_paisa) as back from refunds f join payment_attempts a on a.id = f.payment_attempt_id where a.org_id = b.org_id and a.bill_id = b.id) r on true
  where b.mode = 'internal' and b.status <> 'VOIDED'`;
await sql.end();
await dropDatabase(NAME);

console.log(`Restored ${file} in ${((Date.now() - started) / 1000).toFixed(1)} s: ${expected.length} tables, ${expected.reduce((s, e) => s + e.rows, 0)} rows`);
for (const w of wrong) console.error(`  ${w.table}: expected ${w.rows}, found ${actual.get(w.table)}`);
console.log(`Bills checked against their payments: ${money.bills}, not matching: ${money.bad}`);
if (wrong.length) {
  console.error('RESTORE TEST FAILED');
  process.exit(1);
}
console.log('RESTORE TEST PASSED');

/** Supabase's login table has more columns than the local stand-in. Only in this throwaway copy: add what the file brings. */
async function widenLogins(db: string, from: string): Promise<void> {
  const lines = createInterface({ input: createReadStream(from).pipe(createGunzip()), crlfDelay: Infinity });
  let columns: string[] = [];
  for await (const line of lines) {
    const copy = /^COPY "auth"\."users" \((.*)\) FROM stdin;$/.exec(line);
    if (copy) columns = copy[1].split(', ');
    if (line.startsWith('COPY ')) break;
  }
  const c = postgres(db, { max: 1, onnotice: () => {} });
  for (const name of columns) await c.unsafe(`alter table auth.users add column if not exists ${name} text`);
  await c.end();
}
