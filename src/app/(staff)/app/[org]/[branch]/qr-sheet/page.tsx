import { notFound } from 'next/navigation';

import { storage } from '@/core/storage';
import { getConfig, getDesign } from '@/modules/config';
import { findOrg } from '@/modules/platform';
import { QrSheet } from '@/surfaces/admin/tables';
import { pageContext } from '../../../../../_lib/session';

export default async function Page({ params }: { params: Promise<{ org: string; branch: string }> }) {
  const p = await params;
  const ctx = await pageContext(p.org, p.branch);
  const [org, { config }, design] = await Promise.all([findOrg(ctx.orgId), getConfig(ctx), getDesign(ctx)]);
  if (!org) notFound();
  return (
    <QrSheet
      urdu={config.guestApp.languages.includes('ur')}
      look={{ restaurant: org.name, logo: org.logoPath ? storage().publicUrl(`${org.logoPath}-320.webp`) : null, color: org.brandColor, accent: org.accentColor, design: { font: design.font, header: design.header, tableCard: design.tableCard } }}
    />
  );
}
