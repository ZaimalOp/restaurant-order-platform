'use client';

import { Delete, LogIn, LogOut, UserRound } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';

import { Button, cn, EmptyState, ErrorNote, SkeletonList } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useErrorText, useStaffCommand, useStaffQuery } from '@/core/client/api';
import { formatTime } from '@/core/i18n/dates';
import { StaffShell } from './shell';

/**
 * The shared clock-in screen (D-77), for a tablet by the door: tap your name, type your own PIN, and you are in
 * (or out). Five wrong PINs lock that person's PIN for five minutes.
 */
export function ClockScreen() {
  return (
    <StaffShell screen="clock" need="menu.view">
      <Board />
    </StaffShell>
  );
}

function Board() {
  const t = useTranslations('staff.clock');
  const locale = useLocale();
  const errText = useErrorText();
  const me = useStaffQuery('me.branch', undefined, { staleTime: 60_000 });
  const tz = me.data?.branch.timezone ?? 'Asia/Karachi';
  const q = useStaffQuery('clock.board', undefined, { refetchInterval: 20_000 });
  const clock = useStaffCommand('clock.pin', { invalidate: ['clock.board', 'clock.me'] });
  const [who, setWho] = useState<string | null>(null);
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  // A tablet left with someone's name open goes back to the list.
  useEffect(() => {
    if (!who) return;
    const id = setTimeout(() => (setWho(null), setPin(''), setError(null)), 45_000);
    return () => clearTimeout(id);
  }, [who, pin]);
  if (q.isPending) return <SkeletonList className="m-4" />;
  if (!q.data) return <ErrorNote className="m-4" message={errText(q.error)} onRetry={() => void q.refetch()} />;
  const person = q.data.people.find((p) => p.userId === who);
  const submit = (value: string) => {
    if (!person || value.length < 4) return;
    setError(null);
    clock.mutate(
      { userId: person.userId, pin: value },
      {
        onSuccess: (r) => {
          toast(
            r.state === 'in'
              ? t('welcome', { name: person.name, time: r.at ? formatTime(r.at, locale, tz) : '' })
              : t('bye', { name: person.name, time: r.at ? formatTime(r.at, locale, tz) : '' }),
          );
          setWho(null);
          setPin('');
        },
        onError: (e) => {
          setPin('');
          setError(errText(e));
        },
      },
    );
  };
  const press = (d: string) => {
    if (clock.isPending) return;
    const next = (pin + d).slice(0, 6);
    setPin(next);
    if (next.length === 6) submit(next);
  };
  return (
    <main className="mx-auto w-full max-w-4xl p-4 pb-16">
      <h1 className="font-display text-3xl font-extrabold tracking-tight">{t('title')}</h1>
      <p className="mb-5 text-muted">{t('hint')}</p>
      {!person ? (
        q.data.people.length ? (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {q.data.people.map((p) => (
              <li key={p.userId}>
                <button
                  type="button"
                  onClick={() => (setWho(p.userId), setPin(''), setError(null))}
                  className={cn(
                    'press flex min-h-28 w-full flex-col items-center justify-center gap-1 rounded-2xl border-2 p-3 text-center',
                    p.inSince ? 'border-s-ready bg-s-ready-soft' : 'border-line bg-card',
                  )}
                >
                  <UserRound className={cn('size-7', p.inSince ? 'text-s-ready' : 'text-muted')} aria-hidden />
                  <span className="text-lg font-bold">{p.name}</span>
                  <span className="text-sm text-muted">
                    {p.inSince ? t('inSince', { time: formatTime(p.inSince, locale, tz) }) : t('notIn')}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon={UserRound} title={t('noStaff')} />
        )
      ) : (
        <section className="mx-auto max-w-xs text-center" aria-labelledby="pin-h">
          <h2 id="pin-h" className="text-2xl font-extrabold">
            {person.name}
          </h2>
          <p className="mb-4 flex items-center justify-center gap-2 font-semibold">
            {person.inSince ? <LogOut className="size-5" aria-hidden /> : <LogIn className="size-5" aria-hidden />}
            {person.inSince ? t('typeToLeave') : t('typeToStart')}
          </p>
          {!person.hasPin ? (
            <p className="mb-4 rounded-xl bg-s-hold-soft p-3 text-sm font-semibold">{t('noPin')}</p>
          ) : null}
          <p className="mb-4 h-10 font-mono text-4xl tracking-[0.5em]" aria-live="polite" aria-label={t('digits', { n: pin.length })}>
            {'•'.repeat(pin.length)}
          </p>
          {error ? (
            <p role="alert" className="mb-3 font-semibold text-s-alert">
              {error}
            </p>
          ) : null}
          <div className="grid grid-cols-3 gap-3">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
              <button key={d} type="button" onClick={() => press(d)} className="press min-h-16 rounded-2xl border border-line bg-card text-2xl font-bold">
                {d}
              </button>
            ))}
            <button type="button" aria-label={t('back')} onClick={() => setPin(pin.slice(0, -1))} className="press grid min-h-16 place-items-center rounded-2xl text-muted">
              <Delete className="size-6" aria-hidden />
            </button>
            <button type="button" onClick={() => press('0')} className="press min-h-16 rounded-2xl border border-line bg-card text-2xl font-bold">
              {'0'}
            </button>
            <Button className="min-h-16" busy={clock.isPending} disabled={pin.length < 4} onClick={() => submit(pin)}>
              {t('ok')}
            </Button>
          </div>
          <Button variant="ghost" className="mt-4" onClick={() => (setWho(null), setPin(''), setError(null))}>
            {t('notMe')}
          </Button>
        </section>
      )}
    </main>
  );
}

/** Clock in or out from your own phone (D-77), in the staff menu. */
export function ClockButton() {
  const t = useTranslations('staff.clock');
  const locale = useLocale();
  const errText = useErrorText();
  const me = useStaffQuery('clock.me', undefined, { staleTime: 30_000 });
  const opts = { invalidate: ['clock.me', 'clock.board'] as const };
  const clockIn = useStaffCommand('clock.in', { invalidate: [...opts.invalidate] });
  const clockOut = useStaffCommand('clock.out', { invalidate: [...opts.invalidate] });
  if (!me.data) return null;
  const shift = me.data.shift;
  return shift ? (
    <Button
      variant="secondary"
      icon={LogOut}
      busy={clockOut.isPending}
      onClick={() => clockOut.mutate(undefined, { onSuccess: () => toast(t('clockedOut')), onError: (e) => toast(errText(e), 'error') })}
    >
      {t('clockOutSince', { time: formatTime(shift.clockIn, locale) })}
    </Button>
  ) : (
    <Button
      variant="secondary"
      icon={LogIn}
      busy={clockIn.isPending}
      onClick={() => clockIn.mutate(undefined, { onSuccess: () => toast(t('clockedIn')), onError: (e) => toast(errText(e), 'error') })}
    >
      {t('clockIn')}
    </Button>
  );
}
