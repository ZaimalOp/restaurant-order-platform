import { notFound, redirect } from 'next/navigation';

import { landingPath, pageContext, requireUser } from '../../../_lib/session';

export default async function OrgHome({ params }: { params: Promise<{ org: string }> }) {
  const { org } = await params;
  const user = await requireUser();
  const ctx = await pageContext(org, null);
  const path = await landingPath(ctx, user.userId);
  if (!path) notFound();
  redirect(path);
}
