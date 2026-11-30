/**
 * pnpm cloud:setup — everything Supabase needs beyond migrations, safe to repeat:
 *   1. checks the settings and the database connection
 *   2. applies migrations
 *   3. creates the two file buckets and tries an upload, a download and a delete
 *   4. schedules the sweeper (pg_cron + pg_net), with the secret kept in Supabase Vault
 * `--new` first writes .env.live with fresh secrets. `--check` looks without changing anything. Reads .env.live if it exists, else .env.local.
 */
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';

import { createClient } from '@supabase/supabase-js';
import postgres from 'postgres';
import webpush from 'web-push';

import { addressProblem } from './lib-cloud';
import { ensureEnvProduction } from './lib-env';
import { migrateUrl } from './lib-migrate';

if (process.argv.includes('--new')) {
  const made = ensureEnvProduction(webpush.generateVAPIDKeys());
  console.log(made ? 'Wrote .env.live. Fill in parts 1 and 2, then run pnpm cloud:setup.' : '.env.live is already there; nothing changed.');
  process.exit(0);
}
const only = process.argv.includes('--check');
const file = existsSync('.env.live') ? '.env.live' : '.env.local';
for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
  const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
  if (m && !line.trim().startsWith('#')) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
}

let failed = 0;
const ok = (what: string) => console.log(`  ok      ${what}`);
const bad = (what: string, why: string) => {
  failed++;
  console.log(`  PROBLEM ${what}: ${why}`);
};
const need = (key: string, why: string): string => {
  const v = process.env[key] ?? '';
  if (v) ok(key);
  else bad(key, `missing (${why})`);
  return v;
};

