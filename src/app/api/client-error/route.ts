import { z } from 'zod';

import { log } from '@/core/logging';
import { rateLimit } from '@/core/ratelimit';
import { assertSameOrigin, errorResponse, json, metaOf, readInput } from '../_lib/http';

const schema = z.object({ message: z.string().max(300), digest: z.string().max(80).optional(), path: z.string().max(200) });

/** Browser errors land in the server log, so a broken screen is noticed without anyone phoning. */
export async function POST(req: Request): Promise<Response> {
  const meta = metaOf(req);
  try {
    assertSameOrigin(req);
    await rateLimit('clientErrorPerIp', meta.ipHash ?? 'x');
    const e = await readInput(req, schema);
    log.warn('browser error', { request_id: meta.requestId, ...e });
    return json({ data: { ok: true } });
  } catch (e) {
    return errorResponse(e, meta, { area: 'client-error' });
  }
}
