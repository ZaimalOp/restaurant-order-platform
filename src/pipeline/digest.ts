import 'server-only';
import { createTranslator } from 'next-intl';

import { sendEmail } from '@/core/email';
import { env } from '@/core/env';
import { pickMessages } from '@/core/i18n/messages';
import { formatPaisa } from '@/core/money';
import type { BranchContext } from '@/core/tenant';
import { addDays, businessDate, clock, localParts } from '@/core/time';
import { branchesForDigest, claimDigest, dailyDigest, recordDigest, type Digest } from '@/modules/analytics';
import { getConfig } from '@/modules/config';
import { summaryRecipients } from '@/modules/identity';
import { pushToUsers } from '@/modules/notifications';
import { backgroundContext } from './context';

/** The summary as words, from the same translation files as the screens (rule 12). */
export async function digestText(d: Digest, place: { restaurant: string; branch: string; product: string }, locale: 'en' | 'ur' = 'en') {
  // Messages are loaded at run time, so the translator gets a plain string-key type.
  const t = createTranslator({ locale, messages: (await pickMessages(locale, ['office'])) as never, namespace: 'office.digest' as never }) as unknown as (key: string, values?: Record<string, string | number>) => string;
  const money = (p: number) => formatPaisa(Math.round(p / 100) * 100, locale);
  const change = d.lastWeekSalesPaisa > 0 ? Math.round(((d.salesPaisa - d.lastWeekSalesPaisa) / d.lastWeekSalesPaisa) * 100) : null;
  const headline = t('line', { sales: money(d.salesPaisa), profit: money(d.netProfitPaisa), bills: d.bills });
  const vs = change === null ? '' : t(change >= 0 ? 'up' : 'down', { pct: Math.abs(change) });
  const alerts = d.alerts.filter((a) => a.severity !== 'info');
  const alertLines = alerts.map((a) => `• ${t(`alert.${a.kind}`, { count: a.count, amount: money(a.amountPaisa), who: a.people.map((p) => p.name).join(', ') || '—', detail: a.detail ?? '' })}`);
  return {
    title: t('title', { branch: place.branch, date: d.date }),
    push: [headline + (vs ? ` ${vs}` : ''), alerts.length ? t('alerts', { n: alerts.length }) : t('noAlerts')].join(' · '),
    email: [
      t('emailHello', { restaurant: place.restaurant, branch: place.branch, date: d.date }),
      '',
      headline + (vs ? ` ${vs}` : ''),
      d.topDishes.length ? t('top', { dishes: d.topDishes.map((x) => `${x.name} (${x.quantity})`).join(', ') }) : '',
      d.rating !== null ? t('rating', { rating: d.rating, n: d.ratings }) : '',
      '',
      alerts.length ? t('alertsTitle') : t('noAlerts'),
      ...alertLines,
      '',
      t('emailFooter', { product: place.product }),
    ]
      .filter((l, i, all) => l !== '' || (i > 0 && all[i - 1] !== ''))
      .join('\n'),
  };
}

/** A test of the summary to one person only, on demand (does not count as the day's summary). */
export async function sendDigestTo(ctx: BranchContext, date: string, user: { userId: string; email: string | null }): Promise<{ pushed: number; emailed: number }> {
  const d = await dailyDigest(ctx, date);
  const text = await digestText(d, { restaurant: ctx.org.name, branch: ctx.branch.name, product: env().NEXT_PUBLIC_PRODUCT_NAME });
  const url = `/app/${ctx.org.slug}/${ctx.branch.slug}/office/overview`;
  const pushed = await pushToUsers(ctx, [user.userId], { title: text.title, body: text.push, url });
  const emailed = user.email && (await sendEmail({ to: user.email, subject: text.title, text: `${text.email}
${env().NEXT_PUBLIC_APP_URL}${url}` })) ? 1 : 0;
  return { pushed, emailed };
}

/** Sends one branch's summary of a business day to its owners and managers, once. */
export async function sendDigest(ctx: BranchContext, date: string): Promise<{ sent: boolean; pushed: number; emailed: number }> {
  const { config } = await getConfig(ctx);
  if (!(await claimDigest(ctx, date))) return { sent: false, pushed: 0, emailed: 0 };
  const d = await dailyDigest(ctx, date);
  // A day with no bills and nothing wrong (closed, or not started yet) is not worth a message.
  if (d.bills === 0 && !d.alerts.length) {
    await recordDigest(ctx, date, { alerts: 0, pushed: 0, emailed: 0 });
    return { sent: false, pushed: 0, emailed: 0 };
  }
  const text = await digestText(d, { restaurant: ctx.org.name, branch: ctx.branch.name, product: env().NEXT_PUBLIC_PRODUCT_NAME });
  const people = await summaryRecipients(ctx.orgId, ctx.branchId);
  const url = `/app/${ctx.org.slug}/${ctx.branch.slug}/office/overview`;
  const pushed = config.digest.push ? await pushToUsers(ctx, people.map((p) => p.userId), { title: text.title, body: text.push, url }) : 0;
  let emailed = 0;
  if (config.digest.email) {
    for (const p of people) {
      if (p.email && (await sendEmail({ to: p.email, subject: text.title, text: `${text.email}\n${env().NEXT_PUBLIC_APP_URL}${url}` }))) emailed++;
    }
  }
  await recordDigest(ctx, date, { alerts: d.alerts.length, pushed, emailed });
  return { sent: true, pushed, emailed };
}

/**
 * The sweeper's hourly pass (D-71): every branch whose summary hour has come today gets yesterday's summary, once.
 * A branch with no bills and no alerts yesterday (closed, or not started) gets nothing.
 */
export async function sendDueDigests(): Promise<number> {
  let n = 0;
  for (const b of await branchesForDigest()) {
    const ctx = (await backgroundContext(b.orgId, b.branchId, 'digest')) as BranchContext | null;
    if (!ctx) continue;
    const { config } = await getConfig(ctx);
    if (!config.digest.enabled || Math.floor(localParts(clock.now(), ctx.branch.timezone).minutes / 60) < config.digest.hour) continue;
    const yesterday = addDays(businessDate(clock.now(), ctx.branch.businessDayStartsAt, ctx.branch.timezone), -1);
    if ((await sendDigest(ctx, yesterday)).sent) n++;
  }
  return n;
}
