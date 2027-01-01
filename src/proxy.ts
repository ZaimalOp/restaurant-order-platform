import { NextResponse, type NextRequest } from 'next/server';

/**
 * Content-Security-Policy (§17 item 6, D-19). App, guest and staff pages are rendered per request and get a
 * nonce. Marketing pages are static, where a nonce cannot exist, so they get a static policy.
 */
const STATIC_PAGES = /^\/(?:ur)?(?:\/(?:privacy|terms|credits))?\/?$|^\/(?:privacy|terms|credits)\/?$/;

export function proxy(req: NextRequest): NextResponse {
  const path = req.nextUrl.pathname;
  const dev = process.env.NODE_ENV === 'development';
  const supabase = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseHost = supabase ? new URL(supabase).host : null;
  const isStatic = STATIC_PAGES.test(path);
  const nonce = isStatic ? null : btoa(crypto.randomUUID());
  // Only our own pages may frame pages: the demo console its panes, the Design page its preview (D-92).
  const framable = path.startsWith('/demo/pane/') || /^\/app\/[^/]+\/admin\/look$/.test(path);
  // A page reached by a link keeps the rules of the page the visit began on, so every office page may hold the preview.
  const frames = path.startsWith('/demo') || path.startsWith('/app/');

  const csp = [
    "default-src 'self'",
    `script-src 'self' ${nonce ? `'nonce-${nonce}' 'strict-dynamic'` : "'unsafe-inline'"}${dev ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob:${supabaseHost ? ` https://${supabaseHost}` : ''}`,
    "font-src 'self'",
    `connect-src 'self'${supabaseHost ? ` https://${supabaseHost} wss://${supabaseHost}` : ''}${dev ? ' ws:' : ''}`,
    "media-src 'self' blob:",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    `frame-src ${frames ? "'self'" : "'none'"}`,
    `frame-ancestors ${framable ? "'self'" : "'none'"}`,
  ].join('; ');

  const headers = new Headers(req.headers);
  if (nonce) {
    headers.set('x-nonce', nonce);
    headers.set('content-security-policy', csp);
  }
  const res = NextResponse.next({ request: { headers } });
  res.headers.set('Content-Security-Policy', csp);
  res.headers.set('X-Frame-Options', framable ? 'SAMEORIGIN' : 'DENY');
  // The microphone is for the guest voice assistant only (M15); everything else is off.
  res.headers.set('Permissions-Policy', `camera=(), geolocation=(), payment=(), usb=(), microphone=${path.startsWith('/t/') ? '(self)' : '()'}, screen-wake-lock=(self), fullscreen=(self)`);
  return res;
}

export const config = {
  matcher: [{ source: '/((?!api/|_next/static|_next/image|favicon|icon|apple-icon|manifest|sw.js|sounds/|images/).*)', missing: [{ type: 'header', key: 'next-router-prefetch' }] }],
};
