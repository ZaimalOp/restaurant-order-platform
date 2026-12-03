import 'server-only';
import '@/bootstrap';

import { after } from 'next/server';
import { ZodError, type ZodType } from 'zod';

import { hasMfa } from '@/core/auth/mfa';
import { authProvider } from '@/core/auth/provider';
import { isForeignKeyViolation, isUniqueViolation } from '@/core/db';
import { AppError, isAppError } from '@/core/errors';
import { log } from '@/core/logging';
import { flushErrors } from '@/core/logging/sentry';
import { dispatchOutbox } from '@/core/outbox';
import { hashIp, newRequestId, type Principal, type RequestMeta } from '@/pipeline/context';
import { twoStepOn } from '@/modules/identity';
import { readPaneToken } from '@/pipeline/demo/pane';

export function metaOf(req: Request): RequestMeta {
  const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || 'local';
  return { requestId: newRequestId(), ipHash: hashIp(ip), userAgent: req.headers.get('user-agent') ?? undefined };
}

const replacer = (_: string, v: unknown) => (typeof v === 'bigint' ? Number(v) : v);

export function json(data: unknown, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers);
  headers.set('content-type', 'application/json; charset=utf-8');
  if (!headers.has('cache-control')) headers.set('cache-control', 'no-store');
  return new Response(JSON.stringify(data ?? null, replacer), { ...init, headers });
}

/** Lets error reports leave before a serverless function freezes. */
function flushAfterResponse(): void {
  try {
    after(flushErrors);
  } catch {
    // Outside a request (tests).
  }
}

/** A safe error for this request only (§3.2 failure isolation). Internals never reach the browser. */
export function errorResponse(e: unknown, meta: RequestMeta, where: Record<string, unknown> = {}): Response {
  if (e instanceof ZodError) {
    return json({ error: { code: 'VALIDATION', details: { issues: e.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) }, requestId: meta.requestId } }, { status: 400 });
  }
  if (isAppError(e)) {
    if (e.status >= 500) log.error('request failed', { request_id: meta.requestId, ...where, error: e });
    return json({ error: { code: e.code, details: e.details, requestId: meta.requestId } }, { status: e.status });
  }
  // The composite keys refused a row that points outside the caller's tenant: to them it does not exist.
  if (isForeignKeyViolation(e)) return json({ error: { code: 'NOT_FOUND', requestId: meta.requestId } }, { status: 404 });
  if (isUniqueViolation(e)) return json({ error: { code: 'DUPLICATE', requestId: meta.requestId } }, { status: 409 });
  log.error('unhandled request error', { request_id: meta.requestId, ...where, error: e });
  flushAfterResponse();
  return json({ error: { code: 'INTERNAL', requestId: meta.requestId } }, { status: 500 });
}

/** Session cookie or demo pane token. Pane tokens are re-checked against is_demo when the context is built. */
export async function principalOf(req: Request): Promise<Principal> {
  const header = req.headers.get('x-pane-token');
  if (header) {
    const pane = readPaneToken(header);
    if (!pane) throw new AppError('UNAUTHENTICATED', 'Demo access expired');
    return { userId: pane.userId, pane };
  }
  const user = await authProvider().current();
  if (!user) throw new AppError('UNAUTHENTICATED');
  // Two-step login (D-83): a session without this device's second step reaches nothing.
  if ((await twoStepOn(user.userId)) && !(await hasMfa(user.userId, 'staff'))) throw new AppError('MFA_REQUIRED');
  return { userId: user.userId, email: user.email };
}

/** Queries send `?i=<json>`; commands send a JSON body. Both pass through the operation's Zod schema. */
export async function readInput<T>(req: Request, schema: ZodType<T>): Promise<T> {
  let raw: unknown = {};
  if (req.method === 'GET') {
    const i = new URL(req.url).searchParams.get('i');
    if (i) {
      try {
        raw = JSON.parse(i);
      } catch {
        throw new AppError('VALIDATION', 'Bad query input');
      }
    }
  } else {
    const body = await req.text();
    if (body.length > 1_000_000) throw new AppError('VALIDATION', 'Request too large');
    if (body) {
      try {
        raw = JSON.parse(body);
      } catch {
        throw new AppError('VALIDATION', 'Bad JSON');
      }
    }
  }
  return schema.parse(raw);
}

/** Same-site check for cookie-authenticated commands. */
export function assertSameOrigin(req: Request): void {
  const site = req.headers.get('sec-fetch-site');
  if (site && site !== 'same-origin' && site !== 'none') throw new AppError('FORBIDDEN', 'Cross-site request refused');
  const origin = req.headers.get('origin');
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host');
  if (origin && host && new URL(origin).host !== host) throw new AppError('FORBIDDEN', 'Cross-origin request refused');
}

/** Non-critical work runs after the response; the sweeper is the backup (§3.6). */
export function dispatchAfterResponse(): void {
  try {
    after(async () => {
      try {
        await dispatchOutbox(20);
      } catch (e) {
        log.error('outbox dispatch failed', { error: e });
      }
    });
  } catch {
    // Outside a request (tests): the sweeper or the test drains the outbox.
  }
}
