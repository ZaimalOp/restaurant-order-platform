'use client';

import { MessageCircle } from 'lucide-react';

import { Brand } from '@/components/brand';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useState, type CSSProperties, type FormEvent, type ReactNode } from 'react';

import { Button, Card, ErrorNote, Field, Select, TextField } from '@/components/ui';
import { LanguageToggle } from '@/components/language';
import { PlaceFields, usePlaceHere, type Place } from '@/components/region-fields';
import { Glow } from '@/components/glow';
import { whatsappHref } from '@/core/contact';
import { COUNTRIES } from '@/core/region';

const KINDS = ['cafe_simple', 'restaurant_stations', 'qr_repeat_orders', 'staff_controlled'] as const;

/** The same backdrop and card as the login page. */
function Frame({
  product,
  title,
  hint,
  children,
}: {
  product: string;
  title: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="w-full max-w-lg">
      <Glow className="-z-10" />
      <div className="enter mb-6 flex items-center justify-between gap-3">
        <Link href="/" aria-label={product}>
          <Brand tone="light" height={40} decorative />
        </Link>
        <LanguageToggle />
      </div>
      <Card
        className="enter-pop rounded-[2rem] border-transparent p-7 shadow-lift-3"
        style={{ '--i': 2 } as CSSProperties}
      >
        <h1 className="font-display text-3xl font-extrabold tracking-tight">{title}</h1>
        {hint ? <p className="mt-1 mb-5 text-sm text-muted">{hint}</p> : <div className="mb-5" />}
        {children}
      </Card>
    </div>
  );
}

function useErrorMessage() {
  const t = useTranslations('staff.signup');
  const te = useTranslations('errors');
  return (code: string) =>
    code === 'DUPLICATE'
      ? t('emailTaken')
      : code === 'RATE_LIMITED'
        ? t('tooMany')
        : te.has(code)
          ? te(code)
          : te('INTERNAL');
}

