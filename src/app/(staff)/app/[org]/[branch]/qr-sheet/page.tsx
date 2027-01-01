import { storage } from '@/core/storage';
import { getConfig } from '@/modules/config';
import { findOrg } from '@/modules/platform';
import { QrSheet } from '@/surfaces/admin/tables';
import { pageContext } from '../../../../../_lib/session';

export default async function Page({ params }: { params: Promise<{ org: string; branch: string }> }) {
  const p = await params;
  const ctx = await pageContext(p.org, p.branch);
  const [org, { config }] = await Promise.all([findOrg(ctx.orgId), getConfig(ctx)]);
  return <QrSheet urdu={config.guestApp.languages.includes('ur')} restaurant={org?.name ?? ''} logo={org?.logoPath ? storage().publicUrl(`${org.logoPath}-320.webp`) : null} />;
}