console.log(`Settings from ${file}`);
if (file === '.env.local') console.log('  (make the live one with: pnpm cloud:setup --new)');
const url = need('NEXT_PUBLIC_SUPABASE_URL', 'Supabase → Project settings → API');
need('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'Supabase → API keys → publishable');
const secret = need('SUPABASE_SECRET_KEY', 'Supabase → API keys → secret');
const pooled = need('DATABASE_URL', 'Supabase → Connect → Transaction pooler (port 6543)');
const direct = need('DIRECT_DATABASE_URL', 'Supabase → Connect → Session pooler (port 5432)');
const app = need('NEXT_PUBLIC_APP_URL', 'your domain, with https://');
const cron = need('CRON_SECRET', 'a long random value');
for (const k of ['GUEST_COOKIE_SECRET', 'PLATFORM_ADMIN_EMAILS', 'DEMO_ACCESS_CODE', 'PAYMENT_MOCK_SECRET']) need(k, 'see .env.example');
if (app && !app.startsWith('https://')) bad('NEXT_PUBLIC_APP_URL', 'must start with https:// so cookies are protected');
const siteRegion = (JSON.parse(readFileSync('vercel.json', 'utf8')) as { regions?: string[] }).regions?.[0] ?? '';
for (const [k, v, port] of [
  ['DATABASE_URL', pooled, '6543'],
  ['DIRECT_DATABASE_URL', direct, '5432'],
] as const) {
  const problem = v && addressProblem(v, { port, projectUrl: url, siteRegion });
  if (problem) bad(k, problem);
}
if (process.env.ALLOW_LOCAL_PROVIDERS) bad('ALLOW_LOCAL_PROVIDERS', 'must be empty in production');
for (const k of ['GUEST_COOKIE_SECRET', 'CRON_SECRET']) if ((process.env[k] ?? '').length < 32) bad(k, 'use at least 32 random characters from a password manager');
if (failed) {
  console.log(`\n${failed} setting(s) to fix first.`);
  process.exit(1);
}

console.log('Database');
const sql = postgres(direct, { max: 1, prepare: false, onnotice: () => {}, ssl: 'require' });
try {
  const [v] = await sql<{ v: string }[]>`select current_setting('server_version') as v`;
  ok(`connected, PostgreSQL ${v.v}`);
  if (!only) {
    await migrateUrl(direct);
    ok('migrations applied');
  }
  const [open] = await sql<{ n: number }[]>`select count(*)::int as n from pg_tables where schemaname = 'public' and not rowsecurity`;
  if (open.n === 0) ok('row-level security is on for every table');
  else bad('row-level security', `${open.n} table(s) without it`);
  const [pub] = await sql`select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'realtime_signals'`;
  if (pub) ok('live updates are published');
  else bad('live updates', 'realtime_signals is not in the supabase_realtime publication');

  console.log('Files');
  const admin = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
  const buckets = [
    { name: 'menu', public: true, fileSizeLimit: '5MB', allowedMimeTypes: ['image/webp'] },
    { name: 'private', public: false, fileSizeLimit: '8MB', allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/avif', 'application/pdf'] },
  ];
  for (const b of buckets) {
    const { data } = await admin.storage.getBucket(b.name);
    if (!data && only) bad(`bucket ${b.name}`, 'does not exist yet');
    else if (!only) {
      const { name, ...options } = b;
      const { error } = data ? await admin.storage.updateBucket(name, options) : await admin.storage.createBucket(name, options);
      if (error) bad(`bucket ${name}`, error.message);
      else ok(`bucket ${name} (${b.public ? 'public' : 'private'})`);
    } else if (data!.public !== b.public) bad(`bucket ${b.name}`, b.public ? 'should be public' : 'MUST be private');
    else ok(`bucket ${b.name}`);
  }
  if (!only && !failed) {
    const path = `setup-check/${randomBytes(6).toString('hex')}.png`;
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
    const up = await admin.storage.from('private').upload(path, png, { contentType: 'image/png' });
    const down = up.error ? null : await admin.storage.from('private').download(path);
    const open2 = await fetch(`${url}/storage/v1/object/public/private/${path}`);
    await admin.storage.from('private').remove([path]);
    if (up.error || !down?.data) bad('file test', up.error?.message ?? 'could not read the file back');
    else if (open2.ok) bad('private files', 'can be opened without permission');
    else ok('upload, download, delete, and no public access to private files');
  }

  console.log('Sweeper');
  if (!only) {
    await sql`create extension if not exists pg_cron`;
    await sql`create extension if not exists pg_net`;
    const [old] = await sql<{ id: string }[]>`select id from vault.secrets where name = 'sweep_secret'`;
    if (old) await sql`select vault.update_secret(${old.id}::uuid, ${cron})`;
    else await sql`select vault.create_secret(${cron}, 'sweep_secret')`;
    const command = `select net.http_post(url := '${app.replace(/'/g, '').replace(/\/$/, '')}/api/internal/outbox/sweep', headers := jsonb_build_object('Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'sweep_secret')), timeout_milliseconds := 20000)`;
    await sql`select cron.schedule('sweep', '15 seconds', ${command})`;
    ok('runs every 15 seconds');
  } else {
    const job = await sql<{ command: string }[]>`select command from cron.job where jobname = 'sweep' and active`.catch(() => []);
    const host = /https?:\/\/([^/']+)/.exec(job[0]?.command ?? '')?.[1];
    // A redirecting old address drops the Authorization header: every sweep then gets 401 (found 2026-11-30).
    if (!job.length) bad('sweeper', 'not scheduled');
    else if (host !== new URL(app).host) bad('sweeper', `calls ${host}, but the site is ${new URL(app).host}: run pnpm cloud:setup again`);
    else {
      const [last] = await sql<{ status_code: number | null }[]>`select status_code from net._http_response order by created desc limit 1`.catch(() => []);
      if (last && last.status_code !== 200) bad('sweeper', `last call answered ${last.status_code}`);
      else ok('scheduled, and the site accepts it');
    }
  }
} catch (e) {
  bad('setup stopped', (e as Error).message);
} finally {
  await sql.end();
}
console.log(failed ? `\n${failed} problem(s).` : '\nReady. Next: deploy, then open /api/health on the live site.');
process.exitCode = failed ? 1 : 0;
