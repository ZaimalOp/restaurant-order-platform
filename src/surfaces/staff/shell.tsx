'use client';

import {
  BarChart3,
  ChefHat,
  ConciergeBell,
  Landmark,
  Lock,
  Menu as MenuIcon,
  Settings2,
  ShieldCheck,
  Store,
  Table2,
  Wallet,
  Wifi,
  WifiOff,
  X,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState, type ReactNode } from 'react';

import { TabGlide } from '@/components/motion';
import { Button, cn, EmptyState, ErrorNote, Pill, SkeletonList } from '@/components/ui';
import { LanguageToggle } from '@/components/language';
import { ApiError, useErrorText, useQueuedCount, useStaffApi, useStaffCommand, useStaffQuery } from '@/core/client/api';
import { useLink } from '@/core/client/realtime';
import { Look } from '@/core/client/scheme';
import { designCss, kitchenCss } from '@/modules/config/client';
import { ClockButton } from './clock-button';
import { TwoStepButton } from './two-step';
import { useLogout } from './logout';

// ── Connection state (§11.1) ────────────────────────────────────────────────
export function LinkPill() {
  const { link } = useLink();
  const t = useTranslations('staff');
  if (link === 'live') {
    return (
      <Pill tone="ready" icon={Wifi}>
        {t('live')}
      </Pill>
    );
  }
  return (
    <Pill tone={link === 'polling' ? 'prep' : 'alert'} icon={WifiOff}>
      {link === 'polling' ? t('polling') : t('reconnecting')}
    </Pill>
  );
}

/**
 * Without internet (D-72): the screen keeps showing what it had, and safe actions wait on the device. This says so,
 * with how many are waiting, until they have all been sent.
 */
function OfflineBanner() {
  const t = useTranslations('staff');
  const waiting = useQueuedCount();
  const [online, setOnline] = useState(true);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    update();
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  if (online && !waiting) return null;
  return (
    <div
      role="status"
      className={cn('px-4 py-2 text-center font-semibold text-white', online ? 'bg-s-prep' : 'bg-s-alert')}
    >
      {online ? t('offline.sending', { n: waiting }) : t('offline.off', { n: waiting })}
    </div>
  );
}

export function StaleBanner() {
  const { link, staleSince } = useLink();
  const t = useTranslations('staff');
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (link === 'live' || !staleSince) return;
    const i = setInterval(() => setSeconds(Math.round((Date.now() - staleSince) / 1000)), 1000);
    return () => clearInterval(i);
  }, [link, staleSince]);
  if (link === 'live' || !staleSince || seconds < 10) return null;
  return (
    <div role="alert" className="bg-s-alert px-4 py-2 text-center font-semibold text-white">
      {t('stale', { s: seconds })}
    </div>
  );
}

type Screen = 'kitchen' | 'waiter' | 'cashier' | 'floor' | 'admin' | 'reports' | 'office' | 'clock' | 'safety';
const SCREENS: { key: Exclude<Screen, 'reports' | 'clock'>; icon: LucideIcon; need: string }[] = [
  { key: 'floor', icon: Table2, need: 'task.assign' },
  { key: 'kitchen', icon: ChefHat, need: 'kitchen.view' },
  { key: 'waiter', icon: ConciergeBell, need: 'task.view' },
  { key: 'cashier', icon: Wallet, need: 'payment.record' },
  { key: 'admin', icon: Settings2, need: 'menu.edit' },
  { key: 'office', icon: Landmark, need: 'finance.manage' },
  { key: 'safety', icon: ShieldCheck, need: 'kitchen.update' },
];

/** How this restaurant wants its kitchen screen (D-92): dark unless it chose light. */
export function useKitchenDark(): boolean {
  const me = useStaffQuery('me.branch', undefined, { staleTime: 60_000 });
  return me.data?.kitchen.theme !== 'light';
}

