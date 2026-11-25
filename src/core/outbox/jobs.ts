import 'server-only';
import { lt } from 'drizzle-orm';

import { db } from '../db';
import { outboxEvents, rateLimitCounters, realtimeSignals } from '../db/schema';
import { log } from '../logging';
import { takeSlot } from '../ratelimit';
import { clock } from '../time';
import { dispatchOutbox, releaseStuck } from './index';

export interface SweeperJob {
  name: string;
  /** Minimum time between runs, across all server instances. */
  everySeconds: number;
  run(): Promise<unknown>;
}

const jobs = new Map<string, SweeperJob>();
export function registerJob(j: SweeperJob): void {
  jobs.set(j.name, j);
}

/** One pass of the sweeper. A failing job is logged and never stops the others. */
export async function sweep(opts: { force?: boolean } = {}): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  const step = async (name: string, fn: () => Promise<unknown>) => {
    try {
      out[name] = await fn();
    } catch (e) {
      out[name] = 'error';
      log.error('sweeper job failed', { job: name, error: e });
    }
  };
  await step('release-stuck', () => releaseStuck());
  await step('outbox', async () => {
    const total = { done: 0, failed: 0, dead: 0 };
    for (let i = 0; i < 10; i++) {
      const r = await dispatchOutbox(50);
      total.done += r.done;
      total.failed += r.failed;
      total.dead += r.dead;
      if (r.done + r.failed + r.dead < 50) break;
    }
    return total;
  });
  for (const j of jobs.values()) {
    if (!opts.force && !(await takeSlot(`job:${j.name}`, j.everySeconds))) continue;
    await step(j.name, () => j.run());
  }
  return out;
}

const hoursAgo = (h: number) => new Date(clock.now().getTime() - h * 3_600_000);

registerJob({
  name: 'core-cleanup',
  everySeconds: 3600,
  async run() {
    const signals = await db().delete(realtimeSignals).where(lt(realtimeSignals.createdAt, hoursAgo(24))).returning({ id: realtimeSignals.id });
    await db().delete(rateLimitCounters).where(lt(rateLimitCounters.windowStart, hoursAgo(48)));
    // Finished events are kept a week for support, then removed.
    const done = await db().execute(`delete from outbox_events where status = 'done' and created_at < now() - interval '7 days'`);
    void outboxEvents;
    return { signals: signals.length, outbox: done.length };
  },
});
