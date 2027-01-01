import { notFound } from 'next/navigation';
import { z } from 'zod';

import { env } from '@/core/env';
import { HOME } from '@/core/region';
import { RegionProvider } from '@/core/region/client';
import { findPlatformUser } from '@/modules/platform';
import { PlatformConsole, type View } from '@/surfaces/platform/console';
import { requireUser } from '../../../_lib/session';

const PAGES = ['restaurants', 'plans', 'system', 'demo', 'create', 'trial'] as const;

function viewOf(path: string[]): View | null {
  if (path.length === 0) return { page: 'dashboard' };
  const [a, b] = path;
  if (a === 'restaurants' && b && path.length === 2) return z.uuid().safeParse(b).success ? { page: 'restaurant', orgId: b } : null;
  const page = PAGES.find((p) => p === a);
  return page && path.length === 1 ? { page } : null;
}

/** Founder console. To anyone else this page does not exist. */
export default async function Page({ params }: { params: Promise<{ path?: string[] }> }) {
  const user = await requireUser('platform');
  if (!(await findPlatformUser(user.userId))) notFound();
  const view = viewOf((await params).path ?? []);
  if (!view) notFound();
  return (
    <RegionProvider region={HOME}>
      <PlatformConsole view={view} product={env().NEXT_PUBLIC_PRODUCT_NAME} />
    </RegionProvider>
  );
}
