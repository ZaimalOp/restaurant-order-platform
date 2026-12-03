'use client';

import {
  Boxes,
  ChefHat,
  LayoutDashboard,
  Sunrise,
  ReceiptText,
  Truck,
  UserRound,
  Users,
  WalletCards,
  type LucideIcon,
} from 'lucide-react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useTranslations } from 'next-intl';

import { cn, EmptyState, SkeletonList } from '@/components/ui';
import { useStaffApi, useStaffQuery } from '@/core/client/api';
import { StaffShell } from '../staff/shell';
import type { OfficeTab } from './tabs';

const loading = () => <SkeletonList />;
const VIEWS = {
  overview: dynamic(() => import('./overview').then((m) => m.Overview), { loading }),
  summary: dynamic(() => import('./summary').then((m) => m.Summary), { loading }),
  coach: dynamic(() => import('./coach').then((m) => m.Coach), { loading }),
  expenses: dynamic(() => import('./expenses').then((m) => m.Expenses), { loading }),
  stock: dynamic(() => import('./stock').then((m) => m.StockOffice), { loading }),
  bills: dynamic(() => import('./purchases').then((m) => m.Purchases), { loading }),
  suppliers: dynamic(() => import('./suppliers').then((m) => m.Suppliers), { loading }),
  team: dynamic(() => import('./team').then((m) => m.Team), { loading }),
  guests: dynamic(() => import('./guests').then((m) => m.Guests), { loading }),
} as const satisfies Record<OfficeTab, unknown>;

const NAV: { key: OfficeTab; icon: LucideIcon; stock?: boolean }[] = [
  { key: 'overview', icon: LayoutDashboard },
  { key: 'summary', icon: Sunrise },
  { key: 'coach', icon: ChefHat },
  { key: 'expenses', icon: WalletCards },
  { key: 'stock', icon: Boxes, stock: true },
  { key: 'bills', icon: ReceiptText, stock: true },
  { key: 'suppliers', icon: Truck },
  { key: 'team', icon: Users },
  { key: 'guests', icon: UserRound },
];

/** The back office (D-68): profit, expenses, stock, supplier bills and suppliers, for owners and managers. */
export function OfficeScreen({ tab }: { tab: OfficeTab }) {
  return (
    <StaffShell screen="office" need="finance.manage">
      <Frame tab={tab} />
    </StaffShell>
  );
}

function Frame({ tab }: { tab: OfficeTab }) {
  const t = useTranslations('office');
  const api = useStaffApi();
  const me = useStaffQuery('me.branch', undefined, { staleTime: 60_000 });
  if (!me.data) return <SkeletonList className="m-4" />;
  const stock = Boolean((me.data.flags as Record<string, boolean>)['inventory.stock']);
  const links = NAV.filter((n) => !n.stock || stock);
  const View = VIEWS[tab];
  return (
    <div className="mx-auto w-full max-w-7xl p-4 pb-16">
      <nav
        aria-label={t('sections')}
        className="no-print -mx-4 mb-5 flex gap-1 overflow-x-auto border-b border-line px-4 pb-2"
      >
        {links.map((l) => (
          <Link
            key={l.key}
            href={`/app/${api.org}/${api.branch}/office/${l.key}`}
            aria-current={l.key === tab ? 'page' : undefined}
            className={cn(
              'press flex min-h-11 shrink-0 items-center gap-2 rounded-xl px-3 font-semibold',
              l.key === tab ? 'bg-brand-soft text-brand-strong' : 'text-muted hover:bg-sunk hover:text-ink',
            )}
          >
            <l.icon className="size-5 shrink-0" aria-hidden />
            {t(`nav.${l.key}`)}
          </Link>
        ))}
      </nav>
      {links.some((l) => l.key === tab) ? <View /> : <EmptyState title={t('stockOff')} hint={t('stockOffHint')} />}
    </div>
  );
}
