import { NextRequest } from 'next/server';

import { handleProviderWebhook } from '@/pipeline/billing';
import { dispatchAfterResponse, errorResponse, json, metaOf } from '../../_lib/http';

/**
 * Signature-checked, processed once. Never trusts anything but the signed body (§15.3). Some providers
 * (Easypaisa) put their notification in the query string and may use GET (D-61); that is read the same way.
 */
async function handle(req: NextRequest, provider: string): Promise<Response> {
  const meta = metaOf(req);
  try {
    const body = req.method === 'POST' ? (await req.text()).slice(0, 100_000) : '';
    const raw = body.trim() ? body : req.nextUrl.searchParams.toString();
    const result = await handleProviderWebhook(provider, req.headers, raw);
    dispatchAfterResponse();
    return json({ data: { result } });
  } catch (e) {
    return errorResponse(e, meta, { provider });
  }
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ provider: string }> }): Promise<Response> {
  return handle(req, (await params).provider);
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ provider: string }> }): Promise<Response> {
  return handle(req, (await params).provider);
}
