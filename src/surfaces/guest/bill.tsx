'use client';

import {
  Banknote,
  CircleCheck,
  CreditCard,
  ExternalLink,
  Gift,
  Hourglass,
  MessageCircle,
  QrCode,
  ReceiptText,
  Share2,
  Smartphone,
  Stamp,
  Star,
} from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';

import {
  Button,
  buttonClass,
  Chit,
  cn,
  EmptyState,
  ErrorNote,
  Field,
  Input,
  Textarea,
  TextField,
} from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { pick } from '@/core/i18n';
import { COUNTRIES } from '@/core/region';
import { own } from '@/modules/config/client';
import { useMoney, useRegion } from '@/core/region/client';
import { GuestError, guestCommand, type State } from './api';
import { JoinTable } from './join';

type Bill = NonNullable<State['bill']>;
type Method = NonNullable<State['payment']>['methods'][number];
const ICON = { cash: Banknote, card_counter: CreditCard, static_qr: QrCode, provider: Smartphone } as const;

export function BillLines({ bill, title }: { bill: Bill; title: string }) {
  const money = useMoney();
  const t = useTranslations('guest');
  const locale = useLocale();
  const row = (label: string, value: string, cls?: string) => (
    <div className={cn('flex justify-between gap-3', cls)}>
      <dt>{label}</dt>
      <dd className="tnum">{value}</dd>
    </div>
  );
  return (
    <Chit>
      <p className="text-lg font-bold">{title}</p>
      <ul className="mt-3 space-y-1.5">
        {bill.lines.map((l, i) => (
          <li key={i} className="flex gap-3">
            <span className="w-7 shrink-0 font-bold tnum">{l.quantity}×</span>
            <span className="min-w-0 flex-1">{pick(locale, l.en, l.ur)}</span>
            <span className="tnum">{money(l.totalPaisa)}</span>
          </li>
        ))}
      </ul>
      <dl className="perforation mt-3 space-y-1.5 pt-3">
        {row(t('subtotal'), money(bill.subtotalPaisa))}
        {bill.discountPaisa > 0 ? row(t('discount'), money(-bill.discountPaisa)) : null}
        {bill.serviceChargePaisa > 0
          ? row(pick(locale, bill.serviceLabel.en, bill.serviceLabel.ur), money(bill.serviceChargePaisa))
          : null}
        {bill.taxPaisa > 0
          ? row(
              bill.taxIncluded ? t('taxIncluded') : t('tax'),
              money(bill.taxPaisa),
              bill.taxIncluded ? 'text-muted' : undefined,
            )
          : null}
        {bill.roundingPaisa !== 0 ? row(t('rounding'), money(bill.roundingPaisa), 'text-muted') : null}
        {row(t('total'), money(bill.totalPaisa), 'text-xl font-bold pt-1')}
        {bill.paidPaisa > 0 && bill.paidPaisa < bill.totalPaisa ? (
          <>
            {row(t('paid'), money(bill.paidPaisa))}
            {row(t('left'), money(bill.totalPaisa - bill.paidPaisa), 'font-bold')}
          </>
        ) : null}
      </dl>
      <p className="mt-3 text-sm text-muted">{t('notTaxInvoice')}</p>
      {bill.footer.en ? <p className="mt-1 text-sm">{pick(locale, bill.footer.en, bill.footer.ur)}</p> : null}
    </Chit>
  );
}

