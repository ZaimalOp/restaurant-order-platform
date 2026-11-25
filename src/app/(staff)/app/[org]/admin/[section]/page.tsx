import { notFound } from 'next/navigation';

import { OrgScreen } from '@/surfaces/admin/org';
import { isOrgSection } from '@/surfaces/admin/sections';

export default async function Page({ params }: { params: Promise<{ section: string }> }) {
  const { section } = await params;
  if (!isOrgSection(section)) notFound();
  return <OrgScreen section={section} />;
}
