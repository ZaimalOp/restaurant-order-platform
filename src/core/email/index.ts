import 'server-only';

import { env } from '../env';
import { log } from '../logging';

export interface Email {
  to: string;
  subject: string;
  text: string;
}

/** Whether this site can really send email (D-70); without a provider, emails only reach the server log. */
export const canSendEmail = (): boolean => Boolean(env().RESEND_API_KEY && env().EMAIL_FROM);

/**
 * Sends one plain-text email through Resend when a key is set. In development, without one, the email is written
 * to the log so a person can follow the link; in production it is not written (it may hold a reset link).
 */
export async function sendEmail(e: Email): Promise<boolean> {
  const { RESEND_API_KEY, EMAIL_FROM, NODE_ENV } = env();
  if (!RESEND_API_KEY || !EMAIL_FROM) {
    if (NODE_ENV !== 'production') log.info('email (not sent: no provider)', { to: e.to, subject: e.subject, text: e.text });
    else log.warn('email not sent: no provider configured', { subject: e.subject });
    return false;
  }
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${RESEND_API_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({ from: EMAIL_FROM, to: [e.to], subject: e.subject, text: e.text }),
    signal: AbortSignal.timeout(10_000),
  }).catch((err: unknown) => {
    log.error('email send failed', { error: err });
    return null;
  });
  if (!res?.ok) {
    log.error('email refused by provider', { status: res?.status ?? 0 });
    return false;
  }
  return true;
}
