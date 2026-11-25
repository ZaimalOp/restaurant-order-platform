import { ensureDatabase, migrateUrl } from './lib-migrate';
import { ensureEnvLocal, loadEnv } from './lib-env';
import { localUrl, startPg } from './lib-pg';

loadEnv();
let url = process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL;
if (!url || url.includes('127.0.0.1')) {
  await startPg();
  await ensureDatabase('dev');
  ensureEnvLocal(localUrl('dev'));
  url ||= localUrl('dev');
}
const { shim } = await migrateUrl(url);
console.log(`Migrations applied${shim ? ' (plain Postgres with Supabase shim)' : ' (Supabase)'}.`);
process.exit(0);
