import { networkInterfaces } from 'node:os';

import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';

import { env } from '@/core/env';
import { DEMO_SLUG, DEMO_STAFF, demoOrg, demoPassword, demoQrToken } from '@/pipeline/demo/seed';
import { DemoConsole, DemoGate } from '@/surfaces/demo/console';
import { DEMO_BRANCH, demoConfigured, demoUnlocked } from '../../_lib/demo';

/** Lets the owner's phone reach a demo that runs on the presenter's laptop. */
function lanAddress(): string | null {
  const url = new URL(env().NEXT_PUBLIC_APP_URL);
  if (url.hostname !== 'localhost') return null;
  const ip = Object.values(networkInterfaces())
    .flat()
    .find((n) => n && n.family === 'IPv4' && !n.internal && /^(192.168|10|172.(1[6-9]|2d|3[01]))./.test(n.address));
  return ip ? `http://${ip.address}:${url.port || '80'}` : null;
}

export default async function DemoPage() {
  if (!demoConfigured()) notFound();
  const product = env().NEXT_PUBLIC_PRODUCT_NAME;
  if (!(await demoUnlocked())) return <DemoGate product={product} />;
  if (!(await demoOrg())) {
    const t = await getTranslations('demo');
    return <main className="grid min-h-dvh place-items-center p-6 text-lg">{t('missing')}</main>;
  }
  return <DemoConsole data={{ product, lan: lanAddress(), qrPath: `/t/${demoQrToken(DEMO_BRANCH, '1')}`, orgSlug: DEMO_SLUG, password: demoPassword(), people: DEMO_STAFF.map((p) => ({ username: p.username, name: p.name })) }} />;
}
