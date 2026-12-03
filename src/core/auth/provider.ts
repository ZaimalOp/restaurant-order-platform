import 'server-only';
import { createServerClient } from '@supabase/ssr';
import { createClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';

import { rawSql } from '../db';
import { env } from '../env';
import { AppError } from '../errors';
import { randomToken, sha256 } from '../ids';
import { hashSecret, verifySecret } from './passwords';

/**
 * Staff login. `supabase` is the real provider; `local` keeps accounts in the shimmed
 * `auth.users` table so the whole system runs with no external service.
 */
export interface AuthUser {
  userId: string;
  email: string;
}

export interface AuthProvider {
  key: 'local' | 'supabase';
  createUser(input: { email: string; password: string }): Promise<string>;
  findUserByEmail(email: string): Promise<string | null>;
  setPassword(userId: string, password: string): Promise<void>;
  /** Blocks the account and ends every session. */
  disable(userId: string): Promise<void>;
  enable(userId: string): Promise<void>;
  signIn(email: string, password: string): Promise<AuthUser | null>;
  signOut(): Promise<void>;
  current(): Promise<AuthUser | null>;
}

const COOKIE = 'staff_session';
const SESSION_DAYS = 30;

/** Local sessions, also used directly by tests. */
export async function createLocalSession(userId: string): Promise<{ token: string; expires: Date }> {
  const token = randomToken(32);
  const expires = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  await rawSql()`insert into auth.local_sessions (user_id, token_hash, expires_at) values (${userId}, ${sha256(token)}, ${expires})`;
  return { token, expires };
}

export async function localUserForToken(token: string | undefined): Promise<AuthUser | null> {
  if (!token) return null;
  const [row] = await rawSql()<{ user_id: string; email: string }[]>`
    select s.user_id, u.email from auth.local_sessions s join auth.users u on u.id = s.user_id
    where s.token_hash = ${sha256(token)} and s.expires_at > now() and (u.banned_until is null or u.banned_until < now())`;
  return row ? { userId: row.user_id, email: row.email } : null;
}

const local: AuthProvider = {
  key: 'local',
  async createUser({ email, password }) {
    const hash = await hashSecret(password);
    const [row] = await rawSql()<{ id: string }[]>`
      insert into auth.users (email, encrypted_password) values (${email.toLowerCase()}, ${hash}) on conflict (email) do nothing returning id`;
    if (!row) throw new AppError('DUPLICATE', 'An account with this email already exists');
    return row.id;
  },
  async findUserByEmail(email) {
    const [row] = await rawSql()<{ id: string }[]>`select id from auth.users where email = ${email.toLowerCase()}`;
    return row?.id ?? null;
  },
  async setPassword(userId, password) {
    await rawSql()`update auth.users set encrypted_password = ${await hashSecret(password)} where id = ${userId}`;
    await rawSql()`delete from auth.local_sessions where user_id = ${userId}`;
  },
  async disable(userId) {
    await rawSql()`update auth.users set banned_until = 'infinity' where id = ${userId}`;
    await rawSql()`delete from auth.local_sessions where user_id = ${userId}`;
  },
  async enable(userId) {
    await rawSql()`update auth.users set banned_until = null where id = ${userId}`;
  },
  async signIn(email, password) {
    const [row] = await rawSql()<{ id: string; email: string; encrypted_password: string | null; banned: boolean }[]>`
      select id, email, encrypted_password, coalesce(banned_until > now(), false) as banned from auth.users where email = ${email.toLowerCase()}`;
    // Verify even when there is no such user, so timing does not reveal which emails exist.
    const ok = await verifySecret(password, row?.encrypted_password);
    if (!row || !ok || row.banned) return null;
    const { token, expires } = await createLocalSession(row.id);
    (await cookies()).set(COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: secureCookies(), path: '/', expires });
    return { userId: row.id, email: row.email };
  },
  async signOut() {
    const jar = await cookies();
    const token = jar.get(COOKIE)?.value;
    if (token) await rawSql()`delete from auth.local_sessions where token_hash = ${sha256(token)}`;
    jar.delete(COOKIE);
  },
  async current() {
    return localUserForToken((await cookies()).get(COOKIE)?.value);
  },
};

/** Secure cookies whenever the site is served over HTTPS (a phone on plain http during development still works). */
export function secureCookies(): boolean {
  return env().NEXT_PUBLIC_APP_URL.startsWith('https://');
}

async function sessionClient() {
  const jar = await cookies();
  const e = env();
  return createServerClient(e.NEXT_PUBLIC_SUPABASE_URL!, e.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    cookies: {
      getAll: () => jar.getAll(),
      setAll: (list) => {
        try {
          // HttpOnly always (security audit 2026-12-03): browser scripts never see the refresh token. The live
          // updates get a short-lived access token from `realtimeToken` instead.
          for (const c of list) jar.set(c.name, c.value, { ...c.options, httpOnly: true, secure: secureCookies(), sameSite: 'lax' });
        } catch {
          // Server Components cannot set cookies; the next API call refreshes the session.
        }
      },
    },
  });
}

function admin() {
  const e = env();
  return createClient(e.NEXT_PUBLIC_SUPABASE_URL!, e.SUPABASE_SECRET_KEY!, { auth: { persistSession: false, autoRefreshToken: false } }).auth.admin;
}

const supabase: AuthProvider = {
  key: 'supabase',
  async createUser({ email, password }) {
    const { data, error } = await admin().createUser({ email, password, email_confirm: true });
    if (error) throw new AppError(error.code === 'email_exists' ? 'DUPLICATE' : 'VALIDATION', error.message);
    return data.user.id;
  },
  async findUserByEmail(email) {
    const [row] = await rawSql()<{ id: string }[]>`select id from auth.users where email = ${email.toLowerCase()}`;
    return row?.id ?? null;
  },
  async setPassword(userId, password) {
    const { error } = await admin().updateUserById(userId, { password });
    if (error) throw new AppError('VALIDATION', error.message);
  },
  async disable(userId) {
    const { error } = await admin().updateUserById(userId, { ban_duration: '876000h' });
    if (error) throw new AppError('INTERNAL', error.message);
  },
  async enable(userId) {
    const { error } = await admin().updateUserById(userId, { ban_duration: 'none' });
    if (error) throw new AppError('INTERNAL', error.message);
  },
  async signIn(email, password) {
    const c = await sessionClient();
    const { data, error } = await c.auth.signInWithPassword({ email, password });
    if (error || !data.user) return null;
    return { userId: data.user.id, email: data.user.email ?? email };
  },
  async signOut() {
    await (await sessionClient()).auth.signOut();
  },
  async current() {
    const c = await sessionClient();
    const { data } = await c.auth.getClaims();
    const claims = data?.claims;
    return claims?.sub ? { userId: claims.sub, email: String(claims.email ?? '') } : null;
  },
};

/**
 * A short-lived access token for the browser's live-updates connection (Supabase Realtime checks it against the
 * row-level policies). Only the access token: the refresh token stays in the HttpOnly cookie. Null without Supabase.
 */
export async function realtimeToken(): Promise<{ token: string; expiresAt: number } | null> {
  if (!env().usesSupabase) return null;
  const c = await sessionClient();
  const { data } = await c.auth.getSession();
  const s = data.session;
  return s?.access_token ? { token: s.access_token, expiresAt: (s.expires_at ?? 0) * 1000 } : null;
}

export function authProvider(): AuthProvider {
  return env().usesSupabase ? supabase : local;
}
