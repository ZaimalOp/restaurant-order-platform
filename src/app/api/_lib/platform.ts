import 'server-only';
import '@/bootstrap';

import { hasMfa, mfaRequired } from '@/core/auth/mfa';
import { authProvider } from '@/core/auth/provider';
import { AppError } from '@/core/errors';
import { findPlatformUser } from '@/modules/platform';
import type { PlatformUser } from '../_ops/platform';

/** To anyone who is not platform staff this area does not exist. */
export async function platformUser(): Promise<PlatformUser> {
  const user = await authProvider().current();
  const row = user ? await findPlatformUser(user.userId) : null;
  if (!user || !row) throw new AppError('NOT_FOUND');
  return { userId: user.userId, email: row.email, name: row.email, role: row.role, totpSecret: row.totpSecret, totpConfirmedAt: row.totpConfirmedAt, totpLastStep: row.totpLastStep };
}

export async function assertSecondStep(actor: PlatformUser): Promise<void> {
  if (mfaRequired(actor) && !(await hasMfa(actor.userId))) throw new AppError('FORBIDDEN', 'Second step needed');
}
