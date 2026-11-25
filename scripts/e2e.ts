/**
 * pnpm test:e2e — builds the app, seeds a throwaway database, starts it on port 3100 and runs Playwright.
 *   --skip-build   reuse the last e2e build
 *   --serve        only start the prepared app and wait (for looking around)
 * Any other arguments go to Playwright, e.g. `pnpm test:e2e --project=golden`.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { rmSync } from 'node:fs';

import { loadEnv } from './lib-env';
import { ensureDatabase, migrateUrl } from './lib-migrate';
import { localUrl, startPg } from './lib-pg';

const PORT = 3100;
const BASE = `http://localhost:${PORT}`;
const args = process.argv.slice(2);
const own = ['--skip-build', '--serve'];
const pass = args.filter((a) => !own.includes(a));
const win = process.platform === 'win32';

loadEnv();
let url = process.env.E2E_DATABASE_URL;
if (!url) {
  await startPg();
  url = localUrl('e2e');
  await ensureDatabase('e2e');
}
await migrateUrl(url);

const env: NodeJS.ProcessEnv = {
  ...process.env,
  NODE_ENV: 'production',
  // Keeps the build inside a small laptop's memory.
  NODE_OPTIONS: process.env.NODE_OPTIONS ?? (process.env.CI ? '' : '--max-old-space-size=1200'),
  BUILD_CPUS: process.env.BUILD_CPUS ?? (process.env.CI ? '' : '1'),
  SKIP_BUILD_TYPECHECK: process.env.SKIP_BUILD_TYPECHECK ?? '1',
  DATABASE_URL: url,
  DIRECT_DATABASE_URL: url,
  NEXT_PUBLIC_APP_URL: BASE,
  NEXT_PUBLIC_PRODUCT_NAME: process.env.NEXT_PUBLIC_PRODUCT_NAME || 'TableFlow',
  NEXT_PUBLIC_SUPABASE_URL: '',
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: '',
  SUPABASE_SECRET_KEY: '',
  GUEST_COOKIE_SECRET: 'e2e-cookie-secret-not-for-production',
  CRON_SECRET: 'e2e-cron-secret-not-for-production',
  PAYMENT_MOCK_SECRET: 'e2e-payment-secret',
  DEMO_ACCESS_CODE: 'e2e-demo',
  PLATFORM_ADMIN_EMAILS: 'founder@example.local',
  SEED_ADMIN_PASSWORD: process.env.SEED_ADMIN_PASSWORD ?? randomBytes(9).toString('base64url'),
  AI_PROVIDER: 'mock',
  ALLOW_LOCAL_PROVIDERS: 'true',
  LOCAL_STORAGE_DIR: '.data/e2e-storage',
  NEXT_DIST_DIR: '.next-e2e',
  E2E_BASE_URL: BASE,
};

function run(cmd: string, a: string[], label: string): void {
  const r = spawnSync(cmd, a, { stdio: 'inherit', env, shell: win });
  if (r.status !== 0) {
    console.error(`${label} failed`);
    process.exit(r.status ?? 1);
  }
}

// A clean slate: the last run's restaurants would change what the tests see.
const postgres = (await import('postgres')).default;
const sql = postgres(url, { max: 1, onnotice: () => {} });
await sql`delete from platform_users where email like '%@example.local'`;
await sql`delete from auth.users where email like '%@example.local'`.catch(() => {});
await sql`delete from rate_limit_counters`;
const stale = await sql<{ id: string }[]>`select id from organizations where not is_demo`;
for (const o of stale) {
  await sql`update organizations set status = 'cancelled' where id = ${o.id}`;
  await sql`select app.delete_cancelled_org(${o.id}::uuid)`;
}
await sql.end();
rmSync('.data/e2e-storage', { recursive: true, force: true });

run('pnpm', ['exec', 'tsx', '--conditions=react-server', 'scripts/seed.ts'], 'Seeding');
run('pnpm', ['exec', 'tsx', '--conditions=react-server', 'scripts/seed-demo.ts'], 'Seeding the demo');
if (!args.includes('--skip-build')) {
  // A laptop short of memory can kill a build worker; a second try usually fits.
  const first = spawnSync('pnpm', ['exec', 'next', 'build'], { stdio: 'inherit', env, shell: win });
  if (first.status !== 0) run('pnpm', ['exec', 'next', 'build'], 'Build');
}

const server: ChildProcess = spawn('pnpm', ['exec', 'next', 'start', '--port', String(PORT)], { stdio: ['ignore', 'inherit', 'inherit'], env, shell: win });
const sweep = setInterval(() => void fetch(`${BASE}/api/internal/outbox/sweep`, { method: 'POST', headers: { authorization: `Bearer ${env.CRON_SECRET}` } }).catch(() => {}), 5000);
function stop(code: number): never {
  clearInterval(sweep);
  if (win && server.pid) spawnSync('taskkill', ['/pid', String(server.pid), '/T', '/F'], { stdio: 'ignore' });
  else server.kill('SIGTERM');
  process.exit(code);
}
process.on('SIGINT', () => stop(130));

let up = false;
for (let i = 0; i < 60 && !up; i++) {
  up = await fetch(`${BASE}/api/health`).then(
    (r) => r.ok,
    () => false,
  );
  if (!up) await new Promise((r) => setTimeout(r, 1000));
}
if (!up) {
  console.error('The app did not start');
  stop(1);
}
if (args.includes('--serve')) {
  console.log(`Ready at ${BASE}`);
} else {
  const r = spawn('pnpm', ['exec', 'playwright', 'test', ...pass], { stdio: 'inherit', env: { ...env, NODE_ENV: 'test' }, shell: win });
  r.on('exit', (code) => stop(code ?? 1));
}
