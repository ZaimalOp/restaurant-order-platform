'use client';

import { useQueryClient } from '@tanstack/react-query';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

import { useStaffApi } from './api';
import type { StaffOpName } from './types';

/** Connection state shown on every staff screen (§11.1). */
export type Link = 'live' | 'reconnecting' | 'polling';
const LinkCtx = createContext<{ link: Link; staleSince: number | null }>({ link: 'reconnecting', staleSince: null });
export const useLink = () => useContext(LinkCtx);

/** Which queries each signal topic refreshes. */
export const TOPIC_QUERIES: Record<string, StaffOpName[]> = {
  orders: ['kitchen.board', 'waiter.home', 'cashier.board', 'visit.detail', 'floor.view', 'reports.today'],
  kitchen: ['kitchen.board', 'waiter.home', 'floor.view', 'visit.detail'],
  service: ['waiter.home', 'floor.view', 'cashier.board'],
  bills: ['cashier.board', 'visit.detail', 'floor.view', 'waiter.home', 'reports.today'],
  payments: ['cashier.board', 'visit.detail', 'floor.view'],
  tables: ['waiter.home', 'cashier.board', 'floor.view', 'visit.detail', 'tables.list'],
  menu: ['menu.availability', 'menu.current'],
  config: ['me.branch'],
};

const POLL_MS = 5000;

/**
 * Signals are hints: on each one the matching queries are refetched from the server.
 * Order of preference: Supabase Realtime, then server-sent events, then polling every 5 s.
 */
export function RealtimeProvider({ children, supabase }: { children: ReactNode; supabase?: { url: string; key: string } }) {
  const qc = useQueryClient();
  const api = useStaffApi();
  const [link, setLink] = useState<Link>('reconnecting');
  const [staleSince, setStale] = useState<number | null>(null);
  const linkRef = useRef<Link>('reconnecting');

  useEffect(() => {
    let closed = false;
    const refreshAll = () => void qc.invalidateQueries();
    const onTopic = (topic: string) => {
      for (const op of TOPIC_QUERIES[topic] ?? []) void qc.invalidateQueries({ queryKey: [op] });
    };
    const set = (next: Link) => {
      if (closed) return;
      const was = linkRef.current;
      linkRef.current = next;
      setLink(next);
      if (next === 'live') {
        setStale(null);
        if (was !== 'live') refreshAll(); // reconnect: refetch everything
      } else if (was === 'live') setStale(Date.now());
    };

    // Polling always exists; it only does work while the live link is down.
    const poll = setInterval(() => {
      if (document.visibilityState === 'visible' && linkRef.current !== 'live') refreshAll();
    }, POLL_MS);
    const onFocus = () => document.visibilityState === 'visible' && refreshAll();
    document.addEventListener('visibilitychange', onFocus);

    let stop = () => {};
    // Whole-restaurant pages (`_`) are not live; they refetch on focus.
    if (api.branch === '_') {
      linkRef.current = 'live';
    } else if (supabase && !api.pane) {
      void import('@supabase/supabase-js').then(async ({ createClient }) => {
        if (closed) return;
        const me = (await qc.fetchQuery({ queryKey: ['me.branch', api.org, api.branch, null], queryFn: () => fetch(`/api/staff/${api.org}/${api.branch}/me.branch`).then((r) => r.json()).then((b) => b.data) })) as { branch: { id: string } };
        // The session cookies are HttpOnly; the server hands over only a short-lived access token for this link.
        const access = async () => {
          const r = await fetch(`/api/staff/${api.org}/${api.branch}/me.realtime`).then((x) => x.json()).catch(() => null);
          return (r?.data?.access ?? null) as { token: string; expiresAt: number } | null;
        };
        const first = await access();
        if (closed || !first) return set('polling');
        const client = createClient(supabase.url, supabase.key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
        await client.realtime.setAuth(first.token);
        // A fresh token a minute before this one runs out, for as long as the screen is open.
        let renew: ReturnType<typeof setTimeout> | undefined;
        const schedule = (expiresAt: number) => {
          renew = setTimeout(async () => {
            const next = await access();
            if (closed || !next) return;
            await client.realtime.setAuth(next.token);
            schedule(next.expiresAt);
          }, Math.max(30_000, expiresAt - Date.now() - 60_000));
        };
        schedule(first.expiresAt);
        const channel = client
          .channel(`branch-${me.branch.id}`)
          .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'realtime_signals', filter: `branch_id=eq.${me.branch.id}` }, (p) => onTopic(String((p.new as { topic?: string }).topic)))
          .subscribe((status) => set(status === 'SUBSCRIBED' ? 'live' : status === 'CLOSED' ? 'polling' : 'reconnecting'));
        stop = () => {
          clearTimeout(renew);
          void client.removeChannel(channel);
        };
      });
    } else if (!api.pane) {
      let es: EventSource | undefined;
      let retry: ReturnType<typeof setTimeout>;
      let failures = 0;
      const open = () => {
        es = new EventSource(`/api/staff-stream/${api.org}/${api.branch}`);
        es.onopen = () => {
          failures = 0;
          set('live');
        };
        es.onmessage = (m) => onTopic(m.data);
        es.onerror = () => {
          es?.close();
          failures++;
          set(failures > 2 ? 'polling' : 'reconnecting');
          if (!closed) retry = setTimeout(open, Math.min(15_000, 1000 * 2 ** failures));
        };
      };
      open();
      stop = () => {
        clearTimeout(retry);
        es?.close();
      };
    } else {
      // A demo pane has no session cookie, so it reads the same stream with its own header.
      const abort = new AbortController();
      let retry: ReturnType<typeof setTimeout>;
      let failures = 0;
      const open = async () => {
        try {
          const res = await fetch(`/api/staff-stream/${api.org}/${api.branch}`, { headers: api.transport.headers, signal: abort.signal, cache: 'no-store' });
          if (!res.ok || !res.body) throw new Error(String(res.status));
          failures = 0;
          set('live');
          const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
          let rest = '';
          for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            const lines = (rest + value).split('\n');
            rest = lines.pop() ?? '';
            for (const l of lines) if (l.startsWith('data: ')) onTopic(l.slice(6).trim());
          }
        } catch {
          failures++;
        }
        if (closed) return;
        set(failures > 2 ? 'polling' : 'reconnecting');
        retry = setTimeout(() => void open(), Math.min(15_000, 1000 * 2 ** failures));
      };
      void open();
      stop = () => {
        clearTimeout(retry);
        abort.abort();
      };
    }
    return () => {
      closed = true;
      stop();
      clearInterval(poll);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [api.org, api.branch, api.pane, api.transport, qc, supabase]);

  return <LinkCtx.Provider value={{ link, staleSince }}>{children}</LinkCtx.Provider>;
}
