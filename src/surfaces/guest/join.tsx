'use client';

import { KeyRound, UsersRound } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';

import { Button, cn, Input } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { GuestError, guestCommand, type State } from './api';

/** This phone scanned a table that is open already (D-90). With the code it is in at once; without, a waiter says yes. */
export function JoinTable({ token, state, refresh, className }: { token: string; state: State; refresh: () => Promise<void>; className?: string }) {
  const t = useTranslations('guest.join');
  const te = useTranslations('errors');
  const id = useId();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!state.canJoin) return null;
  const waiting = state.orders.some((o) => o.status === 'PENDING_APPROVAL');
  return (
    <form
      className={cn('enter rounded-3xl border border-line bg-card p-4 shadow-lift-1', className)}
      aria-labelledby={`${id}-h`}
      onSubmit={async (e) => {
        e.preventDefault();
        if (code.length !== 4 || busy) return;
        setBusy(true);
        setError(null);
        try {
          const r = await guestCommand<{ orders: number }>(token, 'join', { code });
          toast(r.orders ? t('joinedSent') : t('joined'), 'ok');
        } catch (err) {
          const key = err instanceof GuestError ? err.code : 'INTERNAL';
          setError(te.has(key) ? te(key) : te('INTERNAL'));
          if (key === 'WRONG_CODE') setCode('');
        }
        await refresh();
        setBusy(false);
      }}
    >
      <h2 id={`${id}-h`} className="flex items-center gap-2 font-bold">
        <UsersRound className="size-5 shrink-0 text-brand-strong" aria-hidden />
        {t('title')}
      </h2>
      <p id={`${id}-d`} className="mt-1 text-sm text-muted">
        {waiting ? t('hintWaiting') : t('hint')}
      </p>
      <div className="mt-3 flex gap-2">
        <Input
          aria-label={t('code')}
          aria-describedby={error ? `${id}-e` : `${id}-d`}
          aria-invalid={error ? true : undefined}
          className="w-36 flex-none text-center font-mono text-2xl font-bold tracking-[0.3em]"
          dir="ltr"
          inputMode="numeric"
          autoComplete="off"
          maxLength={4}
          placeholder="••••"
          value={code}
          onChange={(e) => {
            setError(null);
            setCode(e.target.value.replace(/\D/g, '').slice(0, 4));
          }}
        />
        <Button type="submit" className="flex-1" busy={busy} disabled={code.length !== 4}>
          {t('button')}
        </Button>
      </div>
      {error ? (
        <p id={`${id}-e`} role="alert" className="mt-2 text-sm font-semibold text-s-alert">
          {error}
        </p>
      ) : null}
    </form>
  );
}

/** For the friends at the table: shown only on phones that are in. */
export function TableCode({ code }: { code: string }) {
  const t = useTranslations('guest.join');
  return (
    <section className="mb-4 flex items-center gap-4 rounded-3xl border border-line bg-card p-4 shadow-lift-1" aria-labelledby="table-code-h">
      <KeyRound className="size-6 shrink-0 text-brand-strong" aria-hidden />
      <div className="min-w-0 flex-1">
        <h2 id="table-code-h" className="font-bold">
          {t('yourCode')}
        </h2>
        <p className="text-sm text-muted">{t('yourCodeHint')}</p>
      </div>
      <p className="font-mono text-3xl font-extrabold tracking-widest tnum" dir="ltr">
        {code}
      </p>
    </section>
  );
}
