'use client';

import {
  dehydrate,
  hydrate,
  QueryClient,
  QueryClientProvider,
  useMutation,
  useQuery,
  useQueryClient,
  type UseQueryOptions,
} from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';

import { enqueue, flush, OFFLINE_READS, onQueueChange, QUEUEABLE, queuedFor, type SendResult } from './offline';

/** What JSON does to server values. */
export type Json<T> = T extends Date
  ? string
  : T extends (infer U)[]
    ? Json<U>[]
    : T extends object
      ? { [K in keyof T]: Json<T[K]> }
      : T;

export class ApiError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
    readonly details?: Record<string, unknown>,
  ) {
    super(code);
  }
}

export interface Transport {
  /** Base path ending before the operation name. */
  base: string;
  /** Demo panes pass a token here instead of relying on cookies (D-20). */
  headers?: Record<string, string>;
}

export async function callApi<T>(
  t: Transport,
  op: string,
  kind: 'query' | 'command',
  input: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const url =
    kind === 'query'
      ? `${t.base}/${op}${input === undefined ? '' : `?i=${encodeURIComponent(JSON.stringify(input))}`}`
      : `${t.base}/${op}`;
  let res: Response;
  try {
    res = await fetch(url, {
      method: kind === 'query' ? 'GET' : 'POST',
      headers: { ...(kind === 'command' ? { 'content-type': 'application/json' } : {}), ...t.headers },
      body: kind === 'command' ? JSON.stringify(input ?? {}) : undefined,
      credentials: 'same-origin',
      cache: 'no-store',
      signal,
    });
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e;
    throw new ApiError('NETWORK', 0);
  }
  const body = (await res.json().catch(() => null)) as {
    data?: T;
    error?: { code: string; details?: Record<string, unknown> };
  } | null;
  if (!res.ok || !body || body.error)
    throw new ApiError(body?.error?.code ?? 'INTERNAL', res.status, body?.error?.details);
  return body.data as T;
}

// ── Staff operations, typed from the server registry ────────────────────────
import type { StaffInput, StaffOpName, StaffOutput } from './types';

interface StaffApi {
  org: string;
  branch: string;
  transport: Transport;
  /** True inside a demo pane: no Supabase session, so screens poll. */
  pane: boolean;
}
const Ctx = createContext<StaffApi | null>(null);

export function makeQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 1000,
        refetchOnWindowFocus: true,
        refetchOnReconnect: true,
        retry: (n, e) => !(e instanceof ApiError && e.status >= 400 && e.status < 500) && n < 2,
      },
      // An action runs even when the browser says it is offline: it then fails at once and, if safe, waits on the
      // device (D-72). Paused in memory instead, it would spin and be lost on a reload.
      mutations: { networkMode: 'always' },
    },
  });
}

/** Where a screen's last data is kept on this device (D-72): per restaurant and branch. */
const cacheKey = (org: string, branch: string) => `qrs.offline.cache.${org}/${branch}`;

export function StaffApiProvider({
  org,
  branch,
  paneToken,
  children,
}: {
  org: string;
  branch: string;
  paneToken?: string;
  children: ReactNode;
}) {
  const [client] = useState(makeQueryClient);
  const api = useMemo<StaffApi>(
    () => ({
      org,
      branch,
      pane: Boolean(paneToken),
      transport: {
        base: `/api/staff/${org}/${branch}`,
        headers: paneToken ? { 'x-pane-token': paneToken } : undefined,
      },
    }),
    [org, branch, paneToken],
  );
  useOfflineSupport(client, api);
  return (
    <Ctx.Provider value={api}>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    </Ctx.Provider>
  );
}

