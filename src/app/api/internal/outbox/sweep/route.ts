import { NextRequest } from 'next/server';

import { env } from '@/core/env';
import { AppError } from '@/core/errors';
import { safeEqual } from '@/core/ids';
import { sweep } from '@/core/outbox/jobs';
import { errorResponse, json, metaOf } from '../../../_lib/http';

export const maxDuration = 60;

async function run(req: NextRequest): Promise<Response> {
  const meta = metaOf(req);
  try {
    if (!safeEqual(req.headers.get('authorization') ?? '', `Bearer ${env().CRON_SECRET}`)) throw new AppError('UNAUTHENTICATED');
    return json({ data: await sweep() });
  } catch (e) {
    return errorResponse(e, meta, { job: 'sweep' });
  }
}
export const GET = run;
export const POST = run;
