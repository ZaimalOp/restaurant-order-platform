'use client';

import { QueryClientProvider, useMutation, useQuery, useQueryClient, type UseQueryOptions } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';

import { callApi, makeQueryClient, type ApiError, type Json } from '@/core/client/api';
import type { PlatformInput, PlatformOpName, PlatformOutput } from '@/core/client/types';

const transport = { base: '/api/platform' };

export function PlatformProvider({ children }: { children: ReactNode }) {
  const [client] = useState(makeQueryClient);
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

export function usePlatformQuery<K extends PlatformOpName>(op: K, input?: PlatformInput<K>, opts: Omit<UseQueryOptions<Json<PlatformOutput<K>>, ApiError>, 'queryKey' | 'queryFn'> = {}) {
  return useQuery<Json<PlatformOutput<K>>, ApiError>({ queryKey: [op, input ?? null], queryFn: ({ signal }) => callApi(transport, op, 'query', input, signal), ...opts });
}

export function usePlatformCommand<K extends PlatformOpName>(op: K, invalidate: PlatformOpName[] = []) {
  const qc = useQueryClient();
  return useMutation<Json<PlatformOutput<K>>, ApiError, PlatformInput<K>>({
    mutationFn: (input) => callApi(transport, op, 'command', input),
    onSettled: async () => {
      await Promise.all(invalidate.map((k) => qc.invalidateQueries({ queryKey: [k] })));
    },
  });
}
