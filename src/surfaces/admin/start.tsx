'use client';

import {
  BookOpenCheck,
  Check,
  CircleDashed,
  CreditCard,
  ExternalLink,
  Palette,
  Percent,
  QrCode,
  Rocket,
  ShoppingBag,
  Users,
  UtensilsCrossed,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';

import { Button, buttonClass, Card, cn, ErrorNote, PageHeader, Pill, SkeletonList } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useErrorText, useStaffApi, useStaffCommand, useStaffQuery, type Json } from '@/core/client/api';
import type { StaffOutput } from '@/core/client/types';
import { formatDay } from '@/core/i18n/dates';
import { useRegion } from '@/core/region/client';

type Data = Json<StaffOutput<'setup.status'>>;
type Step = Data['steps'][number];

const ICONS: Record<Step['key'], LucideIcon> = {
  look: Palette,
  menu: UtensilsCrossed,
  tables: QrCode,
  taxes: Percent,
  payments: CreditCard,
  team: Users,
  test: ShoppingBag,
  live: Rocket,
};

/** Getting started (D-70): a new restaurant's path from sign-up to its first guest order, in order. */
export function StartAdmin() {
  const t = useTranslations('admin.start');
  const { country } = useRegion();
  const locale = useLocale();
  const errText = useErrorText();
  const api = useStaffApi();
  const q = useStaffQuery('setup.status', undefined, { refetchInterval: 15_000 });
  const live = useStaffCommand('setup.goLive', { invalidate: ['setup.status', 'me.branch'] });
  if (q.isPending) return <SkeletonList />;
  if (!q.data) return <ErrorNote message={errText(q.error)} onRetry={() => void q.refetch()} />;
  const d = q.data;
  const base = `/app/${api.org}/${api.branch}`;
  const required = d.steps.filter((s) => s.required);
  const done = required.filter((s) => s.done).length;
  const daysLeft = d.org.daysLeft;

  const actions: Record<Step['key'], { href: string; label: string; external?: boolean }[]> = {
    look: d.canDesign ? [{ href: `/app/${api.org}/admin/branding?back=${api.branch}`, label: t('look.open') }] : [],
    menu: [
      { href: `${base}/admin/import`, label: t('menu.import') },
      { href: `${base}/admin/menu`, label: t('menu.edit') },
    ],
    tables: [
      { href: `${base}/qr-sheet`, label: t('tables.print'), external: true },
      { href: `${base}/admin/tables`, label: t('tables.edit') },
    ],
    taxes: [{ href: `${base}/admin/taxes`, label: t('taxes.open') }],
    payments: [{ href: `${base}/admin/payments`, label: t('payments.open') }],
    team: [{ href: `${base}/admin/team`, label: t('team.open') }],
    test: d.testLink
      ? [
          { href: d.testLink, label: t('test.open', { table: d.testTable ?? '1' }), external: true },
          { href: `${base}/kitchen`, label: t('test.kitchen') },
        ]
      : [],
    live: [],
  };

  return (
    <>
      <PageHeader title={t('title', { name: d.org.name })} hint={t('hint')} />
      <Card className="mb-6 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="font-display text-xl font-extrabold">{t('progress', { done, total: required.length })}</p>
          {d.org.status === 'trial' && daysLeft !== null ? (
            <Pill tone={daysLeft <= 3 ? 'alert' : 'new'}>
              {t('trial', { days: daysLeft, date: formatDay(d.org.trialEndsAt!.slice(0, 10), locale) })}
            </Pill>
          ) : null}
        </div>
        <div
          className="mt-3 h-2.5 overflow-hidden rounded-full bg-sunk"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={required.length}
          aria-valuenow={done}
          aria-label={t('progress', { done, total: required.length })}
        >
          <span
            className="block h-full rounded-full bg-brand transition-[width] duration-500"
            style={{ width: `${(done / required.length) * 100}%` }}
          />
        </div>
      </Card>

      <ol className="space-y-3">
        {d.steps.map((s, n) => {
          const Icon = ICONS[s.key];
          return (
            <li key={s.key}>
              <Card className={cn('flex flex-wrap items-start gap-4 p-4 sm:p-5', s.done && 'bg-sunk/50')}>
                <span
                  className={cn(
                    'grid size-12 shrink-0 place-items-center rounded-2xl',
                    s.done ? 'bg-s-ready text-white' : 'bg-brand-soft text-brand-strong',
                  )}
                >
                  {s.done ? <Check className="size-6" aria-hidden /> : <Icon className="size-6" aria-hidden />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 font-display text-lg font-bold">
                    <span className="text-muted tnum">{n + 1}.</span> {t(`${s.key}.title`)}
                    {s.done ? (
                      <Pill tone="ready">{t('done')}</Pill>
                    ) : s.required ? null : (
                      <Pill tone="done" icon={CircleDashed}>
                        {t('optional')}
                      </Pill>
                    )}
                  </p>
                  <p className="mt-0.5 text-muted">
                    {s.done ? t(`${s.key}.doneHint`, { n: s.count }) : t(`${s.key}.hint`, { country })}
                  </p>
                  {s.key === 'live' ? (
                    s.done ? null : (
                      <div className="mt-3 flex flex-wrap items-center gap-3">
                        <Button
                          icon={Rocket}
                          busy={live.isPending}
                          disabled={!d.ready}
                          onClick={() =>
                            live.mutate(undefined, {
                              onSuccess: () => toast(t('live.now')),
                              onError: (e) => toast(errText(e), 'error'),
                            })
                          }
                        >
                          {t('live.go')}
                        </Button>
                        {!d.ready ? <p className="text-sm text-muted">{t('live.needs')}</p> : null}
                      </div>
                    )
                  ) : actions[s.key].length ? (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {actions[s.key].map((a, k) =>
                        a.external ? (
                          <a
                            key={a.href}
                            href={a.href}
                            target="_blank"
                            rel="noopener"
                            className={buttonClass(k === 0 && !s.done ? 'primary' : 'secondary', 'sm')}
                          >
                            {a.label}
                            <ExternalLink className="size-4" aria-hidden />
                          </a>
                        ) : (
                          <Link
                            key={a.href}
                            href={a.href}
                            className={buttonClass(k === 0 && !s.done ? 'primary' : 'secondary', 'sm')}
                          >
                            {a.label}
                          </Link>
                        ),
                      )}
                    </div>
                  ) : null}
                </div>
              </Card>
            </li>
          );
        })}
      </ol>
      <p className="mt-6 flex items-center gap-2 text-sm text-muted">
        <BookOpenCheck className="size-4" aria-hidden />
        {t('help')}
      </p>
    </>
  );
}
