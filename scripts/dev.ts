/**
 * pnpm dev: local Postgres, migrations, Next.js, and the sweeper that production runs from pg_cron.
 * pnpm preview: the same around a production build, which needs far less memory. Builds first when there is no
 * build yet, or with `pnpm preview --build`.
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';

import { buildLocally } from './lib-build';
import { ensureEnvLocal, loadEnv } from './lib-env';
import { ensureDatabase, migrateUrl } from './lib-migrate';
import { localUrl, startPg } from './lib-pg';

loadEnv();
if (!process.env.DATABASE_URL || process.env.DATABASE_URL.includes('127.0.0.1')) {
  await startPg();
  await ensureDatabase('dev');
  ensureEnvLocal(localUrl('dev'));
  loadEnv();
  await migrateUrl(process.env.DATABASE_URL!);
}
const prod = process.argv.includes('--prod');
if (prod && (process.argv.includes('--build') || !existsSync('.next/BUILD_ID'))) {
  console.log('Building (about half a minute)…');
  if (!buildLocally()) process.exit(1);
}
const port = process.env.PORT ?? '3000';
const next = spawn('pnpm', ['exec', 'next', prod ? 'start' : 'dev', '--port', port], { stdio: 'inherit', shell: process.platform === 'win32' });
const timer = setInterval(() => {
  void fetch(`http://localhost:${port}/api/internal/outbox/sweep`, { method: 'POST', headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } }).catch(() => {});
}, 10_000);
const stop = () => {
  clearInterval(timer);
  next.kill();
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
next.on('exit', (code) => {
  clearInterval(timer);
  process.exit(code ?? 0);
});
