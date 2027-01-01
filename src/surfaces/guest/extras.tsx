'use client';

import { Check, Copy, Gamepad2, Gift, Wifi } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import dynamic from 'next/dynamic';
import { useEffect, useState } from 'react';

import { Button, Field, Input } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { pick } from '@/core/i18n';
import { formatDay } from '@/core/i18n/dates';
import { COUNTRIES } from '@/core/region';
import { useMoney, useRegion } from '@/core/region/client';
import { GuestError, guestCommand, type State } from './api';

const Games = dynamic(() => import('./games').then((m) => m.Games), { ssr: false });

/** Wi-Fi, the sign-up offer and games under the orders (D-79, D-80). Each shows only when the branch turned it on. */
export function GuestExtras({ token, state }: { token: string; state: State }) {
  return (
    <div className="mt-6 space-y-4">
      {state.wifi ? <WifiCard wifi={state.wifi} /> : null}
      {state.offer ? <OfferCard token={token} offer={state.offer} /> : null}
      {state.games && state.live ? <GamesCard /> : null}
    </div>
  );
}

/** Escapes a value for the Wi-Fi QR format (WIFI:T:WPA;S:…;P:…;;). */
const wifiEscape = (s: string) => s.replace(/([\\;,:"])/g, '\\$1');

function WifiCard({ wifi }: { wifi: { network: string; password: string } }) {
  const t = useTranslations('guest.extras');
  const [qr, setQr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    let on = true;
    void import('qrcode').then(async (m) => {
      const payload = `WIFI:T:${wifi.password ? 'WPA' : 'nopass'};S:${wifiEscape(wifi.network)};${wifi.password ? `P:${wifiEscape(wifi.password)};` : ''};`;
      const url = await m.default.toDataURL(payload, { margin: 1, width: 240 });
      if (on) setQr(url);
    });
    return () => {
      on = false;
    };
  }, [wifi.network, wifi.password]);
  return (
    <section className="rounded-3xl border border-line bg-card p-5 shadow-lift-1" aria-labelledby="wifi-h">
      <h2 id="wifi-h" className="flex items-center gap-2 text-lg font-bold">
        <Wifi className="size-5 text-brand-strong" aria-hidden />
        {t('wifi')}
      </h2>
      <div className="mt-3 flex flex-wrap items-center gap-4">
        {qr ? (
          <img src={qr} alt={t('wifiQr')} width={120} height={120} className="rounded-xl bg-white p-1" />
        ) : null}
        <dl className="min-w-0 flex-1 space-y-2">
          <div>
            <dt className="text-sm text-muted">{t('network')}</dt>
            <dd className="font-semibold break-all" dir="ltr">
              {wifi.network}
            </dd>
          </div>
          {wifi.password ? (
            <div>
              <dt className="text-sm text-muted">{t('password')}</dt>
              <dd className="flex items-center gap-2">
                <span className="font-mono text-lg font-bold break-all" dir="ltr">
                  {wifi.password}
                </span>
                <Button
                  size="sm"
                  variant="secondary"
                  icon={copied ? Check : Copy}
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(wifi.password);
                      setCopied(true);
                      setTimeout(() => setCopied(false), 2000);
                    } catch {
                      toast(t('copyFailed'), 'error');
                    }
                  }}
                >
                  {copied ? t('copied') : t('copy')}
                </Button>
              </dd>
            </div>
          ) : null}
        </dl>
      </div>
      <p className="mt-3 text-sm text-muted">{t('wifiHint')}</p>
    </section>
  );
}

type Offer = NonNullable<State['offer']>;
interface Code {
  code: string;
  validFrom: string;
  validTo: string;
}
const CODE_KEY = 'qrs-offer-code';

