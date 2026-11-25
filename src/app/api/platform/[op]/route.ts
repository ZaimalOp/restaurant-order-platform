import { NextRequest } from 'next/server';
import type { z } from 'zod';

import { AppError } from '@/core/errors';
import { rateLimit } from '@/core/ratelimit';
import { assertSameOrigin, dispatchAfterResponse, errorResponse, json, metaOf, readInput } from '../../_lib/http';
import { assertSecondStep, platformUser } from '../../_lib/platform';
import { platformOps, type PlatformOp } from '../../_ops/platform';

export const maxDuration = 120;

async function handle(req: NextRequest, kind: 'query' | 'command', name: string): Promise<Response> {
  const meta = metaOf(req);
  try {
    const actor = await platformUser();
    const op = (platformOps as unknown as Record<string, PlatformOp<z.ZodType, unknown>>)[name];
    if (!op || op.kind !== kind) throw new AppError('NOT_FOUND', 'Unknown operation');
    if (!op.beforeMfa) await assertSecondStep(actor);
    if (op.admin && actor.role !== 'platform_admin') throw new AppError('FORBIDDEN');
    if (kind === 'command') {
      assertSameOrigin(req);
      await rateLimit('staffCommandPerUser', actor.userId);
    }
    const data = await op.run(actor, await readInput(req, op.input), meta);
    if (kind === 'command') dispatchAfterResponse();
    return json({ data });
  } catch (e) {
    return errorResponse(e, meta, { op: name, area: 'platform' });
  }
}

type Params = { params: Promise<{ op: string }> };
export const GET = async (req: NextRequest, c: Params) => handle(req, 'query', (await c.params).op);
export const POST = async (req: NextRequest, c: Params) => handle(req, 'command', (await c.params).op);
