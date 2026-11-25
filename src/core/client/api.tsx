'use client';

import { QueryClient, QueryClientProvider, useMutation, useQuery, useQueryClient, type UseQueryOptions } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

/** What JSON does to server values. */
export type Json<T> = T extends Date ? string : T extends (infer U)[] ? Json<U>[] : T extends object ? { [K in keyof T]: Json<T[K]> } : T;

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

export async function callApi<T>(t: Transport, op: string, kind: 'query' | 'command', input: unknown, signal?: AbortSignal): Promise<T> {
  const url = kind === 'query' ? `${t.base}/${op}${input === undefined ? '' : `?i=${encodeURIComponent(JSON.stringify(input))}`}` : `${t.base}/${op}`;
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
  const body = (await res.json().catch(() => null)) as { data?: T; error?: { code: string; details?: Record<string, unknown> } } | null;
  if (!res.ok || !body || body.error) throw new ApiError(body?.error?.code ?? 'INTERNAL', res.status, body?.error?.details);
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
    },
  });
}

export function StaffApiProvider({ org, branch, paneToken, children }: { org: string; branch: string; paneToken?: string; children: ReactNode }) {
  const [client] = useState(makeQueryClient);
  const api = useMemo<StaffApi>(
    () => ({ org, branch, pane: Boolean(paneToken), transport: { base: `/api/staff/${org}/${branch}`, headers: paneToken ? { 'x-pane-token': paneToken } : undefined } }),
    [org, branch, paneToken],
  );
  return (
    <Ctx.Provider value={api}>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    </Ctx.Provider>
  );
}

export function useStaffApi(): StaffApi {
  const c = useContext(Ctx);
  if (!c) throw new Error('StaffApiProvider is missing');
  return c;
}

/** Query keys start with the operation name, so a realtime topic can invalidate by prefix. */
export function useStaffQuery<K extends StaffOpName>(op: K, input?: StaffInput<K>, opts: Omit<UseQueryOptions<Json<StaffOutput<K>>, ApiError>, 'queryKey' | 'queryFn'> = {}) {
  const api = useStaffApi();
  return useQuery<Json<StaffOutput<K>>, ApiError>({
    queryKey: [op, api.org, api.branch, input ?? null],
    queryFn: ({ signal }) => callApi(api.transport, op, 'query', input, signal),
    ...opts,
  });
}

export function useStaffCommand<K extends StaffOpName>(op: K, opts: { invalidate?: StaffOpName[]; onDone?: (out: Json<StaffOutput<K>>) => void } = {}) {
  const api = useStaffApi();
  const qc = useQueryClient();
  return useMutation<Json<StaffOutput<K>>, ApiError, StaffInput<K>>({
    mutationFn: (input) => callApi(api.transport, op, 'command', input),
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
