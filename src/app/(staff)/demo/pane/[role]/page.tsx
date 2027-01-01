import { notFound } from 'next/navigation';

import { demoQrToken } from '@/pipeline/demo/seed';
import { CashierScreen } from '@/surfaces/cashier/cashier';
import { FloorScreen } from '@/surfaces/floor/floor';
import { KitchenScreen } from '@/surfaces/kitchen/kitchen';
import { StaffProviders } from '@/surfaces/staff/providers';
import { WaiterScreen } from '@/surfaces/waiter/waiter';
import { DEMO_BRANCH, demoUnlocked, PANE_ROLES, paneToken, type PaneRole } from '../../../../_lib/demo';
import { GuestPage } from '../../../../_lib/guest-page';

const SCREENS: Record<PaneRole, () => React.ReactNode> = { kitchen: KitchenScreen, waiter: WaiterScreen, cashier: CashierScreen, floor: FloorScreen };

/** One pane of the demo console: the real screen, acting as one demo staff member (D-20). */
export default async function PanePage({ params }: { params: Promise<{ role: string }> }) {
  const { role } = await params;
  if (!(await demoUnlocked())) notFound();
  if (role === 'guest') return <GuestPage token={demoQrToken(DEMO_BRANCH, '2')} frame />;
  if (!(role in PANE_ROLES)) notFound();
  const key = role as PaneRole;
  const pane = await paneToken(key);
  if (!pane) notFound();
  const Screen = SCREENS[key];
  return (
    <StaffProviders org={pane.org} branch={pane.branch} region={pane.region} paneToken={pane.token}>
      <Screen />
    </StaffProviders>
  );
}
