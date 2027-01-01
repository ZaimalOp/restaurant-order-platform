import type { ReactNode } from 'react';

import { regionOf } from '@/core/tenant';
import { listBranches } from '@/modules/platform';
import { StaffProviders } from '@/surfaces/staff/providers';
import { pageContext, supabasePublic } from '../../../../_lib/session';

/** Whole-restaurant pages. `_` in the branch position means "all branches". */
export default async function OrgLayout({ children, params }: { children: ReactNode; params: Promise<{ org: string }> }) {
  const { org } = await params;
  const ctx = await pageContext(org, null);
  // Dates over all branches are in the first branch's time zone.
  const [first] = await listBranches(ctx.orgId);
  return (
    <StaffProviders org={org} branch="_" region={{ ...regionOf(ctx), ...(first ? { timeZone: first.timezone } : {}) }} supabase={supabasePublic()}>
      {children}
    </StaffProviders>
  );
}
