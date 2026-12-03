import { NextRequest } from 'next/server';
import { cookies } from 'next/headers';

import { secureCookies } from '@/core/auth/provider';
import { AppError } from '@/core/errors';
import { isLocale, LOCALE_COOKIE } from '@/core/i18n';
import { sha256 } from '@/core/ids';
import { rateLimit } from '@/core/ratelimit';
import { GUEST_COOKIE, GUEST_HOURS, joinIfLive, newDevice, resolveGuest } from '@/pipeline/guest';
import { assertSameOrigin, dispatchAfterResponse, errorResponse, json, metaOf, readInput } from '../../../_lib/http';
import { checkGuestFlag, guestOps, type AnyGuestOp } from '../../../_ops/guest';

type Params = { params: Promise<{ token: string; op: string }> };

async function handle(req: NextRequest, { params }: Params, kind: 'query' | 'command'): Promise<Response> {
  const meta = metaOf(req);
  const p = await params;
  try {
    const op = (guestOps as Record<string, AnyGuestOp>)[p.op];
    if (!op || op.kind !== kind) throw new AppError('NOT_FOUND', 'Unknown operation');
    if (kind === 'command') assertSameOrigin(req);
    const jar = await cookies();
    let device = jar.get(GUEST_COOKIE)?.value;
    if (!device || device.length < 20) {
      if (kind === 'command') throw new AppError('UNAUTHENTICATED', 'Reload the page');
      device = newDevice();
      jar.set(GUEST_COOKIE, device, { httpOnly: true, secure: secureCookies(), sameSite: 'lax', path: '/', maxAge: GUEST_HOURS * 3600 });
    }
    const raw = jar.get(LOCALE_COOKIE)?.value;
    const locale = isLocale(raw) ? raw : 'en';
    if (kind === 'command') await rateLimit('guestReadPerDevice', meta.ipHash ?? 'x');
    else await rateLimit('guestQueryPerDevice', sha256(device).slice(0, 24));
    const scope = await joinIfLive(await resolveGuest(p.token, device, meta), locale);
    await checkGuestFlag(scope, op);
    const data = await op.run(scope, await readInput(req, op.input), locale);
    if (kind === 'command') {
      dispatchAfterResponse();
      return json({ data });
    }
    // Compact polling: unchanged state costs the phone almost nothing (§3.8).
    const body = JSON.stringify({ data });
    const etag = `"${sha256(body).slice(0, 27)}"`;
    const headers = { etag, 'cache-control': 'private, no-cache', 'content-type': 'application/json; charset=utf-8' };
    if (req.headers.get('if-none-match') === etag) return new Response(null, { status: 304, headers });
    return new Response(body, { headers });
  } catch (e) {
    return errorResponse(e, meta, { op: `guest.${p.op}` });
  }
}

export const GET = (req: NextRequest, c: Params) => handle(req, c, 'query');
export const POST = (req: NextRequest, c: Params) => handle(req, c, 'command');
