/**
 * pnpm dev: local Postgres, migrations, Next.js, and the sweeper that production runs from pg_cron.
 * pnpm preview: the same around an already built app (`next start`), which needs far less memory.
 */
import { spawn } from 'node:child_process';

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
const port = process.env.PORT ?? '3000';
const next = spawn('pnpm', ['exec', 'next', process.argv.includes('--prod') ? 'start' : 'dev', '--port', port], { stdio: 'inherit', shell: process.platform === 'win32' });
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
