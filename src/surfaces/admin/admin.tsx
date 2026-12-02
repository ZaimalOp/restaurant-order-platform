'use client';

import {
  Boxes,
  Bot,
  Rocket,
  CalendarClock,
  ChefHat,
  CircleSlash2,
  CreditCard,
  FileScan,
  Percent,
  QrCode,
  Settings2,
  Tag,
  Users,
  UtensilsCrossed,
  type LucideIcon,
} from 'lucide-react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useTranslations } from 'next-intl';

import { cn, EmptyState, SkeletonList } from '@/components/ui';
import { useStaffApi, useStaffQuery } from '@/core/client/api';
import { StaffShell } from '../staff/shell';
import type { AdminSection } from './sections';

const loading = () => <SkeletonList />;
const VIEWS = {
  start: dynamic(() => import('./start').then((m) => m.StartAdmin), { loading }),
  menu: dynamic(() => import('./menu').then((m) => m.MenuAdmin), { loading }),
  deals: dynamic(() => import('./deals').then((m) => m.DealsAdmin), { loading }),
  stock: dynamic(() => import('./stock').then((m) => m.StockAdmin), { loading }),
  availability: dynamic(() => import('./availability').then((m) => m.AvailabilityAdmin), { loading }),
  import: dynamic(() => import('./import').then((m) => m.ImportAdmin), { loading }),
  tables: dynamic(() => import('./tables').then((m) => m.TablesAdmin), { loading }),
  stations: dynamic(() => import('./stations').then((m) => m.StationsAdmin), { loading }),
  settings: dynamic(() => import('./settings').then((m) => m.SettingsAdmin), { loading }),
  hours: dynamic(() => import('./settings').then((m) => m.HoursAdmin), { loading }),
  taxes: dynamic(() => import('./money').then((m) => m.TaxAdmin), { loading }),
  payments: dynamic(() => import('./money').then((m) => m.PaymentsAdmin), { loading }),
  ai: dynamic(() => import('./assistant').then((m) => m.AssistantAdmin), { loading }),
  team: dynamic(() => import('./team').then((m) => m.TeamAdmin), { loading }),
} as const satisfies Record<AdminSection, unknown>;

const NAV: { key: AdminSection; icon: LucideIcon; need: string; flag?: string }[] = [
  { key: 'start', icon: Rocket, need: 'menu.edit' },
  { key: 'menu', icon: UtensilsCrossed, need: 'menu.edit' },
  { key: 'deals', icon: Tag, need: 'menu.edit', flag: 'menu.deals' },
  { key: 'stock', icon: Boxes, need: 'menu.edit', flag: 'inventory.stock' },
  { key: 'availability', icon: CircleSlash2, need: 'menu.availability' },
  { key: 'import', icon: FileScan, need: 'ai.menu_import', flag: 'ai.menu_import' },
  { key: 'tables', icon: QrCode, need: 'floor.manage' },
  { key: 'stations', icon: ChefHat, need: 'menu.edit' },
  { key: 'settings', icon: Settings2, need: 'settings.workflow.edit' },
  { key: 'hours', icon: CalendarClock, need: 'settings.workflow.edit' },
  { key: 'taxes', icon: Percent, need: 'settings.tax.edit' },
  { key: 'payments', icon: CreditCard, need: 'settings.payments.edit' },
  { key: 'ai', icon: Bot, need: 'settings.ai.edit' },
  { key: 'team', icon: Users, need: 'org.staff.manage' },
];

export function AdminScreen({ section }: { section: AdminSection }) {
  return (
    <StaffShell screen="admin" need="menu.edit">
      <Frame section={section} />
    </StaffShell>
  );
}

function Frame({ section }: { section: AdminSection }) {
  const t = useTranslations('admin');
  const api = useStaffApi();
  const me = useStaffQuery('me.branch', undefined, { staleTime: 60_000 });
  if (!me.data) return <SkeletonList className="m-4" />;
  const perms = new Set(me.data.permissions);
  const flags = me.data.flags as Record<string, boolean>;
  const links = NAV.filter((n) => perms.has(n.need) && (!n.flag || flags[n.flag]));
  const View = VIEWS[section];
  const ok = links.some((l) => l.key === section);
  return (
    <div className="mx-auto w-full max-w-[90rem] gap-6 p-4 lg:grid lg:grid-cols-[14rem_1fr]">
      <nav
        aria-label={t('sections')}
        className="no-print -mx-4 mb-4 flex gap-1 overflow-x-auto px-4 lg:sticky lg:top-20 lg:m-0 lg:flex-col lg:self-start lg:p-0"
      >
        {links.map((l) => (
          <Link
            key={l.key}
            href={`/app/${api.org}/${api.branch}/admin/${l.key}`}
            aria-current={l.key === section ? 'page' : undefined}
            className={cn(
              'press flex min-h-11 shrink-0 items-center gap-2.5 rounded-xl px-3 font-semibold',
              l.key === section ? 'bg-brand-soft text-brand-strong' : 'text-muted hover:bg-sunk hover:text-ink',
            )}
          >
            <l.icon className="size-5 shrink-0" aria-hidden />
            {t(`nav.${l.key}`)}
          </Link>
        ))}
      </nav>
      <div className="min-w-0 pb-16">{ok ? <View /> : <EmptyState title={t('noAccess')} />}</div>
    </div>
  );
}