/** Navigation shows only screens this person may use. Inside a demo pane the chrome is hidden. */
export function StaffShell({
  screen,
  need,
  children,
}: {
  screen: Screen;
  need: string;
  children: ReactNode;
}) {
  const t = useTranslations('staff');
  const onLogout = useLogout();
  const pane = useStaffApi().pane;
  // Staff screens open without internet once visited (D-72). Development keeps the network only.
  useEffect(() => {
    if (pane || process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }, [pane]);
  const errText = useErrorText();
  const api = useStaffApi();
  const path = usePathname();
  const me = useStaffQuery('me.branch', undefined, { staleTime: 60_000 });
  const brand = me.data?.brand;
  const kitchen = screen === 'kitchen' ? me.data?.kitchen : undefined;
  const dark = screen === 'kitchen' && kitchen?.theme !== 'light';
  const look = (
    <Look
      scheme={brand ? { ...brand.scheme, surface: kitchen && !dark && brand.scheme.surface === 'dark' ? 'light' : brand.scheme.surface } : null}
      css={`${brand ? designCss(brand.look, true) : ''}${kitchen ? kitchenCss(kitchen) : ''}`}
    />
  );
  const org = useStaffQuery('me.org', undefined, { staleTime: 300_000, enabled: !api.pane });
  const [open, setOpen] = useState(false);
  const nav = useRef<HTMLElement>(null);

  if (me.isPending) {
    return (
      <div className={cn('min-h-dvh bg-paper p-6 text-ink', dark && 'kds')}>
        <SkeletonList />
      </div>
    );
  }
  if (me.isError && me.error instanceof ApiError && me.error.code === 'MFA_REQUIRED') {
    if (typeof window !== 'undefined') window.location.replace('/app/login');
    return <SkeletonList className="m-4" />;
  }
  if (me.isError) {
    return (
      <div className={cn('min-h-dvh bg-paper p-6 text-ink', dark && 'kds')}>
        <ErrorNote message={errText(me.error)} onRetry={() => void me.refetch()} />
      </div>
    );
  }
  const perms = new Set(me.data.permissions);
  const base = `/app/${api.org}/${api.branch}`;
  const allowed = perms.has(need);
  const links = SCREENS.filter((s) => perms.has(s.need) && (s.key !== 'safety' || me.data.features.safety));

  return (
    <div className={cn('flex min-h-dvh flex-col bg-paper text-ink', dark && 'kds')}>
      {look}
      {me.data.support ? (
        <div className="bg-s-hold px-4 py-1.5 text-center text-sm font-semibold text-white">{t('support')}</div>
      ) : null}
      {me.data.org.status === 'suspended' ? (
        <div className="bg-s-alert px-4 py-1.5 text-center text-sm font-semibold text-white">{t('suspended')}</div>
      ) : null}
      <OfflineBanner />
      <StaleBanner />
      {api.pane ? null : (
        <header className="no-print sticky top-0 z-30 border-b border-line bg-card/92 shadow-lift-1 backdrop-blur-lg">
          <div className="flex items-center gap-2 px-3 py-2 sm:px-4">
            {brand?.logo ? <img src={brand.logo} alt="" className="size-10 shrink-0 rounded-xl object-cover" /> : null}
            <div className="min-w-0 flex-1 xl:flex-none">
              <p dir="auto" className="w-fit max-w-full truncate font-display text-lg leading-tight font-extrabold tracking-tight">
                {me.data.org.name}
              </p>
              <BranchSwitcher
                branches={org.data?.branches ?? []}
                current={api.branch}
                screen={screen}
                org={api.org}
                label={me.data.branch.name}
              />
            </div>
            <nav ref={nav} className="relative mx-auto hidden items-center gap-1 xl:flex" aria-label={t('menu')}>
              <TabGlide strip={nav} active={path} className="rounded-xl bg-brand-soft" />
              {links.map((s) => (
                <NavLink
                  key={s.key}
                  href={`${base}/${s.key}`}
                  icon={s.icon}
                  active={path.startsWith(`${base}/${s.key}`)}
                  label={t(`nav.${s.key}`)}
                />
              ))}
              {perms.has('analytics.view') && me.data.flags['analytics.reports'] ? (
                <NavLink
                  href={`${base}/reports`}
                  icon={BarChart3}
                  active={path.startsWith(`${base}/reports`)}
                  label={t('nav.reports')}
                />
              ) : null}
              {perms.has('org.settings.edit') ? (
                <NavLink href={`/app/${api.org}/admin`} icon={Store} active={false} label={t('nav.orgAdmin')} />
              ) : null}
            </nav>
            <div className="ms-auto flex items-center gap-2">
              <span className="hidden lg:block">
                <LinkPill />
              </span>
              <span className="lg:hidden">
                <LinkDot />
              </span>
              <button
                type="button"
                className="press grid size-11 place-items-center rounded-xl hover:bg-sunk"
                aria-expanded={open}
                aria-label={t('menu')}
                onClick={() => setOpen(!open)}
              >
                {open ? <X className="size-5" aria-hidden /> : <MenuIcon className="size-5" aria-hidden />}
              </button>
            </div>
          </div>
          {open ? (
            <div className="enter border-t border-line px-4 py-3">
              <nav className="mb-3 grid grid-cols-2 gap-2 xl:hidden" aria-label={t('menu')}>
                {links.map((s) => (
                  <NavLink
                    key={s.key}
                    href={`${base}/${s.key}`}
                    icon={s.icon}
                    active={path.startsWith(`${base}/${s.key}`)}
                    label={t(`nav.${s.key}`)}
                    wide
                  />
                ))}
                {perms.has('analytics.view') ? (
                  <NavLink
                    href={`${base}/reports`}
                    icon={BarChart3}
                    active={path.startsWith(`${base}/reports`)}
                    label={t('nav.reports')}
                    wide
                  />
                ) : null}
                {perms.has('org.settings.edit') ? (
                  <NavLink href={`/app/${api.org}/admin`} icon={Store} active={false} label={t('nav.orgAdmin')} wide />
                ) : null}
              </nav>
              <div className="flex flex-wrap items-center gap-2">
                <p className="me-auto text-sm text-muted">{me.data.actor.name}</p>
                <LanguageToggle />
                <PinControls hasPin={me.data.hasPin} />
                {me.data.actor.role !== 'kitchen_device' && me.data.actor.role !== 'support' ? <TwoStepButton /> : null}
                {me.data.actor.role !== 'kitchen_device' && me.data.actor.role !== 'support' ? <ClockButton /> : null}
                <Button variant="secondary" onClick={onLogout}>
                  {t('logout')}
                </Button>
              </div>
            </div>
          ) : null}
        </header>
      )}
      <IdleLock
        minutes={
          screen === 'cashier' ||
          screen === 'floor' ||
          screen === 'admin' ||
          screen === 'reports' ||
          screen === 'office'
            ? me.data.autoLockMinutes
            : 0
        }
        hasPin={me.data.hasPin && !api.pane}
      />
      <main className="enter flex min-h-0 flex-1 flex-col">
        {allowed ? children : <EmptyState icon={Lock} title={t('denied')} hint={t('deniedHint')} />}
      </main>
    </div>
  );
}

function LinkDot() {
  const { link } = useLink();
  const t = useTranslations('staff');
  const label = link === 'live' ? t('live') : link === 'polling' ? t('polling') : t('reconnecting');
  const Icon = link === 'live' ? Wifi : WifiOff;
  return (
    <span
      role="status"
      aria-label={label}
      title={label}
      className={cn(
        'grid size-11 place-items-center',
        link === 'live' ? 'text-s-ready' : link === 'polling' ? 'text-s-prep' : 'text-s-alert',
      )}
    >
      <Icon className="size-5" aria-hidden />
    </span>
  );
}

function NavLink({
  href,
  icon: Icon,
  label,
  active,
  wide,
}: {
  href: string;
  icon: LucideIcon;
  label: string;
  active: boolean;
  wide?: boolean;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? 'page' : undefined}
      data-active={active}
      className={cn(
        'press relative flex min-h-11 items-center gap-2 rounded-xl px-3 text-sm font-semibold',
        active ? 'text-brand-strong' : 'text-muted hover:text-ink',
        wide && 'border border-line',
        wide && active && 'bg-brand-soft',
      )}
    >
      <Icon className={cn('size-5 shrink-0', active && 'nav-hop')} aria-hidden />
      {label}
    </Link>
  );
}

