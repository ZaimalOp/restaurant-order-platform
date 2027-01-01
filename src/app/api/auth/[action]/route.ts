import { NextRequest } from 'next/server';
import { z } from 'zod';

import { forgetMfa, grantMfa, hasMfa } from '@/core/auth/mfa';
import { authProvider } from '@/core/auth/provider';
import { completePasswordReset, requestPasswordReset } from '@/core/auth/reset';
import { env } from '@/core/env';
import { AppError } from '@/core/errors';
import { rawSql } from '@/core/db';
import { sha256 } from '@/core/ids';
import { assertNotLimited, rateLimit } from '@/core/ratelimit';
import { COUNTRY_CODES } from '@/core/region';
import { checkTwoStep, ensureProfile, findUsername, twoStepOn } from '@/modules/identity';
import { findOrgBySlug, findPlatformUser, upsertPlatformUser } from '@/modules/platform';
import { requireInvite } from '@/pipeline/invite';
import { assertSameOrigin, errorResponse, json, metaOf, readInput } from '../../_lib/http';

const login = z.union([
  z.object({
    email: z.email().max(200),
    password: z.string().min(1).max(200),
    area: z.enum(['staff', 'platform']).optional(),
  }),
  z.object({
    org: z.string().trim().min(1).max(60),
    username: z.string().trim().min(1).max(60),
    password: z.string().min(1).max(200),
  }),
]);

const signup = z.object({
  restaurant: z.string().trim().min(2).max(80),
  branch: z.string().trim().min(2).max(80),
  ownerName: z.string().trim().min(2).max(80),
  email: z.email().max(200),
  password: z.string().min(10).max(200),
  phone: z
    .string()
    .trim()
    .regex(/^\+?[\d\s()-]{7,20}$/),
  tables: z.number().int().min(1).max(60),
  country: z.enum(COUNTRY_CODES),
  timeZone: z.string().max(60).optional(),
  kind: z.enum(['cafe_simple', 'restaurant_stations', 'qr_repeat_orders', 'staff_controlled']),
  agree: z.literal(true),
  invite: z.string().min(1).max(200),
  /** Hidden from people; only bots fill it. */
  website: z.string().max(200).optional(),
});

async function emailFor(userId: string): Promise<string | null> {
  const [row] = await rawSql()<{ email: string }[]>`select email from auth.users where id = ${userId}`;
  return row?.email ?? null;
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ action: string }> }): Promise<Response> {
  const meta = metaOf(req);
  const { action } = await params;
  try {
    assertSameOrigin(req);
    const auth = authProvider();
    if (action === 'logout') {
      await auth.signOut();
      await forgetMfa('staff');
      return json({ data: { ok: true } });
    }
    // ── An invited restaurant starts on its own (D-70, D-88) ──────────────────────────────
    if (action === 'signup') {
      const s = await readInput(req, signup);
      // A filled hidden field is a bot: it is told "fine" and nothing is made.
      if (s.website) return json({ data: { ok: true } });
      // Before the limits, so strangers without a link cannot use up the day's sign-ups.
      requireInvite(s.invite, s.email);
      await rateLimit('signupPerIp', meta.ipHash ?? 'x');
      await rateLimit('signupGlobal', 'all');
      const { selfSignup } = await import('@/pipeline/signup');
      const made = await selfSignup(meta, s);
      await auth.signIn(s.email.trim().toLowerCase(), s.password);
      return json({ data: made });
    }
    if (action === 'forgot') {
      const f = await readInput(req, z.object({ email: z.email().max(200) }));
      await rateLimit('resetPerIp', meta.ipHash ?? 'x');
      await rateLimit('resetPerAccount', sha256(f.email.toLowerCase()).slice(0, 24));
      return json({ data: await requestPasswordReset(f.email, env().NEXT_PUBLIC_PRODUCT_NAME) });
    }
    if (action === 'reset') {
      const r = await readInput(
        req,
        z.object({ token: z.string().min(20).max(200), password: z.string().min(10).max(200) }),
      );
      await rateLimit('resetPerIp', meta.ipHash ?? 'x');
      await completePasswordReset(r.token, r.password);
      return json({ data: { ok: true } });
    }
    if (action === 'code') {
      // The second step (D-83): the session from the password, plus a code from the authenticator app.
      const user = await auth.current();
      if (!user) throw new AppError('UNAUTHENTICATED');
      const { code } = await readInput(
        req,
        z.object({
          code: z
            .string()
            .trim()
            .regex(/^\d{6}$/),
        }),
      );
      await rateLimit('totpPerUser', user.userId);
      if (!(await checkTwoStep(user.userId, code))) throw new AppError('WRONG_PIN', 'Wrong code');
      await grantMfa(user.userId, 'staff');
      return json({ data: { ok: true } });
    }
    if (action !== 'login') throw new AppError('NOT_FOUND');
    const i = await readInput(req, login);
    const ip = meta.ipHash ?? 'x';
    const account = sha256(
      'email' in i ? i.email.toLowerCase() : `${i.org.toLowerCase()}/${i.username.toLowerCase()}`,
    ).slice(0, 24);
    await assertNotLimited('loginFailPerIp', ip);
    await assertNotLimited('loginFailPerAccount', account);
    let email: string;
    if ('email' in i) email = i.email.toLowerCase();
    else {
      const org = await findOrgBySlug(i.org.toLowerCase());
      const found = org ? await findUsername(org.id, i.username) : null;
      // An unknown username fails exactly like a wrong password.
      email = (found ? await emailFor(found.userId) : null) ?? 'nobody@invalid.invalid';
    }
    let user = await auth.signIn(email, i.password);
    // The founder login (D-87) lets in only platform staff; anyone else fails exactly like a wrong password.
    if (
      user &&
      'area' in i &&
      i.area === 'platform' &&
      !env().PLATFORM_ADMIN_EMAILS.includes(user.email.toLowerCase()) &&
      !(await findPlatformUser(user.userId))
    ) {
      await auth.signOut();
      user = null;
    }
    if (!user) {
      await Promise.all([rateLimit('loginFailPerIp', ip), rateLimit('loginFailPerAccount', account)]);
      throw new AppError('UNAUTHENTICATED', 'Wrong details');
    }
    if (env().PLATFORM_ADMIN_EMAILS.includes(user.email.toLowerCase())) {
      await upsertPlatformUser(user.userId, user.email);
      await ensureProfile(user.userId, user.email.split('@')[0]);
    }
    // The founder console asks for its own second step, so the founder login skips the staff code.
    const platformArea = 'area' in i && i.area === 'platform';
    const code = !platformArea && (await twoStepOn(user.userId)) && !(await hasMfa(user.userId, 'staff'));
    return json({ data: { ok: true, code } });
  } catch (e) {
    return errorResponse(e, meta, { action });
  }
}
