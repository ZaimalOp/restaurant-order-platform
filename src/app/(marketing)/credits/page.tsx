import type { Metadata } from 'next';

import credits from '@/pipeline/demo/photos/credits.json';
import { CreditsPage, marketingText } from '@/surfaces/marketing/site';

export const dynamic = 'force-static';

export async function generateMetadata(): Promise<Metadata> {
  const t = await marketingText('en');
  return { title: t('credits.title') };
}

export default function Page() {
  return <CreditsPage locale="en" credits={credits} />;
}
