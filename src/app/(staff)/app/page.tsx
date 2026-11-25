import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';

import { membershipsOf } from '@/modules/identity';
import { findOrg, findPlatformUser } from '@/modules/platform';
import { requireUser } from '../../_lib/session';
import { LogoutButton } from '@/surfaces/staff/logout';

export default async function ChooseRestaurant() {
  const user = await requireUser();
  const t = await getTranslations('staff');
  const orgIds = [...new Set((await membershipsOf(user.userId)).map((m) => m.orgId))];
  const orgs = (await Promise.all(orgIds.map((id) => findOrg(id)))).filter((o) => o !== null);
  if (orgs.length === 1) redirect(`/app/${orgs[0].slug}`);
  if (orgs.length === 0 && (await findPlatformUser(user.userId))) redirect('/platform');
  return (
    <main className="mx-auto max-w-md px-4 py-16">
      <h1 className="mb-6 text-2xl font-bold">{t('chooseRestaurant')}</h1>
      {orgs.length === 0 ? <p className="mb-6 text-muted">{t('noRestaurants')}</p> : null}
      <ul className="space-y-3">
        {orgs.map((o) => (
          <li key={o.id}>
            <Link href={`/app/${o.slug}`} className="press block rounded-2xl border border-line bg-card px-5 py-4 text-lg font-semibold hover:border-brand">
              {o.name}
            </Link>
          </li>
        ))}
      </ul>
      <div className="mt-8">
        <LogoutButton />
      </div>
    </main>
  );
}
