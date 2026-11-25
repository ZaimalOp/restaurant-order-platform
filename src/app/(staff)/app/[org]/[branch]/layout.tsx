import type { ReactNode } from 'react';

import { StaffProviders } from '@/surfaces/staff/providers';
import { pageContext, supabasePublic } from '../../../../_lib/session';

export default async function BranchLayout({ children, params }: { children: ReactNode; params: Promise<{ org: string; branch: string }> }) {
  const { org, branch } = await params;
  await pageContext(org, branch);
  return (
    <StaffProviders org={org} branch={branch} supabase={supabasePublic()}>
      {children}
    </StaffProviders>
  );
}
