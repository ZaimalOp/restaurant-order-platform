'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import type { Json } from '@/core/client/api';
import type { GuestMenu, GuestState } from '@/pipeline/guest';

export type State = Json<GuestState>;
export type Menu = Json<GuestMenu>;

export class GuestError extends Error {
  constructor(
    readonly code: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(code);
  }
}

async function parse<T>(res: Response): Promise<T> {
  const body = (await res.json().catch(() => null)) as { data?: T; error?: { code: string; details?: Record<string, unknown> } } | null;
  if (!res.ok || !body || body.error) throw new GuestError(body?.error?.code ?? 'INTERNAL', body?.error?.details);
  return body.data as T;
}

export async function guestCommand<T>(token: string, op: string, input: unknown = {}): Promise<T> {
  if (token === PREVIEW_TOKEN) throw new GuestError('PREVIEW');
  let res: Response;
  try {
    res = await fetch(`/api/guest/${token}/${op}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) });
  } catch {
    throw new GuestError('NETWORK');
  }
  return parse<T>(res);
}

/** The Design page's preview of this app (D-92): nothing is asked from the server and nothing can be sent. */
export const PREVIEW_TOKEN = 'look-preview';

const ACTIVE = new Set(['PENDING_APPROVAL', 'SUBMITTED', 'ACCEPTED', 'PREPARING', 'READY', 'PICKED_UP']);

/** Every 4 s while something is happening, every 15 s otherwise, paused while hidden, with ETags (§3.8). */
export function useGuestState(token: string, initial: State) {
  const [state, setState] = useState(initial);
  const [offline, setOffline] = useState(false);
  const etag = useRef<string | null>(null);
  const latest = useRef(initial);
  /** Starts the wait for the next look again. */
  const again = useRef(() => {});
  const preview = token === PREVIEW_TOKEN;

  const load = useCallback(async () => {
    if (preview) return;
    try {
      const res = await fetch(`/api/guest/${token}/state`, { headers: etag.current ? { 'if-none-match': etag.current } : {}, cache: 'no-store' });
      setOffline(false);
      if (res.status === 304) return;
      const next = await parse<State>(res);
      etag.current = res.headers.get('etag');
      latest.current = next;
      setState(next);
    } catch (e) {
      if (!(e instanceof GuestError)) setOffline(true);
    }
  }, [token, preview]);

  useEffect(() => {
    if (preview) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    const busy = () => {
      const s = latest.current;
      return s.orders.some((o) => ACTIVE.has(o.status)) || s.service.requests.some((r) => r.status === 'open' || r.status === 'acknowledged') || (s.bill !== null && s.bill.status !== 'PAID') || s.visit?.status === 'BILL_REQUESTED';
    };
    const next = () => {
      clearTimeout(timer);
      if (!stopped) timer = setTimeout(loop, busy() ? 4000 : 15_000);
    };
    const loop = async () => {
      if (stopped) return;
      if (document.visibilityState === 'visible') await load();
      next();
    };
    again.current = next;
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      clearTimeout(timer);
      void loop();
    };
    // The first call also sets this device's cookie.
    void loop();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onVisible);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onVisible);
    };
  }, [load, preview]);

  // After an order or a call something is happening: the quiet 15 s wait that was running must not delay the answer.
  const refresh = useCallback(async () => {
    await load();
    again.current();
  }, [load]);

  return { state: preview ? initial : state, refresh, offline };
}

/** The menu changes only when the restaurant publishes; then it is fetched again. */
export function useGuestMenu(token: string, initial: Menu | null, versionId: string | null) {
  const [menu, setMenu] = useState(initial);
  useEffect(() => {
    if (!versionId || menu?.versionId === versionId) return;
    let dead = false;
    void fetch(`/api/guest/${token}/menu`)
      .then((r) => parse<Menu | null>(r))
      .then((m) => !dead && setMenu(m))
      .catch(() => {});
    return () => {
      dead = true;
    };
  }, [token, versionId, menu?.versionId]);
  return menu;
}