async function post(
  path: string,
  body: unknown,
): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; code: string }> {
  try {
    const res = await fetch(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    const j = (await res.json().catch(() => null)) as {
      data?: Record<string, unknown>;
      error?: { code?: string };
    } | null;
    return res.ok ? { ok: true, data: j?.data ?? {} } : { ok: false, code: j?.error?.code ?? 'INTERNAL' };
  } catch {
    return { ok: false, code: 'NETWORK' };
  }
}

/** The sign-up page without a working invitation (D-88): how to get one. */
export function InviteOnly({ product, expired }: { product: string; expired: boolean }) {
  const t = useTranslations('staff.signup');
  const demo = whatsappHref(t('demoMessage'));
  return (
    <Frame product={product} title={t(expired ? 'inviteExpiredTitle' : 'inviteTitle')} hint={t(expired ? 'inviteExpiredText' : 'inviteText')}>
      {demo ? (
        <a
          href={demo}
          className="press flex min-h-14 items-center justify-center gap-2 rounded-xl bg-brand text-lg font-semibold text-on-brand"
        >
          <MessageCircle className="size-5" aria-hidden />
          {t(expired ? 'whatsappUs' : 'bookDemo')}
        </a>
      ) : null}
      <p className="mt-4 text-center text-sm text-muted">
        {t('haveAccount')}{' '}
        <Link href="/app/login" className="font-semibold text-brand-strong underline">
          {t('login')}
        </Link>
      </p>
    </Frame>
  );
}

/** An invited restaurant signs itself up (D-70, D-88): a 14-day trial, its tables made, the owner logged in and sent to Getting started. */
export function SignupForm({ product, invite }: { product: string; invite: string }) {
  const t = useTranslations('staff.signup');
  const message = useErrorMessage();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Starts at the country this phone or computer is set to; the owner can change it.
  const here = usePlaceHere('PK');
  const [picked, setPicked] = useState<Place | null>(null);
  const place = picked ?? here;

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    if (f.password !== f.password2) return setError(t('mismatch'));
    setBusy(true);
    setError(null);
    const r = await post('/api/auth/signup', {
      restaurant: f.restaurant,
      branch: f.branch,
      ownerName: f.ownerName,
      email: f.email,
      password: f.password,
      phone: f.phone,
      country: place.country,
      timeZone: place.timeZone,
      tables: Number(f.tables),
      kind: f.kind,
      agree: f.agree === 'on',
      invite,
      website: f.website || undefined,
    });
    if (r.ok) {
      const { orgSlug, branchSlug } = r.data as { orgSlug?: string; branchSlug?: string };
      window.location.assign(orgSlug ? `/app/${orgSlug}/${branchSlug}/admin/start` : '/app/login');
      return;
    }
    setError(message(r.code));
    setBusy(false);
  }

  return (
    <Frame product={product} title={t('title')} hint={t('hint')}>
      <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <TextField
          label={t('restaurant')}
          name="restaurant"
          required
          minLength={2}
          maxLength={80}
          autoComplete="organization"
          className="sm:col-span-2"
        />
        <PlaceFields value={place} onChange={setPicked} className="sm:col-span-2" />
        <TextField label={t('branch')} hint={t('branchHint')} name="branch" required minLength={2} maxLength={80} />
        <TextField
          label={t('tables')}
          name="tables"
          type="number"
          inputMode="numeric"
          min={1}
          max={60}
          defaultValue={10}
          required
        />
        <Field label={t('kind')} className="sm:col-span-2">
          {(p) => (
            <Select {...p} name="kind" defaultValue="cafe_simple">
              {KINDS.map((k) => (
                <option key={k} value={k}>
                  {t(`kinds.${k}`)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <TextField label={t('ownerName')} name="ownerName" required minLength={2} maxLength={80} autoComplete="name" />
        <TextField
          label={t('phone')}
          name="phone"
          type="tel"
          inputMode="tel"
          required
          pattern="\+?[0-9\s\-\(\)]{7,20}"
          placeholder={COUNTRIES[place.country].example}
          dir="ltr"
          autoComplete="tel"
        />
        <TextField
          label={t('email')}
          hint={t('inviteEmail')}
          name="email"
          type="email"
          required
          autoComplete="email"
          dir="ltr"
          className="sm:col-span-2"
        />
        <TextField
          label={t('password')}
          hint={t('passwordHint')}
          name="password"
          type="password"
          required
          minLength={10}
          autoComplete="new-password"
          dir="ltr"
        />
        <TextField
          label={t('password2')}
          name="password2"
          type="password"
          required
          minLength={10}
          autoComplete="new-password"
          dir="ltr"
        />
        {/* Only bots fill this in. */}
        <input
          type="text"
          name="website"
          tabIndex={-1}
          autoComplete="off"
          aria-hidden
          className="sr-only"
        />
        <label className="flex items-start gap-3 text-sm sm:col-span-2">
          <input type="checkbox" name="agree" required className="mt-1 size-5 accent-[var(--brand)]" />
          <span>
            {t.rich('agree', {
              terms: (c) => (
                <Link href="/terms" target="_blank" className="font-semibold underline">
                  {c}
                </Link>
              ),
              privacy: (c) => (
                <Link href="/privacy" target="_blank" className="font-semibold underline">
                  {c}
                </Link>
              ),
            })}
          </span>
        </label>
        {error ? <ErrorNote message={error} className="sm:col-span-2" /> : null}
        <Button type="submit" size="lg" busy={busy} className="w-full sm:col-span-2">
          {t('start')}
        </Button>
        <p className="text-center text-sm text-muted sm:col-span-2">
          {t('haveAccount')}{' '}
          <Link href="/app/login" className="font-semibold text-brand-strong underline">
            {t('login')}
          </Link>
        </p>
      </form>
    </Frame>
  );
}

/** "Forgot password": never says whether the email has an account. */
export function ForgotForm({ product, support }: { product: string; support: string | null }) {
  const t = useTranslations('staff.signup');
  const message = useErrorMessage();
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState<'idle' | 'sent' | 'unavailable'>('idle');
  const [error, setError] = useState<string | null>(null);
  return (
    <Frame product={product} title={t('forgotTitle')} hint={t('forgotHint')}>
      {state === 'sent' ? (
        <p className="rounded-xl bg-s-ready-soft p-4 font-medium text-s-ready">{t('forgotSent')}</p>
      ) : state === 'unavailable' ? (
        <p className="rounded-xl bg-s-hold-soft p-4 font-medium text-s-hold">
          {t('forgotUnavailable')}{' '}
          {support ? (
            <a
              href={`https://wa.me/${support.replace(/\D/g, '')}`}
              className="underline"
              target="_blank"
              rel="noopener noreferrer"
            >
              {t('whatsappUs')}
            </a>
          ) : null}
        </p>
      ) : (
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError(null);
            const r = await post('/api/auth/forgot', { email: new FormData(e.currentTarget).get('email') });
            if (r.ok) setState(r.data.delivery === 'unavailable' ? 'unavailable' : 'sent');
            else setError(message(r.code));
            setBusy(false);
          }}
        >
          <TextField label={t('email')} name="email" type="email" required autoComplete="email" dir="ltr" />
          {error ? <ErrorNote message={error} /> : null}
          <Button type="submit" size="lg" busy={busy} className="w-full">
            {t('forgotSend')}
          </Button>
        </form>
      )}
      <p className="mt-4 text-center text-sm">
        <Link href="/app/login" className="font-semibold text-brand-strong underline">
          {t('backToLogin')}
        </Link>
      </p>
    </Frame>
  );
}

/** The link from the email: choose a new password once. */
export function ResetForm({ product, token }: { product: string; token: string }) {
  const t = useTranslations('staff.signup');
  const message = useErrorMessage();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Frame product={product} title={t('resetTitle')}>
      {done ? (
        <p className="rounded-xl bg-s-ready-soft p-4 font-medium text-s-ready">{t('resetDone')}</p>
      ) : (
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
            if (f.password !== f.password2) return setError(t('mismatch'));
            setBusy(true);
            setError(null);
            const r = await post('/api/auth/reset', { token, password: f.password });
            if (r.ok) setDone(true);
            else setError(r.code === 'NOT_FOUND' ? t('resetExpired') : message(r.code));
            setBusy(false);
          }}
        >
          <TextField
            label={t('newPassword')}
            hint={t('passwordHint')}
            name="password"
            type="password"
            required
            minLength={10}
            autoComplete="new-password"
            dir="ltr"
          />
          <TextField
            label={t('password2')}
            name="password2"
            type="password"
            required
            minLength={10}
            autoComplete="new-password"
            dir="ltr"
          />
          {error ? <ErrorNote message={error} /> : null}
          <Button type="submit" size="lg" busy={busy} className="w-full">
            {t('resetSave')}
          </Button>
        </form>
      )}
      <p className="mt-4 text-center text-sm">
        <Link href="/app/login" className="font-semibold text-brand-strong underline">
          {t('backToLogin')}
        </Link>
      </p>
    </Frame>
  );
}
