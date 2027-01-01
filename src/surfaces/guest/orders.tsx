'use client';

import { Bell, CircleCheck, ClipboardList, Flame, UtensilsCrossed } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState, type CSSProperties } from 'react';

import { useFlip } from '@/components/motion';
import { Button, Chit, cn, ConfirmDialog, EmptyState, ORDER_TONE, Pill } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { pick } from '@/core/i18n';
import { useMoney } from '@/core/region/client';
import { GuestError, guestCommand, type State } from './api';
import { GuestExtras } from './extras';
import { JoinTable, TableCode } from './join';

const STEPS = ['SUBMITTED', 'PREPARING', 'READY', 'SERVED'] as const;
const STEP_ICON = [Bell, Flame, CircleCheck, UtensilsCrossed] as const;
const REACHED: Record<string, number> = { PENDING_APPROVAL: -1, SUBMITTED: 0, ACCEPTED: 0, PREPARING: 1, READY: 2, PICKED_UP: 2, SERVED: 3 };

export function OrdersView({ token, state, refresh, onMore }: { token: string; state: State; refresh: () => Promise<void>; onMore: () => void }) {
  const money = useMoney();
  const t = useTranslations('guest');
  const tc = useTranslations('common');
  const te = useTranslations('errors');
  const locale = useLocale();
  const [cancel, setCancel] = useState<{ id: string; number: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const orders = [...state.orders].reverse();
  const list = useFlip<HTMLDivElement>();

  return (
    <main className="enter px-4 pt-5">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h1 className="font-display text-3xl font-extrabold tracking-tight">{t('orders')}</h1>
        {state.ordering.allowed ? (
          <Button variant="secondary" onClick={onMore}>
            {t('orderMore')}
          </Button>
        ) : null}
      </div>
      {state.tableCode ? <TableCode code={state.tableCode} /> : null}
      <JoinTable token={token} state={state} refresh={refresh} className="mb-4" />
      {orders.length === 0 ? <EmptyState icon={ClipboardList} title={t('ordersEmpty')} hint={t('ordersEmptyHint')} /> : null}
      {state.takeaway && orders.some((o) => o.status === 'READY') ? (
        <p role="status" className="enter-pop mb-4 rounded-3xl bg-s-ready-soft px-5 py-4 text-lg font-bold text-s-ready shadow-lift-1">
          {t('pickupReady', { n: orders.find((o) => o.status === 'READY')!.number })}
        </p>
      ) : null}
      <div ref={list} className="relative space-y-4">
        {orders.map((o, n) => {
          const at = REACHED[o.status] ?? -2;
          const ended = o.status === 'REJECTED' || o.status === 'CANCELLED';
          return (
            <div key={o.id} data-flip={o.id} className="print-in" style={{ '--i': n } as CSSProperties}>
            <Chit>
              <div className="flex items-center justify-between gap-3">
                <p className="font-display text-xl font-extrabold">{tc('orderNumber', { n: o.number })}</p>
                <Pill tone={ORDER_TONE[o.status] ?? 'new'}>{tc(`status.${o.status}`)}</Pill>
              </div>
              {ended ? (
                o.reason ? <p className="mt-2 text-sm font-medium text-s-alert">{o.reason === 'approval_expired' ? t('expired') : t('rejectedReason', { reason: o.reason })}</p> : null
              ) : (
                <div className="relative mt-4">
                  <span aria-hidden className="absolute inset-x-[12.5%] top-[1.375rem] h-1.5 -translate-y-1/2 overflow-hidden rounded-full bg-line">
                    <span className={cn('block h-full origin-left rounded-full transition-transform duration-[900ms] [transition-timing-function:var(--spring-soft)] rtl:origin-right', at === 2 ? 'bg-s-ready' : at === 3 ? 'bg-s-done' : 'stripes bg-brand')} style={{ transform: `scaleX(${Math.max(0, Math.min(1, (at + (at >= 0 && at < 3 ? 0.35 : 0)) / 3))})` }} />
                  </span>
                  <ol className="relative grid grid-cols-4 gap-1" aria-label={tc(`status.${o.status}`)}>
                    {STEPS.map((s, i) => {
                      const Icon = STEP_ICON[i];
                      const now = i === at;
                      return (
                        <li key={s} className="text-center">
                          <span key={String(i <= at)} className={cn('mx-auto grid size-11 place-items-center rounded-2xl ring-4 ring-card', i <= at ? (at === 3 ? 'bg-s-done text-white' : i === 2 ? 'bg-s-ready text-white' : 'bg-brand text-on-brand') : 'bg-sunk text-line-strong', now && at < 3 && 'swap halo')} style={now && at === 2 ? ({ '--halo': 'var(--s-ready)' } as CSSProperties) : undefined} aria-hidden>
                            <Icon className={cn('size-5', now && i === 1 && 'flicker', now && i === 0 && 'ring-bell')} />
                          </span>
                          <span className={cn('mt-1.5 block text-xs leading-tight', now ? 'font-bold' : 'text-muted')}>{tc(`status.${s}`)}</span>
                        </li>
                      );
                    })}
                  </ol>
                </div>
              )}
              <ul className="perforation mt-3 space-y-1.5 pt-3">
                {o.items.map((i) => (
                  <li key={i.id} className={cn('flex gap-3', i.cancelled && 'text-muted line-through')}>
                    <span className="w-7 shrink-0 font-bold tnum">{i.quantity}×</span>
                    <span className="min-w-0 flex-1">
                      {pick(locale, i.en, i.ur)}
                      {i.variantEn ? <span className="text-muted"> · {pick(locale, i.variantEn, i.variantUr)}</span> : null}
                      {i.modifiers.length ? <span className="block text-sm text-muted">{i.modifiers.map((m) => pick(locale, m.en, m.ur)).join(locale === 'ur' ? '، ' : ', ')}</span> : null}
                      {i.cancelled ? <span className="block text-sm font-semibold text-s-alert no-underline">{t('itemCancelled')}</span> : null}
                    </span>
                    <span className="tnum">{money(i.totalPaisa)}</span>
                  </li>
                ))}
              </ul>
              {o.canCancel ? (
                <Button variant="ghost" size="sm" className="mt-2 -ms-2 min-h-11 text-s-alert" onClick={() => setCancel({ id: o.id, number: o.number })}>
                  {t('cancelOrder')}
                </Button>
              ) : null}
            </Chit>
            </div>
          );
        })}
      </div>
      <GuestExtras token={token} state={state} />
      <ConfirmDialog
        open={cancel !== null}
        onOpenChange={(v) => !v && setCancel(null)}
        title={cancel ? t('cancelOrderAsk', { n: cancel.number }) : ''}
        body={t('cancelOrderBody')}
        confirmLabel={t('cancelOrder')}
        danger
        busy={busy}
        onConfirm={async () => {
          if (!cancel) return;
          setBusy(true);
          try {
            await guestCommand(token, 'cancelOrder', { orderId: cancel.id });
            toast(t('cancelled'));
          } catch (e) {
            const code = e instanceof GuestError ? e.code : 'INTERNAL';
            toast(te.has(code) ? te(code) : te('INTERNAL'), 'error');
          }
          setBusy(false);
          setCancel(null);
          await refresh();
        }}
      />
    </main>
  );
}