/** Keeps the screens' last data on the device and sends waiting actions when the connection comes back (D-72). */
function useOfflineSupport(client: QueryClient, api: StaffApi) {
  useEffect(() => {
    if (api.pane) return;
    // What the screens showed last comes back after the first render (never during it: the server's HTML has
    // none of it). Anything fresher already loaded wins, since older saved answers never replace newer ones.
    try {
      const saved = localStorage.getItem(cacheKey(api.org, api.branch));
      if (saved) hydrate(client, JSON.parse(saved));
    } catch {
      // Nothing kept, or unreadable: start empty.
    }
    let timer: ReturnType<typeof setTimeout> | null = null;
    const save = () => {
      timer = null;
      try {
        const state = dehydrate(client, {
          shouldDehydrateQuery: (q) => q.state.status === 'success' && OFFLINE_READS.has(String(q.queryKey[0])),
        });
        localStorage.setItem(cacheKey(api.org, api.branch), JSON.stringify(state));
      } catch {
        // Storage full or blocked: the screen still works online.
      }
    };
    const unsubscribe = client.getQueryCache().subscribe(() => {
      if (!timer) timer = setTimeout(save, 2000);
    });
    let sending = false;
    const send = async () => {
      if (sending || !queuedFor(api.transport.base).length || (typeof navigator !== 'undefined' && !navigator.onLine))
        return;
      sending = true;
      try {
        const r = await flush(api.transport.base, async (op, input): Promise<SendResult> => {
          try {
            await callApi(api.transport, op, 'command', input);
            return 'sent';
          } catch (e) {
            if (e instanceof ApiError && (e.code === 'NETWORK' || e.status >= 500)) return 'offline';
            return 'refused';
          }
        });
        if (r.sent || r.refused) await client.invalidateQueries();
      } finally {
        sending = false;
      }
    };
    window.addEventListener('online', send);
    const every = setInterval(send, 10_000);
    void send();
    return () => {
      unsubscribe();
      if (timer) clearTimeout(timer);
      window.removeEventListener('online', send);
      clearInterval(every);
    };
  }, [client, api]);
}

/** How many actions are waiting on this device for the connection to come back. */
export function useQueuedCount(): number {
  const api = useStaffApi();
  return useSyncExternalStore(
    onQueueChange,
    () => queuedFor(api.transport.base).length,
    () => 0,
  );
}

export function useStaffApi(): StaffApi {
  const c = useContext(Ctx);
  if (!c) throw new Error('StaffApiProvider is missing');
  return c;
}

/** Query keys start with the operation name, so a realtime topic can invalidate by prefix. */
export function useStaffQuery<K extends StaffOpName>(
  op: K,
  input?: StaffInput<K>,
  opts: Omit<UseQueryOptions<Json<StaffOutput<K>>, ApiError>, 'queryKey' | 'queryFn'> = {},
) {
  const api = useStaffApi();
  return useQuery<Json<StaffOutput<K>>, ApiError>({
    queryKey: [op, api.org, api.branch, input ?? null],
    queryFn: ({ signal }) => callApi(api.transport, op, 'query', input, signal),
    ...opts,
  });
}

export function useStaffCommand<K extends StaffOpName>(
  op: K,
  opts: { invalidate?: StaffOpName[]; onDone?: (out: Json<StaffOutput<K>>) => void } = {},
) {
  const api = useStaffApi();
  const qc = useQueryClient();
  return useMutation<Json<StaffOutput<K>>, ApiError, StaffInput<K>>({
    mutationFn: async (input) => {
      try {
        return await callApi<Json<StaffOutput<K>>>(api.transport, op, 'command', input);
      } catch (e) {
        // No connection: a safe action waits on the device and is sent when the connection is back (D-72).
        if (e instanceof ApiError && e.code === 'NETWORK' && !api.pane && QUEUEABLE.has(op)) {
          enqueue(api.transport.base, op, input);
          throw new ApiError('QUEUED', 0);
        }
        throw e;
      }
    },
    onSuccess: (out) => opts.onDone?.(out),
    // A conflict means our picture is stale: refetch either way.
    onSettled: async () => {
      await Promise.all((opts.invalidate ?? []).map((k) => qc.invalidateQueries({ queryKey: [k] })));
    },
  });
}

/** Turns any failure into a sentence in the user's language. */
export function useErrorText(): (e: unknown) => string {
  const t = useTranslations('errors');
  return useCallback(
    (e: unknown) => {
      const code = e instanceof ApiError ? e.code : 'INTERNAL';
      return t.has(code) ? t(code) : t('INTERNAL');
    },
    [t],
  );
}
