import { NextRequest } from 'next/server';

import { authorize } from '@/core/auth/authorize';
import { AppError } from '@/core/errors';
import { rateLimit } from '@/core/ratelimit';
import { requireBranch } from '@/core/tenant';
import { staffContext } from '@/pipeline/context';
import { assertSameOrigin, dispatchAfterResponse, errorResponse, json, metaOf, principalOf, readInput } from '../../../../_lib/http';
import { staffOps } from '../../../../_ops/staff';
import type { AnyStaffOp } from '../../../../_lib/op';

type Params = { params: Promise<{ org: string; branch: string; op: string }> };

/** `_` in the branch position means "the whole restaurant". */
async function handle(req: NextRequest, { params }: Params, kind: 'query' | 'command'): Promise<Response> {
  const meta = metaOf(req);
  const p = await params;
  try {
    const op = (staffOps as Record<string, AnyStaffOp>)[p.op];
    if (!op || op.kind !== kind) throw new AppError('NOT_FOUND', 'Unknown operation');
    const principal = await principalOf(req);
    if (kind === 'command') {
      if (!principal.pane) assertSameOrigin(req);
      await rateLimit('staffCommandPerUser', principal.userId);
    }
    const branchSlug = p.branch === '_' ? null : p.branch;
    if (op.scope === 'branch' && !branchSlug) throw new AppError('VALIDATION', 'This operation needs a branch');
    const ctx = await staffContext(principal, p.org, branchSlug, meta);
    await authorize(ctx, op.permission, { module: op.module, flag: op.flag, access: kind === 'command' ? 'write' : 'read' });
    const input = await readInput(req, op.input);
    const data = await op.run(op.scope === 'branch' ? requireBranch(ctx) : ctx, input);
    if (kind === 'command') dispatchAfterResponse();
    return json({ data });
  } catch (e) {
    return errorResponse(e, meta, { op: p.op, org: p.org, branch: p.branch });
  }
}

export const GET = (req: NextRequest, c: Params) => handle(req, c, 'query');
export const POST = (req: NextRequest, c: Params) => handle(req, c, 'command');
