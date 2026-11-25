import { storage } from '@/core/storage';
import { findOrg } from '@/modules/platform';
import { QrSheet } from '@/surfaces/admin/tables';
import { pageContext } from '../../../../../_lib/session';

export default async function Page({ params }: { params: Promise<{ org: string; branch: string }> }) {
  const p = await params;
  const ctx = await pageContext(p.org, p.branch);
  const org = await findOrg(ctx.orgId);
  return <QrSheet restaurant={org?.name ?? ''} logo={org?.logoPath ? storage().publicUrl(`${org.logoPath}-320.webp`) : null} />;
}