function BranchSwitcher({
  branches,
  current,
  screen,
  org,
  label,
}: {
  branches: { slug: string; name: string }[];
  current: string;
  screen: string;
  org: string;
  label: string;
}) {
  const t = useTranslations('staff');
  const router = useRouter();
  if (branches.length < 2) return <p className="truncate text-sm text-muted">{label}</p>;
  return (
    <select
      aria-label={t('branch')}
      value={current}
      onChange={(e) => router.push(`/app/${org}/${e.target.value}/${screen}`)}
      className="max-w-full rounded-lg bg-transparent py-0.5 text-sm text-muted"
    >
      {branches.map((b) => (
        <option key={b.slug} value={b.slug}>
          {b.name}
        </option>
      ))}
    </select>
  );
}

// ── PIN lock (§6.1) ─────────────────────────────────────────────────────────
const LOCK_EVENT = 'staff-lock-now';

function PinControls({ hasPin }: { hasPin: boolean }) {
  const t = useTranslations('staff.lock');
  const errText = useErrorText();
  const [setting, setSetting] = useState(false);
  const [pin, setPin] = useState('');
  const set = useStaffCommand('me.setPin', {
    invalidate: ['me.branch'],
    onDone: () => {
      setSetting(false);
      setPin('');
    },
  });
  if (hasPin && !setting) {
    return (
      <Button variant="secondary" icon={Lock} onClick={() => window.dispatchEvent(new Event(LOCK_EVENT))}>
        {t('now')}
      </Button>
    );
  }
  if (!setting) {
    return (
      <Button variant="secondary" icon={Lock} onClick={() => setSetting(true)}>
        {t('set')}
      </Button>
    );
  }
  return (
    <form
      className="flex items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        set.mutate({ pin });
      }}
    >
      <label className="sr-only" htmlFor="new-pin">
        {t('pin')}
      </label>
      <input
        id="new-pin"
        inputMode="numeric"
        type="password"
        autoComplete="new-password"
        value={pin}
        onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
        className="min-h-11 w-28 rounded-xl border border-line-strong bg-card px-3 text-center tracking-widest"
      />
      <Button type="submit" disabled={pin.length < 4} busy={set.isPending}>
        {t('set')}
      </Button>
      {set.isError ? <span className="text-sm text-s-alert">{errText(set.error)}</span> : null}
    </form>
  );
}

