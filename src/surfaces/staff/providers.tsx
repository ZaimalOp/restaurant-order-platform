'use client';

import type { ReactNode } from 'react';

import { StaffApiProvider } from '@/core/client/api';
import { RealtimeProvider } from '@/core/client/realtime';
import type { Region } from '@/core/region';
import { RegionProvider } from '@/core/region/client';

/** Every staff screen gets its data and live updates from here; a demo pane only swaps the credential (D-20). */
export function StaffProviders({ org, branch, region, paneToken, supabase, children }: { org: string; branch: string; region: Region; paneToken?: string; supabase?: { url: string; key: string }; children: ReactNode }) {
  return (
    <StaffApiProvider org={org} branch={branch} paneToken={paneToken}>
      <RealtimeProvider supabase={supabase}>
        <RegionProvider region={region}>{children}</RegionProvider>
      </RealtimeProvider>
    </StaffApiProvider>
  );
}
