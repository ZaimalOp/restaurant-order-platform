'use client';

/**
 * One place for browser errors. It sends only the message and the page path: no stack, no user data.
 * Set NEXT_PUBLIC_CLIENT_ERRORS=off to silence it.
 */
export function reportClientError(error: Error & { digest?: string }): void {
  if (process.env.NEXT_PUBLIC_CLIENT_ERRORS === 'off') return;
  try {
    const body = JSON.stringify({ message: String(error.message).slice(0, 300), digest: error.digest, path: window.location.pathname.replace(/\/t\/[^/]+/, '/t/…').replace(/\/r\/[^/]+/, '/r/…') });
    navigator.sendBeacon?.('/api/client-error', new Blob([body], { type: 'application/json' }));
  } catch {
    // Reporting must never cause a second error.
  }
}
