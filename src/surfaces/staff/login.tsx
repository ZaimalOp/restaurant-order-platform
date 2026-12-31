'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useState, type CSSProperties, type FormEvent } from 'react';

import { Button, Card, ErrorNote, Segmented, TextField } from '@/components/ui';
import { LanguageToggle } from '@/components/language';
import { Brand } from '@/components/brand';
import { Glow } from '@/components/glow';
import { whatsappHref } from '@/core/contact';

/**
 * The two doors (D-87): `area="staff"` is the restaurant login (email, or restaurant code and username);
 * `area="platform"` is the founder console's own login, email only, which lets in platform staff alone.
 */
export function LoginForm({
  next,
  product,
  codeStep = false,
  area = 'staff',
}: {
  next: string;
  product: string;
  codeStep?: boolean;
  area?: 'staff' | 'platform';
}) {
  const founder = area === 'platform';
  const t = useTranslations('staff');
  const te = useTranslations('errors');
  const [mode, setMode] = useState<'email' | 'username'>('email');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needCode, setNeedCode] = useState(codeStep);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(
          founder
            ? { email: f.email, password: f.password, area: 'platform' }
            : mode === 'email'
              ? { email: f.email, password: f.password }
              : { org: f.org, username: f.username, password: f.password },
        ),
      });
      if (res.ok) {
        const body = (await res.json().catch(() => null)) as { data?: { code?: boolean } } | null;
        if (body?.data?.code) {
          setNeedCode(true);
          setBusy(false);
          return;
        }
        window.location.assign(next);
        return;
      }
      const code =
        ((await res.json().catch(() => null)) as { error?: { code?: string } } | null)?.error?.code ?? 'INTERNAL';
      setError(
        code === 'UNAUTHENTICATED' || code === 'VALIDATION'
          ? t('loginFailed')
          : te.has(code)
            ? te(code)
            : te('INTERNAL'),
      );
    } catch {
      setError(te('NETWORK'));
    }
    setBusy(false);
  }

  return (
    <div className="w-full max-w-md">
      <Glow className="-z-10" />
      <div className="enter mb-6 flex items-center justify-between gap-3">
        <Brand tone="light" height={40} />
        <LanguageToggle />
      </div>
      <Card
        className="enter-pop rounded-[2rem] border-transparent p-7 shadow-lift-3"
        style={{ '--i': 2 } as CSSProperties}
      >
        {needCode ? (
          <CodeStep next={next} />
        ) : (
          <>
            <h1 className="font-display text-3xl font-extrabold tracking-tight">
              {founder ? t('founderLogin.title') : t('loginTitle')}
            </h1>
            <p className="mt-1 mb-5 text-sm text-muted">
              {founder ? t('founderLogin.hint', { product }) : t('loginHint')}
            </p>
            {founder ? null : (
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
            )}
            <form onSubmit={submit} className="space-y-4">
              {mode === 'email' ? (
                <TextField
                  key="email"
                  label={t('email')}
                  name="email"
                  type="email"
                  autoComplete="username"
                  required
                  dir="ltr"
                />
              ) : (
                <>
                  <TextField
                    key="org"
                    label={t('restaurantCode')}
                    name="org"
                    autoCapitalize="none"
                    autoComplete="organization"
                    required
                    dir="ltr"
                  />
                  <TextField
                    key="username"
                    label={t('username')}
                    name="username"
                    autoCapitalize="none"
                    autoComplete="username"
                    required
                    dir="ltr"
                  />
                </>
              )}
              <TextField
                label={t('password')}
                name="password"
                type="password"
                autoComplete="current-password"
                required
                dir="ltr"
              />
              {error ? <ErrorNote message={error} /> : null}
              <Button type="submit" size="lg" busy={busy} className="w-full">
                {t('login')}
              </Button>
            </form>
            {founder ? (
              <div className="mt-4 space-y-3 text-sm">
                <p className="text-muted">{t('founderLogin.secondStep')}</p>
                <Link href="/app/login" className="font-semibold text-brand-strong underline">
                  {t('founderLogin.staffLink')}
                </Link>
              </div>
            ) : (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-sm">
                {mode === 'email' ? (
                  <Link href="/app/forgot" className="font-semibold text-brand-strong underline">
                    {t('signup.forgotLink')}
                  </Link>
                ) : (
                  <span className="text-muted">{t('signup.staffForgot')}</span>
                )}
                <a href={whatsappHref(t('signup.demoMessage')) ?? '/'} className="font-semibold text-brand-strong underline">
                  {t('signup.newRestaurant')}
                </a>
              </div>
            )}
          </>
        )}
      </Card>
    </div>
  );
}

/** The second step (D-83): the 6-digit code from the authenticator app, once a month on each device. */
function CodeStep({ next }: { next: string }) {
  const t = useTranslations('staff.twoStep');
  const te = useTranslations('errors');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/auth/code', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code }),
      });
      if (res.ok) {
        window.location.assign(next);
        return;
      }
      const c =
        ((await res.json().catch(() => null)) as { error?: { code?: string } } | null)?.error?.code ?? 'INTERNAL';
      setError(c === 'WRONG_PIN' || c === 'VALIDATION' ? t('wrong') : te.has(c) ? te(c) : te('INTERNAL'));
    } catch {
      setError(te('NETWORK'));
    }
    setCode('');
    setBusy(false);
  }
  return (
    <form onSubmit={submit} className="space-y-4">
      <h1 className="font-display text-3xl font-extrabold tracking-tight">{t('loginTitle')}</h1>
      <p className="text-sm text-muted">{t('loginHint')}</p>
      <TextField
        label={t('code')}
        name="code"
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9]{6}"
        maxLength={6}
        required
        dir="ltr"
        autoFocus
        value={code}
        onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
      />
      {error ? <ErrorNote message={error} /> : null}
      <Button type="submit" size="lg" busy={busy} disabled={code.length !== 6} className="w-full">
        {t('continue')}
      </Button>
      <p className="text-sm text-muted">{t('lostPhone')}</p>
      <button
        type="button"
        className="text-sm font-semibold text-brand-strong underline"
        onClick={async () => {
          await fetch('/api/auth/logout', { method: 'POST' }).catch(() => null);
          window.location.replace('/app/login');
        }}
      >
        {t('otherAccount')}
      </button>
    </form>
  );
}
