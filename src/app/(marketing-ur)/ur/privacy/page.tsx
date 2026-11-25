import type { Metadata } from 'next';

import { LegalPage, marketingText } from '@/surfaces/marketing/site';

export const dynamic = 'force-static';

export async function generateMetadata(): Promise<Metadata> {
  const t = await marketingText('ur');
  return { title: t('legal.privacy.title') };
}

export default function Page() {
  return <LegalPage locale="ur" doc="privacy" />;
}
