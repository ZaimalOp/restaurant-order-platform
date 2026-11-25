import 'server-only';
import { and, eq, inArray } from 'drizzle-orm';
import webpush from 'web-push';

import { db } from '@/core/db';
import { env } from '@/core/env';
import { forbidden } from '@/core/errors';
import { log } from '@/core/logging';
import { staffId, type TenantContext } from '@/core/tenant';
import { notificationLog, pushSubscriptions } from './schema';

/** Web push is best effort and never the only channel (§16). Without VAPID keys it is simply off. */
export const pushConfigured = (): boolean => Boolean(env().VAPID_PUBLIC_KEY && env().VAPID_PRIVATE_KEY);
export const pushPublicKey = (): string | null => (pushConfigured() ? (env().VAPID_PUBLIC_KEY ?? null) : null);

export async function subscribePush(ctx: TenantContext, i: { endpoint: string; keys: { p256dh: string; auth: string } }): Promise<void> {
  const userId = staffId(ctx);
  if (!userId) throw forbidden();
  await db()
    .insert(pushSubscriptions)
    .values({ orgId: ctx.orgId, userId, endpoint: i.endpoint, keys: i.keys })
    .onConflictDoUpdate({ target: [pushSubscriptions.orgId, pushSubscriptions.endpoint], set: { userId, keys: i.keys } });
}

export async function pushToUsers(ctx: TenantContext, userIds: string[], message: { title: string; body: string; url: string }): Promise<number> {
  if (!pushConfigured() || userIds.length === 0) return 0;
  const e = env();
  const subs = await db()
    .select()
    .from(pushSubscriptions)
    .where(and(eq(pushSubscriptions.orgId, ctx.orgId), inArray(pushSubscriptions.userId, userIds)));
  let sent = 0;
  for (const s of subs) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: s.keys }, JSON.stringify(message), {
        TTL: 120,
        urgency: 'high',
        vapidDetails: { subject: e.NEXT_PUBLIC_APP_URL.startsWith('https') ? e.NEXT_PUBLIC_APP_URL : 'https://example.invalid', publicKey: e.VAPID_PUBLIC_KEY!, privateKey: e.VAPID_PRIVATE_KEY! },
      });
      sent++;
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) await db().delete(pushSubscriptions).where(and(eq(pushSubscriptions.orgId, ctx.orgId), eq(pushSubscriptions.id, s.id)));
      else log.warn('web push failed', { org_id: ctx.orgId, status });
    }
  }
  if (subs.length) await db().insert(notificationLog).values({ orgId: ctx.orgId, channel: 'web_push', recipientRef: `${subs.length} devices`, template: message.title.slice(0, 60), status: `${sent}/${subs.length}` });
  return sent;
}

/** Ready for WhatsApp or SMS later (§16). The mock only records what it would have sent. */
export interface NotificationChannel {
  key: string;
  send(ctx: TenantContext, to: string, template: string, data: Record<string, unknown>): Promise<void>;
}
export const mockChannel: NotificationChannel = {
  key: 'mock',
  async send(ctx, to, template) {
    await db().insert(notificationLog).values({ orgId: ctx.orgId, channel: 'mock', recipientRef: to.slice(-4).padStart(8, '•'), template, status: 'recorded' });
  },
};