export function BillView({ token, state, refresh }: { token: string; state: State; refresh: () => Promise<void> }) {
  const money = useMoney();
  const t = useTranslations('guest');
  const locale = useLocale();
  const te = useTranslations('errors');
  const [method, setMethod] = useState<Method | null>(null);
  const [busy, setBusy] = useState(false);
  // Keeps the thank-you (and the review link) on screen after the state stops asking for feedback.
  const [rated, setRated] = useState(false);
  const [payBy, setPayBy] = useState<string | null>(state.payChoice?.chosen ?? null);
  const bill = state.bill;
  const fail = (e: unknown) => {
    const code = e instanceof GuestError ? e.code : 'INTERNAL';
    toast(te.has(code) ? te(code) : te('INTERNAL'), 'error');
  };

  if (!bill) {
    const requested = state.visit?.status === 'BILL_REQUESTED';
    return (
      <main className="px-4 pt-8">
        <JoinTable token={token} state={state} refresh={refresh} className="mb-4" />
        <EmptyState
          icon={requested ? Hourglass : ReceiptText}
          title={requested ? t('billRequested') : t('billNone')}
          hint={requested ? undefined : state.service.billByGuest ? t('billNoneHint') : t('billNoneStaff')}
        >
          {state.live && state.visit?.status !== 'PENDING_APPROVAL' && state.orders.length > 0 && state.service.billByGuest && !requested ? (
            <div className="w-full max-w-sm space-y-3 text-start">
              {state.payChoice ? <PayChoice choice={state.payChoice} value={payBy} onChange={setPayBy} /> : null}
              <Button
                size="lg"
                icon={ReceiptText}
                className="w-full"
                busy={busy}
                disabled={Boolean(state.payChoice) && !payBy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await guestCommand(token, 'requestBill', { method: payBy });
                  } catch (e) {
                    fail(e);
                  }
                  await refresh();
                  setBusy(false);
                }}
              >
                {t('requestBill')}
              </Button>
            </div>
          ) : requested && state.payChoice ? (
            <div className="w-full max-w-sm text-start">
              <PayChoice
                choice={state.payChoice}
                value={state.payChoice.chosen}
                onChange={async (m) => {
                  await guestCommand(token, 'chooseMethod', { method: m }).catch(fail);
                  await refresh();
                }}
                changing
              />
            </div>
          ) : null}
        </EmptyState>
        {state.loyalty?.on && state.visit ? (
          <div className="mt-6">
            <StampCard token={token} loyalty={state.loyalty} refresh={refresh} />
          </div>
        ) : null}
      </main>
    );
  }

  const left = bill.totalPaisa - bill.paidPaisa;
  const claim = state.payment?.claim;
  const methods = state.payment?.methods ?? [];
  return (
    <main className="space-y-5 px-4 pt-5">
      {bill.status === 'PAID' ? (
        <div
          className="enter-pop rounded-3xl bg-s-ready-soft px-5 py-7 text-center text-s-ready shadow-lift-1"
          role="status"
        >
          <CircleCheck className="draw-check swap mx-auto mb-2 size-14" aria-hidden />
          <p className="font-display text-3xl font-extrabold">{own(state.restaurant.design.thanks, locale, t('thankYou'))}</p>
          <p>{t('paidHint')}</p>
        </div>
      ) : null}
      <BillLines bill={bill} title={bill.status === 'PAID' ? t('receipt') : t('bill', { n: bill.number })} />

      {bill.status === 'PAID' ? (
        <>
          <div className="grid gap-2 sm:grid-cols-2">
            {/* WhatsApp on the guest's own phone (D-76): no account, nothing stored, the guest chooses who gets it. */}
            <a
              href={`https://wa.me/?text=${encodeURIComponent(`${t('receiptWhatsapp', { place: state.restaurant.name })} ${typeof window === 'undefined' ? '' : window.location.origin}/r/${bill.receiptToken}`)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="press inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-xl bg-[#25D366] px-5 text-lg font-semibold text-[#073b1e]"
            >
              <MessageCircle className="size-5" aria-hidden />
              {t('sendWhatsapp')}
            </a>
            <Button
              variant="secondary"
              size="lg"
              icon={Share2}
              className="w-full"
              onClick={() => share(`${window.location.origin}/r/${bill.receiptToken}`, t('receipt'))}
            >
              {t('shareReceipt')}
            </Button>
          </div>
          {state.feedback.ask || rated ? (
            <Feedback
              token={token}
              refresh={refresh}
              reviewUrl={state.feedback.reviewUrl}
              onSent={() => setRated(true)}
            />
          ) : null}
        </>
      ) : claim?.status === 'CLAIMED' ? (
        <div className="enter rounded-3xl bg-s-hold-soft px-5 py-5 text-s-hold shadow-lift-1" role="status">
          <p className="flex items-center gap-2 text-lg font-bold">
            <Hourglass className="hourglass size-6" aria-hidden />
            {t('waitingConfirm')}
          </p>
          <p className="mt-1">{t('waitingConfirmHint')}</p>
        </div>
      ) : (
        <section aria-labelledby="pay-h">
          {claim?.status === 'REJECTED' ? (
            <div className="mb-4">
              <ErrorNote message={t('notReceived')} />
              <p className="mt-2 text-muted">{t('notReceivedHint')}</p>
            </div>
          ) : null}
          <h2 id="pay-h" className="mb-3 text-lg font-bold">
            {t('howToPay')}
          </h2>
          <div className="grid gap-2.5">
            {methods.map((m) => {
              const Icon = ICON[m.type as keyof typeof ICON] ?? Banknote;
              const active = method?.type === m.type && method.id === m.id;
              return (
                <div
                  key={`${m.type}-${m.id}`}
                  className={cn(
                    'enter rounded-3xl border-2 bg-card transition-[border-color,box-shadow] duration-200',
                    active ? 'border-brand shadow-lift-2' : 'border-line shadow-lift-1',
                  )}
                >
                  <button
                    type="button"
                    aria-expanded={active}
                    onClick={async () => {
                      setMethod(active ? null : m);
                      // The guest's backup: switching method re-prices the bill for that method's tax (D-67).
                      const choice = state.payChoice;
                      if (!active && choice && !choice.locked && choice.chosen !== m.type) {
                        await guestCommand(token, 'chooseMethod', { method: m.type }).catch(fail);
                        await refresh();
                      }
                    }}
                    className="press flex min-h-16 w-full items-center gap-3 px-4 text-start text-lg font-semibold"
                  >
                    <Icon className="size-6 text-brand-strong" aria-hidden />
                    <span className="flex-1">
                      <MethodName m={m} />
                      <MethodPrice choice={state.payChoice} type={m.type} />
                    </span>
                  </button>
                  {active ? (
                    <div className="enter border-t border-line px-4 py-4">
                      {m.type === 'cash' ? <p>{t('payCash')}</p> : null}
                      {m.type === 'card_counter' ? <p>{t('payCard')}</p> : null}
                      {m.type === 'static_qr' ? (
                        <StaticQr
                          token={token}
                          m={m}
                          amount={money(left)}
                          billNumber={bill.number}
                          refresh={refresh}
                        />
                      ) : null}
                      {m.type === 'provider' ? <ProviderPay token={token} m={m} refresh={refresh} /> : null}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        </section>
      )}
      {state.loyalty?.on ? <StampCard token={token} loyalty={state.loyalty} refresh={refresh} /> : null}
    </main>
  );
}

type Loyalty = NonNullable<State['loyalty']>;
const PHONE_KEY = 'stamp-card-phone';

/** Stamp card by phone number (D-59). The number is remembered on this phone only, to save typing next time. */
function StampCard({ token, loyalty, refresh }: { token: string; loyalty: Loyalty; refresh: () => Promise<void> }) {
  const { country } = useRegion();
  const money = useMoney();
  const t = useTranslations('guest');
  const te = useTranslations('errors');
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const t = setTimeout(() => {
      try {
        setPhone(localStorage.getItem(PHONE_KEY) ?? '');
      } catch {
        // no storage: the guest types it
      }
    }, 0);
    return () => clearTimeout(t);
  }, []);
  const reward = money(loyalty.rewardPaisa);
  const points = loyalty.mode === 'points';
  const rule = points
    ? t('pointRule', { rupees: money(loyalty.rupeesPerPoint * 100), n: loyalty.stampsForReward, reward })
    : loyalty.minBillPaisa > 0
      ? t('stampRule', { min: money(loyalty.minBillPaisa), n: loyalty.stampsForReward, reward })
      : t('stampRuleAny', { n: loyalty.stampsForReward, reward });
  const card = loyalty.card;
  if (card && points) {
    const pct = Math.min(100, Math.round((card.stamps * 100) / card.needed));
    return (
      <section className="enter rounded-3xl border border-line bg-card p-5 shadow-lift-1" aria-labelledby="stamp-h">
        <div className="flex items-center justify-between gap-3">
          <h2 id="stamp-h" className="text-lg font-bold">
            {t('pointCard')}
          </h2>
          <span className="text-sm text-muted" dir="ltr">
            {`${card.name ? `${card.name} · ` : ''}••${card.last4}`}
          </span>
        </div>
        <p className="mt-3 font-display text-3xl font-extrabold tnum">
          {t('pointCount', { n: card.stamps, of: card.needed })}
        </p>
        <div
          className="my-3 h-3 overflow-hidden rounded-full bg-sunk"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={card.needed}
          aria-valuenow={Math.min(card.stamps, card.needed)}
          aria-label={t('pointCard')}
        >
          <div className="h-full rounded-full bg-brand" style={{ width: `${pct}%` }} />
        </div>
        <p className={cn('font-semibold', card.ready && 'text-s-ready')}>
          {card.ready ? t('rewardReady', { reward }) : t('pointsLeft', { n: card.needed - card.stamps, reward })}
        </p>
        <p className="mt-1 text-sm text-muted">{rule}</p>
      </section>
    );
  }
  if (card) {
    return (
      <section className="enter rounded-3xl border border-line bg-card p-5 shadow-lift-1" aria-labelledby="stamp-h">
        <div className="flex items-center justify-between gap-3">
          <h2 id="stamp-h" className="text-lg font-bold">
            {t('stampCard')}
          </h2>
          <span className="text-sm text-muted" dir="ltr">
            {`${card.name ? `${card.name} · ` : ''}••${card.last4}`}
          </span>
        </div>
        <ol
          className="my-4 grid grid-cols-[repeat(auto-fill,minmax(2.5rem,1fr))] gap-2"
          aria-label={t('stampCount', { n: Math.min(card.stamps, card.needed), of: card.needed })}
        >
          {Array.from({ length: card.needed }, (_, n) => (
            <li
              key={n}
              style={{ '--i': n } as React.CSSProperties}
              className={cn(
                'enter-pop grid aspect-square place-items-center rounded-full border-2',
                n < card.stamps
                  ? 'border-brand bg-brand text-on-brand'
                  : 'border-dashed border-line-strong text-line-strong',
              )}
            >
              {n === card.needed - 1 ? (
                <Gift className="size-5" aria-hidden />
              ) : (
                <Stamp className="size-4" aria-hidden />
              )}
            </li>
          ))}
        </ol>
        <p className={cn('font-semibold', card.ready && 'text-s-ready')}>
          {card.ready ? t('rewardReady', { reward }) : t('stampsLeft', { n: card.needed - card.stamps, reward })}
        </p>
        <p className="mt-1 text-sm text-muted">{rule}</p>
      </section>
    );
  }
  return (
    <section className="rounded-3xl border border-line bg-card p-5 shadow-lift-1" aria-labelledby="stamp-h">
      <h2 id="stamp-h" className="flex items-center gap-2 text-lg font-bold">
        <Stamp className="size-5 text-brand-strong" aria-hidden />
        {points ? t('pointJoinTitle') : t('stampJoinTitle')}
      </h2>
      <p className="mt-1 text-sm text-muted">{rule}</p>
      <form
        className="mt-3 space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            await guestCommand(token, 'loyaltyJoin', { phone, name: name.trim() || null, consent: true });
            try {
              localStorage.setItem(PHONE_KEY, phone);
            } catch {
              // fine
            }
            await refresh();
          } catch (err) {
            const code = err instanceof GuestError ? err.code : 'INTERNAL';
            setError(code === 'VALIDATION' ? t('stampPhoneBad', { example: COUNTRIES[country].example }) : te.has(code) ? te(code) : te('INTERNAL'));
          }
          setBusy(false);
        }}
      >
        <TextField
          label={t('stampPhone')}
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          dir="ltr"
          placeholder={COUNTRIES[country].example}
          value={phone}
          maxLength={24}
          onChange={(e) => setPhone(e.target.value)}
        />
        <TextField
          label={t('stampName')}
          autoComplete="given-name"
          value={name}
          maxLength={40}
          onChange={(e) => setName(e.target.value)}
        />
        <label className="flex items-start gap-3 text-sm">
          <input
            type="checkbox"
            className="mt-0.5 size-5 shrink-0 accent-[var(--brand)]"
            checked={consent}
            onChange={(e) => setConsent(e.target.checked)}
          />
          <span>{t('stampConsent')}</span>
        </label>
        {error ? <ErrorNote message={error} /> : null}
        <Button
          type="submit"
          className="w-full"
          busy={busy}
          disabled={!consent || phone.replace(/\D/g, '').length < 8}
        >
          {t('stampJoin')}
        </Button>
      </form>
    </section>
  );
}

function MethodName({ m }: { m: Method }) {
  const tc = useTranslations('common');
  const locale = useLocale();
  return (
    <>
      {m.type === 'static_qr' || m.type === 'provider'
        ? pick(locale, m.en, m.ur) || tc(`method.${m.type}`)
        : tc(`method.${m.type}`)}
    </>
  );
}

function StaticQr({
  token,
  m,
  amount,
  billNumber,
  refresh,
}: {
  token: string;
  m: Method;
  amount: string;
  billNumber: number;
  refresh: () => Promise<void>;
}) {
  const t = useTranslations('guest');
  const te = useTranslations('errors');
  const [ref, setRef] = useState('');
  const [busy, setBusy] = useState(false);
  const [key] = useState(() => `claim-${crypto.getRandomValues(new Uint32Array(3)).join('-')}`);
  return (
    <div className="space-y-4">
      <p className="font-medium">{t('payQr')}</p>
      {m.qrUrl ? (
        <img
          src={m.qrUrl}
          alt={t('payQr')}
          className="mx-auto w-full max-w-72 rounded-xl border border-line bg-white"
        />
      ) : null}
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-xl bg-sunk p-4">
        <dt className="col-span-2 text-sm text-muted">{t('amountToPay')}</dt>
        <dd className="col-span-2 text-3xl font-bold tnum">{amount}</dd>
        <dt className="text-sm text-muted">{t('accountTitle')}</dt>
        <dt className="text-sm text-muted">{t('reference')}</dt>
        <dd className="font-semibold">{m.accountTitle}</dd>
        <dd className="font-semibold tnum">{t('bill', { n: billNumber })}</dd>
      </dl>
      <p className="text-sm text-muted">{t('payQrSteps')}</p>
      <Field label={t('lastDigits')}>
        {(p) => (
          <Input
            {...p}
            inputMode="numeric"
            maxLength={4}
            value={ref}
            onChange={(e) => setRef(e.target.value.replace(/\D/g, ''))}
            dir="ltr"
          />
        )}
      </Field>
      <Button
        size="lg"
        className="w-full"
        busy={busy}
        onClick={async () => {
          setBusy(true);
          try {
            await guestCommand(token, 'claimPayment', {
              methodConfigId: m.id,
              reference: ref || null,
              idempotencyKey: key,
            });
          } catch (e) {
            const code = e instanceof GuestError ? e.code : 'INTERNAL';
            toast(te.has(code) ? te(code) : te('INTERNAL'), 'error');
          }
          await refresh();
          setBusy(false);
        }}
      >
        {t('iPaid')}
      </Button>
    </div>
  );
}

interface ProviderStart {
  display: { type: string; qrPayload?: string; url?: string; text?: string };
}

function ProviderPay({ token, m, refresh }: { token: string; m: Method; refresh: () => Promise<void> }) {
  const t = useTranslations('guest');
  const te = useTranslations('errors');
  const [busy, setBusy] = useState(false);
  const [qr, setQr] = useState<string | null>(null);
  const [key] = useState(() => `prov-${crypto.getRandomValues(new Uint32Array(3)).join('-')}`);
  return (
    <div className="space-y-3">
      <p>{t('payOnlineHint')}</p>
      {qr ? (
        <img src={qr} alt={t('payOnline')} className="mx-auto w-56 rounded-xl border border-line bg-white p-2" />
      ) : null}
      {m.provider === 'mock' ? <p className="text-sm text-muted">{t('demoPayHint')}</p> : null}
      {qr ? null : (
        <Button
          size="lg"
          className="w-full"
          busy={busy}
          onClick={async () => {
            setBusy(true);
            try {
              const r = await guestCommand<ProviderStart>(token, 'startProvider', {
                methodConfigId: m.id,
                idempotencyKey: key,
              });
              const d = r.display as {
                type?: string;
                url?: string;
                fields?: Record<string, string>;
                qrPayload?: string;
              };
              if (d.type === 'form' && d.url && d.fields) {
                // The provider's own page takes the payment; we never see card or wallet details (D-61).
                const form = document.createElement('form');
                form.method = 'POST';
                form.action = d.url;
                for (const [k, v] of Object.entries(d.fields))
                  form.append(Object.assign(document.createElement('input'), { type: 'hidden', name: k, value: v }));
                document.body.append(form);
                form.submit();
                return;
              }
              if (r.display.qrPayload) {
                const QRCode = (await import('qrcode')).default;
                setQr(await QRCode.toDataURL(r.display.qrPayload, { margin: 1, width: 320 }));
              }
            } catch (e) {
              const code = e instanceof GuestError ? e.code : 'INTERNAL';
              toast(te.has(code) ? te(code) : te('INTERNAL'), 'error');
            }
            await refresh();
            setBusy(false);
          }}
        >
          {t('payOnline')}
        </Button>
      )}
    </div>
  );
}

function Feedback({
  token,
  refresh,
  reviewUrl,
  onSent,
}: {
  token: string;
  refresh: () => Promise<void>;
  reviewUrl: string | null;
  onSent: () => void;
}) {
  const t = useTranslations('guest');
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [sent, setSent] = useState<{ alerted: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  if (sent) {
    return (
      <section className="enter space-y-3 rounded-2xl border border-line bg-card p-5 text-center" aria-live="polite">
        <p className="font-semibold">{t('feedbackThanks')}</p>
        {sent.alerted ? <p className="text-sm text-muted">{t('feedbackSorry')}</p> : null}
        {reviewUrl ? (
          <>
            <p className="text-sm text-muted">{t('reviewAsk')}</p>
            <a
              href={reviewUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={buttonClass('secondary', 'lg', 'w-full')}
            >
              <ExternalLink className="size-5 shrink-0" aria-hidden />
              {t('reviewButton')}
            </a>
          </>
        ) : null}
      </section>
    );
  }
  return (
    <section className="rounded-2xl border border-line bg-card p-5" aria-labelledby="fb-h">
      <h2 id="fb-h" className="text-lg font-bold">
        {t('feedbackTitle')}
      </h2>
      <p className="text-sm text-muted">{t('feedbackHint')}</p>
      <div className="my-3 flex justify-center gap-1" role="radiogroup" aria-label={t('feedbackTitle')}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={rating === n}
            aria-label={t('stars', { n })}
            onClick={() => setRating(n)}
            className="press grid size-12 place-items-center"
          >
            <Star
              key={String(n <= rating)}
              className={cn('size-9', n <= rating ? 'swap fill-saffron text-saffron' : 'text-line-strong')}
              style={{ animationDelay: `${n * 50}ms` }}
              aria-hidden
            />
          </button>
        ))}
      </div>
      {rating ? (
        <div className="space-y-3">
          <Field label={t('feedbackComment')}>
            {(p) => (
              <Textarea {...p} rows={2} maxLength={500} value={comment} onChange={(e) => setComment(e.target.value)} />
            )}
          </Field>
          <Button
            className="w-full"
            busy={busy}
            onClick={async () => {
              setBusy(true);
              const out = await guestCommand<{ alerted: boolean } | undefined>(token, 'feedback', {
                rating,
                comment: comment || null,
              }).catch(() => undefined);
              onSent();
              setSent({ alerted: Boolean(out?.alerted) });
              setBusy(false);
              await refresh();
            }}
          >
            {t('feedbackSend')}
          </Button>
        </div>
      ) : null}
    </section>
  );
}

async function share(url: string, title: string) {
  if (navigator.share) await navigator.share({ title, url }).catch(() => {});
  else {
    await navigator.clipboard?.writeText(url);
    toast(url, 'info');
  }
}

type Choice = NonNullable<State['payChoice']>;

/** "How will you pay?" with each method's tax (D-67). The cashier makes the bill for the method chosen. */
function PayChoice({
  choice,
  value,
  onChange,
  changing,
}: {
  choice: Choice;
  value: string | null;
  onChange: (m: string) => void;
  changing?: boolean;
}) {
  const t = useTranslations('guest');
  const tc = useTranslations('common');
  return (
    <fieldset>
      <legend className="mb-2 font-bold">{changing ? t('payingBy') : t('howWillYouPay')}</legend>
      <div className="grid gap-2">
        {choice.methods.map((m) => {
          const Icon = ICON[m.type as keyof typeof ICON] ?? Banknote;
          const on = value === m.type;
          return (
            <label
              key={m.type}
              className={cn(
                'press flex min-h-14 items-center gap-3 rounded-2xl border-2 bg-card px-4',
                on ? 'border-brand shadow-lift-1' : 'border-line',
              )}
            >
              <input
                type="radio"
                name="pay-by"
                className="sr-only"
                checked={on}
                disabled={choice.locked}
                onChange={() => onChange(m.type)}
              />
              <Icon className="size-5 text-brand-strong" aria-hidden />
              <span className="flex-1 font-semibold">{tc(`method.${m.type}`)}</span>
              {m.taxBps !== null ? (
                <span className="text-sm text-muted">{t('taxRate', { pct: m.taxBps / 100 })}</span>
              ) : null}
            </label>
          );
        })}
      </div>
      <p className="mt-2 text-sm text-muted">{choice.locked ? t('payLocked') : t('payChoiceHint')}</p>
    </fieldset>
  );
}

/** Under a method on the bill: its tax and what this bill comes to with it. */
function MethodPrice({ choice, type }: { choice: State['payChoice']; type: string }) {
  const money = useMoney();
  const t = useTranslations('guest');
  const m = choice?.methods.find((x) => x.type === type);
  if (!m || (m.taxBps === null && m.totalPaisa === null)) return null;
  return (
    <span className="block text-sm font-normal text-muted">
      {[
        m.taxBps !== null ? t('taxRate', { pct: m.taxBps / 100 }) : null,
        m.totalPaisa !== null ? money(m.totalPaisa) : null,
      ]
        .filter(Boolean)
        .join(' · ')}
    </span>
  );
}
