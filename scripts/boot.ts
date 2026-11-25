/** Import first in every script: environment, then the local database. Run with --conditions=react-server. */
import { ensureDatabase } from './lib-migrate';
import { ensureEnvLocal, loadEnv } from './lib-env';
import { localUrl, startPg } from './lib-pg';

loadEnv();
if (!process.env.DATABASE_URL) {
  ensureEnvLocal(localUrl('dev'));
  loadEnv();
}
if (process.env.DATABASE_URL?.includes('127.0.0.1')) {
  await startPg();
  await ensureDatabase(new URL(process.env.DATABASE_URL).pathname.slice(1));
}
