import { notFound } from 'next/navigation';

import { OfficeScreen } from '@/surfaces/office/office';
import { isOfficeTab } from '@/surfaces/office/tabs';

export default async function Page({ params }: { params: Promise<{ tab: string }> }) {
  const { tab } = await params;
  if (!isOfficeTab(tab)) notFound();
  return <OfficeScreen tab={tab} />;
}
