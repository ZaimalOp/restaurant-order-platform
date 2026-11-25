import { NextRequest } from 'next/server';
import { z } from 'zod';

import { AppError } from '@/core/errors';
import { assertNotLimited, rateLimit } from '@/core/ratelimit';
import { seedDemo } from '@/pipeline/demo/seed';
import { simulateTick } from '@/pipeline/demo/simulate';
import { assertDemoUnlocked, unlockDemo } from '../../../_lib/demo';
import { assertSameOrigin, dispatchAfterResponse, errorResponse, json, metaOf, readInput } from '../../_lib/http';

export const maxDuration = 120;

/** Demo console actions. Everything here works on the demo restaurant and refuses any other (hard rule 11). */
export async function POST(req: NextRequest, { params }: { params: Promise<{ action: string }> }): Promise<Response> {
  const meta = metaOf(req);
  const { action } = await params;
  try {
    assertSameOrigin(req);
    if (action === 'unlock') {
      await assertNotLimited('demoCodePerIp', meta.ipHash ?? 'x');
      const { code } = await readInput(req, z.object({ code: z.string().max(80) }));
      if (!(await unlockDemo(code))) {
        await rateLimit('demoCodePerIp', meta.ipHash ?? 'x');
        throw new AppError('UNAUTHENTICATED', 'Wrong code');
      }
      return json({ data: { ok: true } });
    }
    await assertDemoUnlocked();
    if (action === 'simulate') {
      const out = await simulateTick(meta);
      dispatchAfterResponse();
      return json({ data: out });
    }
    if (action === 'reset') {
      await rateLimit('demoResetPerIp', meta.ipHash ?? 'x');
      await seedDemo();
      return json({ data: { ok: true } });
    }
    throw new AppError('NOT_FOUND');
  } catch (e) {
    return errorResponse(e, meta, { area: 'demo', action });
  }
}
