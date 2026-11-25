import { notFound } from 'next/navigation';

import { AdminScreen } from '@/surfaces/admin/admin';
import { isAdminSection } from '@/surfaces/admin/sections';

export default async function Page({ params }: { params: Promise<{ section: string }> }) {
  const { section } = await params;
  if (!isAdminSection(section)) notFound();
  return <AdminScreen section={section} />;
}