function OfferCard({ token, offer }: { token: string; offer: Offer }) {
  const { country } = useRegion();
  const money = useMoney();
  const t = useTranslations('guest.extras');
  const te = useTranslations('errors');
  const locale = useLocale();
  const [code, setCode] = useState<Code | null>(null);
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ name: '', phone: '', email: '', birthday: '' });
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const id = setTimeout(() => {
      try {
        const raw = localStorage.getItem(CODE_KEY);
        if (raw) setCode(JSON.parse(raw) as Code);
      } catch {
        // no storage: the form shows
      }
    }, 0);
    return () => clearTimeout(id);
  }, []);
  const title = pick(locale, offer.titleEn, offer.titleUr || null);
  if (code) {
    return (
      <section className="enter rounded-3xl border-2 border-dashed border-brand bg-brand-soft p-5" aria-labelledby="offer-h">
        <h2 id="offer-h" className="flex items-center gap-2 text-lg font-bold">
          <Gift className="size-5 text-brand-strong" aria-hidden />
          {title}
        </h2>
        <p className="mt-3 text-sm text-muted">{t('yourCode')}</p>
        <p className="font-mono text-4xl font-extrabold tracking-widest" dir="ltr">
          {code.code}
        </p>
        <p className="mt-2 font-semibold">
          {t('codeValid', { from: formatDay(code.validFrom, locale), to: formatDay(code.validTo, locale) })}
        </p>
        <p className="mt-1 text-sm text-muted">{t('codeHint')}</p>
      </section>
    );
  }
  return (
    <section className="rounded-3xl border border-line bg-card p-5 shadow-lift-1" aria-labelledby="offer-h">
      <h2 id="offer-h" className="flex items-center gap-2 text-lg font-bold">
        <Gift className="size-5 text-brand-strong" aria-hidden />
        {title}
      </h2>
      <p className="mt-1 text-sm text-muted">
        {t('offerRule', { days: offer.validDays, amount: money(offer.rewardPaisa) })}
        {offer.minBillPaisa > 0 ? ` ${t('offerMin', { min: money(offer.minBillPaisa) })}` : ''}
      </p>
      {!open ? (
        <Button className="mt-3" icon={Gift} onClick={() => setOpen(true)}>
          {t('getCode')}
        </Button>
      ) : (
        <form
          className="mt-3 grid gap-3 sm:grid-cols-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!consent) return setError(t('consentNeeded'));
            setBusy(true);
            setError(null);
            try {
              const r = await guestCommand<Code>(token, 'offerSignup', { ...f, consent: true });
              const c = { code: r.code, validFrom: r.validFrom, validTo: r.validTo };
              try {
                localStorage.setItem(CODE_KEY, JSON.stringify(c));
              } catch {
                // the code is on screen; the guest can screenshot it
              }
              setCode(c);
            } catch (err) {
              const c = err instanceof GuestError ? err.code : 'INTERNAL';
              setError(c === 'DUPLICATE' ? t('already') : te.has(c) ? te(c) : te('INTERNAL'));
            }
            setBusy(false);
          }}
        >
          <Field label={t('name')}>
            {(p) => <Input {...p} required autoComplete="name" maxLength={60} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />}
          </Field>
          <Field label={t('phone')}>
            {(p) => <Input {...p} required type="tel" inputMode="tel" autoComplete="tel" dir="ltr" placeholder={COUNTRIES[country].example} maxLength={24} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />}
          </Field>
          <Field label={t('email')}>
            {(p) => <Input {...p} required type="email" autoComplete="email" dir="ltr" maxLength={120} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />}
          </Field>
          <Field label={t('birthday')}>
            {(p) => <Input {...p} required type="date" autoComplete="bday" max={new Date().toISOString().slice(0, 10)} value={f.birthday} onChange={(e) => setF({ ...f, birthday: e.target.value })} />}
          </Field>
          <label className="flex min-h-11 items-start gap-3 sm:col-span-2">
            <input type="checkbox" className="mt-1 size-5 accent-[var(--brand)]" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
            <span className="text-sm">{t('consent')}</span>
          </label>
          {error ? (
            <p role="alert" className="text-sm font-semibold text-s-alert sm:col-span-2">
              {error}
            </p>
          ) : null}
          <Button type="submit" busy={busy} className="sm:col-span-2">
            {t('getCode')}
          </Button>
        </form>
      )}
    </section>
  );
}

function GamesCard() {
  const t = useTranslations('guest.extras');
  const [open, setOpen] = useState(false);
  return (
    <section className="rounded-3xl border border-line bg-card p-5 shadow-lift-1" aria-labelledby="games-h">
      <h2 id="games-h" className="flex items-center gap-2 text-lg font-bold">
        <Gamepad2 className="size-5 text-brand-strong" aria-hidden />
        {t('games')}
      </h2>
      <p className="mt-1 text-sm text-muted">{t('gamesHint')}</p>
      {open ? (
        <Games />
      ) : (
        <Button className="mt-3" variant="secondary" icon={Gamepad2} onClick={() => setOpen(true)}>
          {t('play')}
        </Button>
      )}
    </section>
  );
}
