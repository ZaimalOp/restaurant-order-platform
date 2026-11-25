import { NextRequest } from 'next/server';
import { z } from 'zod';

import { authProvider } from '@/core/auth/provider';
import { env } from '@/core/env';
import { AppError } from '@/core/errors';
import { rawSql } from '@/core/db';
import { rateLimit } from '@/core/ratelimit';
import { ensureProfile, findUsername } from '@/modules/identity';
import { findOrgBySlug, upsertPlatformUser } from '@/modules/platform';
import { assertSameOrigin, errorResponse, json, metaOf, readInput } from '../../_lib/http';

const login = z.union([
  z.object({ email: z.email().max(200), password: z.string().min(1).max(200) }),
  z.object({ org: z.string().trim().min(1).max(60), username: z.string().trim().min(1).max(60), password: z.string().min(1).max(200) }),
]);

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
      return json({ data: { ok: true } });
    }
    if (action !== 'login') throw new AppError('NOT_FOUND');
    await rateLimit('loginPerIp', meta.ipHash ?? 'x');
    const i = await readInput(req, login);
    let email: string;
    if ('email' in i) email = i.email.toLowerCase();
    else {
      const org = await findOrgBySlug(i.org.toLowerCase());
      const found = org ? await findUsername(org.id, i.username) : null;
      // An unknown username fails exactly like a wrong password.
      email = (found ? await emailFor(found.userId) : null) ?? 'nobody@invalid.invalid';
    }
    const user = await auth.signIn(email, i.password);
    if (!user) throw new AppError('UNAUTHENTICATED', 'Wrong details');
    if (env().PLATFORM_ADMIN_EMAILS.includes(user.email.toLowerCase())) {
      await upsertPlatformUser(user.userId, user.email);
      await ensureProfile(user.userId, user.email.split('@')[0]);
    }
    return json({ data: { ok: true } });
  } catch (e) {
    return errorResponse(e, meta, { action });
  }
}
