import { dropDatabase, ensureDatabase, migrateUrl } from '../scripts/lib-migrate';
import { startPg } from '../scripts/lib-pg';

/** Fresh, fully migrated database (all constraints and RLS) for each test project. */
export default async function setup(project: { config: { env?: Record<string, string> } }): Promise<void> {
  const url = project.config.env?.DATABASE_URL;
  if (!url) throw new Error('Test project has no DATABASE_URL');
  const name = new URL(url).pathname.slice(1);
  if (!process.env.CI_POSTGRES) await startPg();
  await dropDatabase(name);
  await ensureDatabase(name);
  await migrateUrl(url);
}
