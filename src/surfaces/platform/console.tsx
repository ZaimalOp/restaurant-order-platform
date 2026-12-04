'use client';

import { Brand } from '@/components/brand';
import { Activity, Building2, LayoutDashboard, Layers, MonitorPlay, ShieldCheck, type LucideIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';

import { LanguageToggle } from '@/components/language';
import { Button, Card, cn, ErrorNote, SkeletonList, TextField } from '@/components/ui';
import { ApiError, useErrorText } from '@/core/client/api';
import { useLogout } from '../staff/logout';
import { PlatformProvider, usePlatformCommand, usePlatformQuery } from './api';
import { Dashboard, DemoPage, PlansPage, Restaurants, SystemPage } from './pages';
import { RestaurantDetail } from './restaurant';
import { QuickTrial } from './trial';
import { Wizard } from './wizard';

export type View =
  | { page: 'dashboard' | 'restaurants' | 'plans' | 'system' | 'demo' | 'create' | 'trial' }
  | { page: 'restaurant'; orgId: string };

const NAV: { page: 'dashboard' | 'restaurants' | 'plans' | 'system' | 'demo'; icon: LucideIcon; href: string }[] = [
  { page: 'dashboard', icon: LayoutDashboard, href: '/platform' },
  { page: 'restaurants', icon: Building2, href: '/platform/restaurants' },
  { page: 'plans', icon: Layers, href: '/platform/plans' },
  { page: 'system', icon: Activity, href: '/platform/system' },
  { page: 'demo', icon: MonitorPlay, href: '/platform/demo' },
];

export function PlatformConsole({ view, product }: { view: View; product: string }) {
  return (
    <PlatformProvider>
      <Gate>
        <Shell view={view} product={product}>
          {view.page === 'dashboard' ? <Dashboard /> : null}
          {view.page === 'restaurants' ? <Restaurants /> : null}
          {view.page === 'restaurant' ? <RestaurantDetail orgId={view.orgId} /> : null}
          {view.page === 'create' ? <Wizard /> : null}
          {view.page === 'trial' ? <QuickTrial /> : null}
          {view.page === 'plans' ? <PlansPage /> : null}
          {view.page === 'system' ? <SystemPage /> : null}
          {view.page === 'demo' ? <DemoPage /> : null}
        </Shell>
      </Gate>
    </PlatformProvider>
  );
}

function Gate({ children }: { children: ReactNode }) {
  const errText = useErrorText();
  const me = usePlatformQuery('platform.me');
  if (me.isPending) return <SkeletonList className="m-6" />;
  if (!me.data) return <ErrorNote className="m-6" message={errText(me.error)} onRetry={() => void me.refetch()} />;
  if (me.data.mfaRequired && !me.data.mfaOk) return <SecondStep fresh={me.data.totp === 'none'} />;
  return children;
}

export function SecondStep({ fresh, onDone }: { fresh: boolean; onDone?: () => void }) {
  const t = useTranslations('platform.mfa');
  const start = usePlatformCommand('platform.totpStart');
  const verify = usePlatformCommand('platform.totpVerify', ['platform.me']);
  const [code, setCode] = useState('');
  return (
    <main className="mx-auto grid min-h-dvh max-w-sm place-items-center px-4">
      <Card className="w-full space-y-5 p-6">
        <ShieldCheck className="size-10 text-brand" aria-hidden />
        <h1 className="text-2xl font-bold">{fresh ? t('setup') : t('title')}</h1>
        <p className="text-muted">{fresh ? t('setupHint') : t('enterHint')}</p>
        {fresh && !start.data ? (
          <Button busy={start.isPending} onClick={() => start.mutate(undefined as never)}>
            {t('start')}
          </Button>
        ) : null}
        {start.data ? (
          <div className="space-y-2">
            <img src={start.data.qr} alt="" className="mx-auto size-56 rounded-xl bg-white" />
            <p className="text-sm text-muted">{t('manual')}</p>
            <code className="block rounded-lg bg-sunk p-2 text-sm break-all" dir="ltr">
              {start.data.secret}
            </code>
          </div>
        ) : null}
        {!fresh || start.data ? (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              verify.mutate({ code }, { onSuccess: () => onDone?.(), onSettled: () => setCode('') });
            }}
          >
            <TextField
              label={t('code')}
              inputMode="numeric"
              autoComplete="one-time-code"
              dir="ltr"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            />
            {verify.isError ? (
              <ErrorNote
                message={
                  verify.error instanceof ApiError && verify.error.code === 'UNAUTHENTICATED' ? t('wrong') : t('wrong')
                }
              />
            ) : null}
            <Button type="submit" size="lg" className="w-full" disabled={code.length !== 6} busy={verify.isPending}>
              {t('verify')}
            </Button>
          </form>
        ) : null}
      </Card>
    </main>
  );
}

function Shell({ view, product: _product, children }: { view: View; product: string; children: ReactNode }) {
  const t = useTranslations('platform');
  const onLogout = useLogout('/platform/login');
  const ts = useTranslations('staff');
  const me = usePlatformQuery('platform.me');
  const [mfa, setMfa] = useState(false);
  if (mfa) return <SecondStep fresh onDone={() => setMfa(false)} />;
  const active =
    view.page === 'restaurant' || view.page === 'create' || view.page === 'trial' ? 'restaurants' : view.page;
  return (
    <div className="min-h-dvh bg-paper text-ink">
      <header className="sticky top-0 z-30 border-b border-line bg-card">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-2 px-4 py-2">
          <p className="me-4 flex items-center gap-2 font-bold">
            <Brand height={26} />
            <span className="font-normal text-muted">{t('title')}</span>
          </p>
          <nav aria-label={t('title')} className="flex flex-1 gap-1 overflow-x-auto">
            {NAV.map((n) => (
              <Link
                key={n.page}
                href={n.href}
                aria-current={active === n.page ? 'page' : undefined}
                className={cn(
                  'press flex min-h-11 shrink-0 items-center gap-2 rounded-xl px-3 text-sm font-semibold',
                  active === n.page ? 'bg-brand-soft text-brand-strong' : 'text-muted hover:bg-sunk',
                )}
              >
                <n.icon className="size-5" aria-hidden />
                {t(`nav.${n.page}`)}
              </Link>
            ))}
          </nav>
          <LanguageToggle />
          <Button variant="ghost" size="sm" className="min-h-11" onClick={onLogout}>
            {ts('logout')}
          </Button>
        </div>
      </header>
      {me.data && me.data.totp === 'none' ? (
        <div className="flex flex-wrap items-center justify-center gap-3 bg-s-prep-soft px-4 py-2 text-s-prep">
          <span className="text-sm font-semibold">{t('mfa.optional')}</span>
          <Button size="sm" variant="secondary" className="min-h-9" onClick={() => setMfa(true)}>
            {t('mfa.setup')}
          </Button>
        </div>
      ) : null}
      <main className="mx-auto max-w-7xl p-4 pb-16">{children}</main>
    </div>
  );
}
