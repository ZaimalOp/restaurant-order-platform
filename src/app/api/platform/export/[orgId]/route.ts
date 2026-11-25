import { NextRequest } from 'next/server';
import { z } from 'zod';

import { AppError } from '@/core/errors';
import { exportOrg } from '@/pipeline/platform';
import { errorResponse, metaOf } from '../../../_lib/http';
import { assertSecondStep, platformUser } from '../../../_lib/platform';

export const maxDuration = 300;

export async function GET(req: NextRequest, { params }: { params: Promise<{ orgId: string }> }): Promise<Response> {
  const meta = metaOf(req);
  try {
    const actor = await platformUser();
    await assertSecondStep(actor);
    if (actor.role !== 'platform_admin') throw new AppError('FORBIDDEN');
    const orgId = z.uuid().parse((await params).orgId);
    const stream = await exportOrg(actor, orgId);
    return new Response(stream, { headers: { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store', 'content-disposition': `attachment; filename="export-${orgId}-${new Date().toISOString().slice(0, 10)}.ndjson"` } });
  } catch (e) {
    return errorResponse(e, meta, { area: 'platform-export' });
  }
}