/** Covers the screen after idle time. It protects an unattended till; the server still checks every action. */
function IdleLock({ minutes, hasPin }: { minutes: number; hasPin: boolean }) {
  const t = useTranslations('staff.lock');
  const errText = useErrorText();
  const [locked, setLocked] = useState(false);
  const [pin, setPin] = useState('');
  const [wrong, setWrong] = useState<string | null>(null);
  const check = useStaffCommand('me.checkPin');
  useEffect(() => {
    if (!hasPin) return;
    const lock = () => setLocked(true);
    window.addEventListener(LOCK_EVENT, lock);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const reset = () => {
      if (timer) clearTimeout(timer);
      if (minutes > 0) timer = setTimeout(lock, minutes * 60_000);
    };
    const events = ['pointerdown', 'keydown', 'touchstart'] as const;
    events.forEach((e) => window.addEventListener(e, reset, { passive: true }));
    reset();
    return () => {
      window.removeEventListener(LOCK_EVENT, lock);
      events.forEach((e) => window.removeEventListener(e, reset));
      if (timer) clearTimeout(timer);
    };
  }, [minutes, hasPin]);
  if (!locked) return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('title')}
      className="tile fixed inset-0 z-[70] grid place-items-center p-4 text-white"
    >
      <form
        className="enter-pop w-full max-w-xs space-y-4 text-center"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            const r = await check.mutateAsync({ pin });
            if (r.ok) {
              setLocked(false);
              setWrong(null);
            } else setWrong(t('wrong'));
          } catch (err) {
            setWrong(errText(err));
          }
          setPin('');
        }}
      >
        <Lock className="mx-auto size-10" aria-hidden />
        <p className="text-xl font-bold">{t('title')}</p>
        <label htmlFor="unlock-pin" className="block">
          {t('hint')}
        </label>
        <input
          id="unlock-pin"
          autoFocus
          inputMode="numeric"
          type="password"
          autoComplete="off"
          value={pin}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
          className="min-h-14 w-full rounded-xl border border-white/40 bg-transparent text-center text-2xl tracking-[0.5em]"
        />
        {wrong ? <p role="alert">{wrong}</p> : null}
        <Button type="submit" size="lg" className="w-full" disabled={pin.length < 4} busy={check.isPending}>
          {t('unlock')}
        </Button>
      </form>
    </div>
  );
}
