'use client';

import { useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';

import { Button, Card, ErrorNote, Segmented, TextField } from '@/components/ui';
import { LanguageToggle } from '@/components/language';

export function LoginForm({ next, product }: { next: string; product: string }) {
  const t = useTranslations('staff');
  const te = useTranslations('errors');
  const [mode, setMode] = useState<'email' | 'username'>('email');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(mode === 'email' ? { email: f.email, password: f.password } : { org: f.org, username: f.username, password: f.password }) });
      if (res.ok) {
        window.location.assign(next);
        return;
      }
      const code = ((await res.json().catch(() => null)) as { error?: { code?: string } } | null)?.error?.code ?? 'INTERNAL';
      setError(code === 'UNAUTHENTICATED' || code === 'VALIDATION' ? t('loginFailed') : te.has(code) ? te(code) : te('INTERNAL'));
    } catch {
      setError(te('NETWORK'));
    }
    setBusy(false);
  }

  return (
    <div className="w-full max-w-sm">
      <div className="mb-6 flex items-center justify-between gap-3">
        <p className="font-display text-xl font-bold text-brand-strong">{product}</p>
        <LanguageToggle />
      </div>
      <Card className="p-6">
        <h1 className="text-2xl font-bold">{t('loginTitle')}</h1>
        <p className="mt-1 mb-5 text-sm text-muted">{t('loginHint')}</p>
        <Segmented
          label={t('loginTitle')}
          value={mode}
          onChange={setMode}
          options={[
            { value: 'email', label: t('withEmail') },
            { value: 'username', label: t('withUsername') },
          ]}
          className="mb-5"
        />
        <form onSubmit={submit} className="space-y-4">
          {mode === 'email' ? (
            <TextField key="email" label={t('email')} name="email" type="email" autoComplete="username" required dir="ltr" />
          ) : (
            <>
              <TextField key="org" label={t('restaurantCode')} name="org" autoCapitalize="none" autoComplete="organization" required dir="ltr" />
              <TextField key="username" label={t('username')} name="username" autoCapitalize="none" autoComplete="username" required dir="ltr" />
            </>
          )}
          <TextField label={t('password')} name="password" type="password" autoComplete="current-password" required dir="ltr" />
          {error ? <ErrorNote message={error} /> : null}
          <Button type="submit" size="lg" busy={busy} className="w-full">
            {t('login')}
          </Button>
        </form>
      </Card>
    </div>
  );
}
