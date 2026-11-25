import { sql } from 'drizzle-orm';

import { db } from '@/core/db';
import { log } from '@/core/logging';

export const dynamic = 'force-dynamic';

export async function GET(): Promise<Response> {
  const version = process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? process.env.npm_package_version ?? 'dev';
  try {
    const started = Date.now();
    await db().execute(sql`select 1`);
    return Response.json({ ok: true, database: 'reachable', latencyMs: Date.now() - started, version }, { headers: { 'cache-control': 'no-store' } });
  } catch (e) {
    log.error('health check failed', { error: e });
    return Response.json({ ok: false, database: 'unreachable', version }, { status: 503, headers: { 'cache-control': 'no-store' } });
  }
}
