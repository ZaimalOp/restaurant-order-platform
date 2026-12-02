import 'server-only';
import { and, eq, gt, isNull, sql } from 'drizzle-orm';

import { db, withTx } from '../db';
import { passwordResets } from '../db/schema';
import { canSendEmail, sendEmail } from '../email';
import { env } from '../env';
import { AppError } from '../errors';
import { randomToken, sha256 } from '../ids';
import { clock } from '../time';
import { authProvider } from './provider';

const MINUTES = 30;

/**
 * "Forgot password" for anyone who logs in with an email (D-70). The answer never says whether the email has an
 * account; it only says whether this site can send email at all, so the screen can offer support instead.
 */
export async function requestPasswordReset(
  email: string,
  product: string,
): Promise<{ delivery: 'email' | 'unavailable' }> {
  if (!canSendEmail()) return { delivery: 'unavailable' };
  const userId = await authProvider().findUserByEmail(email.trim().toLowerCase());
  if (userId) {
    const token = randomToken(32);
    await db()
      .insert(passwordResets)
      .values({ userId, tokenHash: sha256(token), expiresAt: new Date(clock.now().getTime() + MINUTES * 60_000) });
    const link = `${env().NEXT_PUBLIC_APP_URL}/app/reset?token=${encodeURIComponent(token)}`;
    await sendEmail({
      to: email.trim().toLowerCase(),
      subject: `${product}: choose a new password`,
      text: `Someone asked to reset the password for this email on ${product}.\n\nChoose a new password here (the link works once, for ${MINUTES} minutes):\n${link}\n\nIf it was not you, ignore this email; your password stays as it is.`,
    });
  }
  return { delivery: 'email' };
}

/** Uses a reset link once: sets the new password, then every other open link for that person stops working. */
export async function completePasswordReset(token: string, password: string): Promise<void> {
  if (password.length < 10) throw new AppError('VALIDATION', 'Password needs at least 10 characters');
  const hash = sha256(token);
  const userId = await withTx(async (tx) => {
    const [row] = await tx
      .update(passwordResets)
      .set({ usedAt: clock.now() })
      .where(
        and(
          eq(passwordResets.tokenHash, hash),
          isNull(passwordResets.usedAt),
          gt(passwordResets.expiresAt, clock.now()),
        ),
      )
      .returning({ userId: passwordResets.userId });
    if (!row) throw new AppError('NOT_FOUND', 'This link has expired or was used already');
    await tx
      .update(passwordResets)
      .set({ usedAt: clock.now() })
      .where(and(eq(passwordResets.userId, row.userId), isNull(passwordResets.usedAt), sql`true`));
    return row.userId;
  });
  await authProvider().setPassword(userId, password);
}
