import { NextRequest } from 'next/server';

import { env } from '@/core/env';
import { AppError } from '@/core/errors';
import { localStorage, MAX_UPLOAD_BYTES, verifyLocal } from '@/core/storage';
import { errorResponse, metaOf } from '../../_lib/http';

/** Local file storage only. With Supabase configured these routes answer 404 and the browser talks to storage directly. */
function assertLocal(): void {
  if (env().usesSupabase) throw new AppError('NOT_FOUND');
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ path: string[] }> }): Promise<Response> {
  const meta = metaOf(req);
  try {
    assertLocal();
    const [bucket, ...rest] = (await params).path;
    const p = rest.join('/');
    const headers: Record<string, string> = { 'x-content-type-options': 'nosniff' };
    if (bucket === 'menu') {
      const data = await localStorage.read('menu', p);
      return new Response(new Uint8Array(data), {
        headers: { ...headers, 'content-type': 'image/webp', 'cache-control': 'public, max-age=31536000, immutable' },
      });
    }
    if (bucket === 'private') {
      const q = req.nextUrl.searchParams;
      if (!verifyLocal('get', p, Number(q.get('exp')), q.get('sig') ?? '')) throw new AppError('NOT_FOUND');
      const data = await localStorage.read('private', p);
      return new Response(new Uint8Array(data), {
        headers: {
          ...headers,
          'content-type': p.endsWith('.png')
            ? 'image/png'
            : p.endsWith('.jpg')
              ? 'image/jpeg'
              : 'application/octet-stream',
          'cache-control': 'private, max-age=300',
        },
      });
    }
    throw new AppError('NOT_FOUND');
  } catch (e) {
    return errorResponse(e, meta, { route: 'files' });
  }
}

export async function PUT(req: NextRequest, { params }: { params: Promise<{ path: string[] }> }): Promise<Response> {
  const meta = metaOf(req);
  try {
    assertLocal();
    if ((await params).path[0] !== 'upload') throw new AppError('NOT_FOUND');
    const q = req.nextUrl.searchParams;
    const p = q.get('p') ?? '';
    if (!verifyLocal('put', p, Number(q.get('exp')), q.get('sig') ?? '')) throw new AppError('FORBIDDEN');
    const data = Buffer.from(await req.arrayBuffer());
    if (data.length === 0 || data.length > MAX_UPLOAD_BYTES) throw new AppError('UPLOAD_REJECTED');
    await localStorage.write('private', p, data, 'application/octet-stream');
    return Response.json({ ok: true });
  } catch (e) {
    return errorResponse(e, meta, { route: 'files' });
  }
}
