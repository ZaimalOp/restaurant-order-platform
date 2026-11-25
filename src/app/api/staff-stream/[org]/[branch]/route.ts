import { NextRequest } from 'next/server';

import { authorize } from '@/core/auth/authorize';
import { signalsSince } from '@/core/realtime';
import { staffContext } from '@/pipeline/context';
import { errorResponse, metaOf, principalOf } from '../../../_lib/http';

export const dynamic = 'force-dynamic';

/** Live signals without Supabase Realtime: server-sent events carrying topic names only. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ org: string; branch: string }> }): Promise<Response> {
  const meta = metaOf(req);
  const p = await params;
  try {
    const ctx = await staffContext(await principalOf(req), p.org, p.branch, meta);
    await authorize(ctx, null, { access: 'read' });
    const enc = new TextEncoder();
    let timer: ReturnType<typeof setTimeout> | undefined;
    // A signal committed late can carry an earlier time, so look back a little and skip ids already sent.
    const seen = new Set<string>();
    const opened = Date.now();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        let beats = 0;
        const stop = () => {
          if (timer) clearTimeout(timer);
          try {
            controller.close();
          } catch {
            // already closed by the browser
          }
        };
        req.signal.addEventListener('abort', stop);
        controller.enqueue(enc.encode('retry: 2000\n\n'));
        const tick = async () => {
          if (req.signal.aborted) return;
          try {
            const rows = (await signalsSince(ctx, new Date(Math.max(opened - 1000, Date.now() - 10_000)))).filter((r) => !seen.has(r.id));
            rows.forEach((r) => seen.add(r.id));
            if (seen.size > 2000) seen.clear();
            for (const topic of new Set(rows.map((r) => r.topic))) controller.enqueue(enc.encode(`data: ${topic}\n\n`));
            if (++beats % 20 === 0) controller.enqueue(enc.encode(': keep-alive\n\n'));
            // Access is re-checked every few minutes by ending the stream; the browser reconnects.
            if (beats > 400) return stop();
          } catch {
            return stop();
          }
          timer = setTimeout(tick, 700);
        };
        void tick();
      },
      cancel() {
        if (timer) clearTimeout(timer);
      },
    });
    return new Response(stream, { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store, no-transform', 'x-accel-buffering': 'no' } });
  } catch (e) {
    return errorResponse(e, meta, { org: p.org, branch: p.branch });
  }
}
