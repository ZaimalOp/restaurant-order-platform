import { afterAll, afterEach, vi } from 'vitest';

// Route handlers read cookies through next/headers; tests provide a jar.
const jar = new Map<string, string>();
(globalThis as unknown as { __cookies: Map<string, string> }).__cookies = jar;
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (n: string) => (jar.has(n) ? { name: n, value: jar.get(n)! } : undefined),
    getAll: () => [...jar].map(([name, value]) => ({ name, value })),
    set: (n: string, v: string) => void jar.set(n, v),
    delete: (n: string) => void jar.delete(n),
  }),
  headers: async () => new Headers(),
}));

const { clock } = await import('@/core/time');
const { closeDb } = await import('@/core/db');
await import('@/bootstrap');

afterEach(() => {
  clock.set(undefined);
  jar.clear();
});
afterAll(async () => {
  await closeDb();
});
