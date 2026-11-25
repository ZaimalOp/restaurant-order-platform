import { NextRequest } from 'next/server';

import { handleProviderWebhook } from '@/pipeline/billing';
import { dispatchAfterResponse, errorResponse, json, metaOf } from '../../_lib/http';

/** Signature-checked, processed once. Never trusts anything but the signed body (§15.3). */
export async function POST(req: NextRequest, { params }: { params: Promise<{ provider: string }> }): Promise<Response> {
  const meta = metaOf(req);
  const { provider } = await params;
  try {
    const raw = await req.text();
    const result = await handleProviderWebhook(provider, req.headers, raw.slice(0, 100_000));
    dispatchAfterResponse();
    return json({ data: { result } });
  } catch (e) {
    return errorResponse(e, meta, { provider });
  }
}
