import type { ReactNode } from 'react';

import { StaffProviders } from '@/surfaces/staff/providers';
import { pageContext, supabasePublic } from '../../../../_lib/session';

/** Whole-restaurant pages. `_` in the branch position means "all branches". */
export default async function OrgLayout({ children, params }: { children: ReactNode; params: Promise<{ org: string }> }) {
  const { org } = await params;
  await pageContext(org, null);
  return (
    <StaffProviders org={org} branch="_" supabase={supabasePublic()}>
      {children}
    </StaffProviders>
  );
}
