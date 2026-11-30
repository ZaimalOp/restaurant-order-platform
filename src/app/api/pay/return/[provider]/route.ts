import { NextRequest, NextResponse } from 'next/server';

import { paymentReturnPath } from '@/pipeline/billing';
import { errorResponse, metaOf } from '../../../_lib/http';

/** The provider sends the guest back here, by GET or POST. Nothing in the request is trusted (D-61, rule 7). */
async function handle(req: NextRequest, provider: string): Promise<Response> {
  const fields: Record<string, string> = Object.fromEntries(req.nextUrl.searchParams);
  if (req.method === 'POST') {
    const raw = (await req.text()).slice(0, 20_000);
    try {
      Object.assign(fields, raw.trim().startsWith('{') ? (JSON.parse(raw) as Record<string, string>) : Object.fromEntries(new URLSearchParams(raw)));
    } catch {
      // unreadable body: fall back to the query string
    }
  }
  const path = await paymentReturnPath(provider, fields);
  return NextResponse.redirect(new URL(path, req.nextUrl.origin), 303);
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ provider: string }> }): Promise<Response> {
  try {
    return await handle(req, (await params).provider);
  } catch (e) {
    return errorResponse(e, metaOf(req), {});
  }
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ provider: string }> }): Promise<Response> {
  try {
    return await handle(req, (await params).provider);
  } catch (e) {
    return errorResponse(e, metaOf(req), {});
  }
}
