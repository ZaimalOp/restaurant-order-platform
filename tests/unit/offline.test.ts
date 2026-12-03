import { beforeEach, describe, expect, it } from 'vitest';

import { enqueue, flush, forgetOffline, QUEUEABLE, queuedFor } from '@/core/client/offline';

/** A small stand-in for the browser's localStorage. */
beforeEach(() => {
  const m = new Map<string, string>();
  (globalThis as unknown as { localStorage: Storage }).localStorage = {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    clear: () => m.clear(),
    key: (i: number) => [...m.keys()][i] ?? null,
    get length() {
      return m.size;
    },
    ...Object.fromEntries([]),
  } as Storage;
  Object.defineProperty(globalThis.localStorage, 'qrs.offline.queue', {
    enumerable: true,
    get: () => m.get('qrs.offline.queue'),
  });
});

describe('actions kept on the device without internet (D-72)', () => {
  it('queues only safe actions; the same press twice is kept once; other branches are separate', () => {
    expect(QUEUEABLE.has('kitchen.ticket')).toBe(true);
    expect(QUEUEABLE.has('payment.record')).toBe(true);
    for (const risky of ['bill.void', 'bill.discount', 'payment.refund', 'bill.issue'])
      expect(QUEUEABLE.has(risky)).toBe(false);
    enqueue('/api/staff/a/one', 'kitchen.ticket', { id: 't1', action: 'acknowledge' }, 1);
    enqueue('/api/staff/a/one', 'kitchen.ticket', { id: 't1', action: 'acknowledge' }, 2);
    enqueue('/api/staff/a/two', 'order.served', { orderId: 'o1' }, 3);
    expect(queuedFor('/api/staff/a/one')).toHaveLength(1);
    expect(queuedFor('/api/staff/a/two')).toHaveLength(1);
  });

  it('sends oldest first, stops while still offline, and drops what the server refuses', async () => {
    const base = '/api/staff/a/one';
    enqueue(base, 'kitchen.ticket', { id: 't1', action: 'acknowledge' }, 1);
    enqueue(base, 'kitchen.ticket', { id: 't2', action: 'acknowledge' }, 2);
    enqueue(base, 'order.served', { orderId: 'o1' }, 3);
    const seen: string[] = [];
    let r = await flush(base, async (op, input) => {
      seen.push((input as { id?: string }).id ?? op);
      return 'offline';
    });
    expect(r).toEqual({ sent: 0, refused: 0, left: 3 });
    r = await flush(base, async (op, input) => ((input as { id?: string }).id === 't2' ? 'refused' : 'sent'));
    expect(r).toEqual({ sent: 2, refused: 1, left: 0 });
    expect(seen).toEqual(['t1']);
  });

  it('log-out forgets everything kept for the last person', () => {
    enqueue('/api/staff/a/one', 'order.served', { orderId: 'o1' });
    forgetOffline();
    expect(queuedFor('/api/staff/a/one')).toHaveLength(0);
  });
});
