/**
 * Sends errors to Sentry over its plain envelope API when SENTRY_DSN is set. No SDK: the app needs exactly one
 * thing from Sentry, and the SDK would add weight to every route (D-44). Never blocks and never throws.
 */
interface Dsn {
  url: string;
  key: string;
  dsn: string;
}

export function parseDsn(dsn: string | undefined): Dsn | null {
  const m = /^(https:\/\/)([0-9a-f]+)@([^/]+)\/(\d+)$/i.exec(dsn ?? '');
  return m ? { url: `${m[1]}${m[3]}/api/${m[4]}/envelope/`, key: m[2], dsn: dsn! } : null;
}

export interface ErrorEvent {
  message: string;
  error?: { name?: string; message?: string; code?: unknown; stack?: string; cause?: { message?: string; code?: unknown } };
  fields: Record<string, unknown>;
}

const TAGS = ['request_id', 'org_id', 'branch_id', 'op', 'job', 'route', 'area'];

/** Only identifiers and the error itself: no user, no address, no request body. */
export function envelope(d: Dsn, e: ErrorEvent, now: Date, id: string): string {
  const event = {
    event_id: id,
    timestamp: now.toISOString(),
    platform: 'node',
    level: 'error',
    environment: process.env.VERCEL_ENV ?? process.env.NODE_ENV ?? 'development',
    release: process.env.VERCEL_GIT_COMMIT_SHA,
    message: { formatted: e.message },
    tags: Object.fromEntries(TAGS.filter((t) => typeof e.fields[t] === 'string').map((t) => [t, e.fields[t]])),
    exception: e.error ? { values: [{ type: e.error.name ?? 'Error', value: [e.error.message, e.error.cause?.message].filter(Boolean).join(' / ').slice(0, 800) }] } : undefined,
    extra: e.error?.stack ? { stack: e.error.stack } : undefined,
  };
  return [JSON.stringify({ event_id: id, sent_at: now.toISOString(), dsn: d.dsn }), JSON.stringify({ type: 'event' }), JSON.stringify(event)].join('\n');
}

const pending = new Set<Promise<unknown>>();
let sentThisMinute = 0;
let minute = 0;

export function sendToSentry(e: ErrorEvent): void {
  const d = parseDsn(process.env.SENTRY_DSN);
  if (!d || process.env.NODE_ENV === 'test') return;
  const now = new Date();
  const m = Math.floor(now.getTime() / 60_000);
  if (m !== minute) [minute, sentThisMinute] = [m, 0];
  // A fault that repeats for every guest must not become a flood.
  if (++sentThisMinute > 30) return;
  const id = globalThis.crypto.randomUUID().replace(/-/g, '');
  const job = fetch(d.url, { method: 'POST', headers: { 'content-type': 'application/x-sentry-envelope', 'x-sentry-auth': `Sentry sentry_version=7, sentry_client=app/1.0, sentry_key=${d.key}` }, body: envelope(d, e, now, id), signal: AbortSignal.timeout(4000), keepalive: true })
    .catch(() => undefined)
    .finally(() => pending.delete(job));
  pending.add(job);
}

/** Waits for reports already on their way, so a serverless function does not freeze on them. */
export async function flushErrors(): Promise<void> {
  await Promise.allSettled([...pending]);
}
