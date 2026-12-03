/**
 * Staff screens without internet (D-72). Safe in the browser.
 *
 * Only actions that are safe to send twice are kept on the device when the connection drops: kitchen steps,
 * served, tasks and requests (each a guarded status change on the server), staff orders and payments (each with an
 * idempotency key). Money decisions that need a person to look at the result (issue, void, discount, refund) are
 * never queued. When the connection is back, the queue is sent in order; an action the server refuses because it
 * was already done, or no longer applies, is dropped and counted, never retried forever.
 */
export const QUEUEABLE = new Set([
  'kitchen.ticket',
  'kitchen.itemReady',
  'kitchen.printed',
  'task.accept',
  'task.complete',
  'request.set',
  'order.pickedUp',
  'order.served',
  'order.create',
  'visit.guests',
  'payment.record',
]);

/** What a screen showed last, kept on the device so it still opens without internet. */
export const OFFLINE_READS = new Set([
  'me.branch',
  'kitchen.board',
  'waiter.home',
  'cashier.board',
  'floor.view',
  'visit.detail',
  'menu.current',
]);

export interface Queued {
  id: string;
  base: string;
  op: string;
  input: unknown;
  at: number;
}

const KEY = 'qrs.offline.queue';
const listeners = new Set<() => void>();

function read(): Queued[] {
  try {
    const raw = globalThis.localStorage?.getItem(KEY);
    return raw ? (JSON.parse(raw) as Queued[]) : [];
  } catch {
    return [];
  }
}
function write(q: Queued[]): void {
  try {
    globalThis.localStorage?.setItem(KEY, JSON.stringify(q));
  } catch {
    // A full or blocked storage means the action is not kept: the screen already said it was not sent.
  }
  for (const l of listeners) l();
}

export const queuedFor = (base: string): Queued[] => read().filter((q) => q.base === base);
export function onQueueChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Keeps one action for later. The same action pressed twice while offline is kept once. */
export function enqueue(base: string, op: string, input: unknown, now = Date.now()): void {
  const q = read();
  const same = JSON.stringify([base, op, input]);
  if (q.some((x) => JSON.stringify([x.base, x.op, x.input]) === same)) return;
  q.push({ id: `${now}-${Math.random().toString(36).slice(2, 8)}`, base, op, input, at: now });
  write(q);
}

export type SendResult = 'sent' | 'refused' | 'offline';

/**
 * Sends what is waiting, oldest first. Stops at the first network failure (still offline) and keeps the rest;
 * a refusal (4xx: already done, no longer allowed) is dropped.
 */
export async function flush(
  base: string,
  send: (op: string, input: unknown) => Promise<SendResult>,
): Promise<{ sent: number; refused: number; left: number }> {
  let sent = 0;
  let refused = 0;
  for (const item of queuedFor(base)) {
    const r = await send(item.op, item.input);
    if (r === 'offline') break;
    if (r === 'sent') sent++;
    else refused++;
    write(read().filter((x) => x.id !== item.id));
  }
  return { sent, refused, left: queuedFor(base).length };
}

/** On log-out the device forgets everything it kept for the last person. */
export function forgetOffline(): void {
  try {
    for (const k of Object.keys(globalThis.localStorage ?? {}))
      if (k.startsWith('qrs.offline.')) globalThis.localStorage.removeItem(k);
  } catch {
    // Nothing kept.
  }
  // The staff pages the service worker kept for this person go too.
  void globalThis.caches?.delete('qrs-pages-v1').catch(() => {});
  for (const l of listeners) l();
}
