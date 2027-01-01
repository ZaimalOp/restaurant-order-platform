import 'server-only';
import { sql } from 'drizzle-orm';

import { db } from '../db';
import { AppError } from '../errors';
import { clock } from '../time';

export interface Limit {
  limit: number;
  windowSeconds: number;
}

/** §17 item 4. One place to tune. */
export const LIMITS = {
  orderPerDevice: { limit: 6, windowSeconds: 60 },
  /** Stamp-card sign-ups: a person types their own number a few times at most (D-59). */
  loyaltyPerDevice: { limit: 5, windowSeconds: 600 },
  /** Wrong sign-up codes typed at one till (D-79): guessing gets nowhere. */
  offerCodePerBranch: { limit: 20, windowSeconds: 600 },
  offerSignupPerDevice: { limit: 3, windowSeconds: 3600 },
  orderPerTable: { limit: 20, windowSeconds: 60 },
  /** Typing a table code (D-90). Every try counts, right or wrong, so guessing four digits gets nowhere. */
  tableCodePerDevice: { limit: 6, windowSeconds: 600 },
  tableCodePerTable: { limit: 15, windowSeconds: 600 },
  guestReadPerDevice: { limit: 240, windowSeconds: 60 },
  /** Reads from one phone (its device cookie, not its address: a whole café shares one Wi-Fi). Polling is ~12 a minute. */
  guestQueryPerDevice: { limit: 120, windowSeconds: 60 },
  requestPerTable: { limit: 12, windowSeconds: 60 },
  aiPerVisit: { limit: 10, windowSeconds: 60 },
  menuImportPerOrg: { limit: 10, windowSeconds: 3600 },
  // Self sign-up and password resets (D-70): a few per address a day, and a ceiling for the whole site.
  signupPerIp: { limit: 3, windowSeconds: 86_400 },
  signupGlobal: { limit: 40, windowSeconds: 3600 },
  resetPerIp: { limit: 10, windowSeconds: 3600 },
  resetPerAccount: { limit: 3, windowSeconds: 3600 },
  receiptReadPerOrg: { limit: 60, windowSeconds: 3600 },
  // Failures only: a whole café logs in from one address at the start of a shift.
  loginFailPerIp: { limit: 20, windowSeconds: 900 },
  loginFailPerAccount: { limit: 8, windowSeconds: 900 },
  demoCodePerIp: { limit: 10, windowSeconds: 900 },
  demoResetPerIp: { limit: 12, windowSeconds: 3600 },
  clientErrorPerIp: { limit: 20, windowSeconds: 300 },
  claimPerDevice: { limit: 5, windowSeconds: 300 },
  totpPerUser: { limit: 8, windowSeconds: 300 },
  staffCommandPerUser: { limit: 600, windowSeconds: 60 },
} as const satisfies Record<string, Limit>;

export interface RateLimiter {
  hit(key: string, l: Limit): Promise<{ allowed: boolean; count: number; retryAfterSeconds: number }>;
}

/** Fixed-window counter in Postgres. Swappable: set another limiter at boot. */
const postgresLimiter: RateLimiter = {
  async hit(key, { limit, windowSeconds }) {
    const now = clock.now().getTime();
    const start = Math.floor(now / (windowSeconds * 1000)) * windowSeconds * 1000;
    const [row] = await db().execute<{ count: number }>(sql`
      insert into rate_limit_counters (key, window_start, count)
      values (${key}, ${new Date(start).toISOString()}::timestamptz, 1)
      on conflict (key, window_start) do update set count = rate_limit_counters.count + 1
      returning count`);
    const count = Number(row.count);
    return {
      allowed: count <= limit,
      count,
      retryAfterSeconds: Math.max(1, Math.ceil((start + windowSeconds * 1000 - now) / 1000)),
    };
  },
};

let limiter: RateLimiter = postgresLimiter;
export function setRateLimiter(l: RateLimiter | undefined): void {
  limiter = l ?? postgresLimiter;
}

export async function rateLimit(name: keyof typeof LIMITS, subject: string): Promise<void> {
  const r = await limiter.hit(`${name}:${subject}`, LIMITS[name]);
  if (!r.allowed) throw new AppError('RATE_LIMITED', 'Too many requests', { retryAfterSeconds: r.retryAfterSeconds });
}

/** Refuses when a limit is already used up, without counting this call. */
export async function assertNotLimited(name: keyof typeof LIMITS, subject: string): Promise<void> {
  const { limit, windowSeconds } = LIMITS[name];
  const now = clock.now().getTime();
  const start = Math.floor(now / (windowSeconds * 1000)) * windowSeconds * 1000;
  const [row] = await db().execute<{ count: number }>(
    sql`select count from rate_limit_counters where key = ${`${name}:${subject}`} and window_start = ${new Date(start).toISOString()}::timestamptz`,
  );
  if (Number(row?.count ?? 0) >= limit)
    throw new AppError('RATE_LIMITED', 'Too many requests', {
      retryAfterSeconds: Math.max(1, Math.ceil((start + windowSeconds * 1000 - now) / 1000)),
    });
}

/** True for the first caller in each window: used to run periodic jobs once across instances. */
export async function takeSlot(key: string, windowSeconds: number): Promise<boolean> {
  return (await postgresLimiter.hit(`slot:${key}`, { limit: 1, windowSeconds })).allowed;
}
