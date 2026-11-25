'use client';

import { ClipboardList } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';

import { Button, Chit, cn, ConfirmDialog, EmptyState, ORDER_TONE, Pill } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { pick } from '@/core/i18n';
import { formatPaisa } from '@/core/money';
import { GuestError, guestCommand, type State } from './api';

const STEPS = ['SUBMITTED', 'PREPARING', 'READY', 'SERVED'] as const;
const REACHED: Record<string, number> = { PENDING_APPROVAL: -1, SUBMITTED: 0, ACCEPTED: 0, PREPARING: 1, READY: 2, PICKED_UP: 2, SERVED: 3 };

export function OrdersView({ token, state, refresh, onMore }: { token: string; state: State; refresh: () => Promise<void>; onMore: () => void }) {
  const t = useTranslations('guest');
  const tc = useTranslations('common');
  const te = useTranslations('errors');
  const locale = useLocale();
  const [cancel, setCancel] = useState<{ id: string; number: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const orders = [...state.orders].reverse();

  return (
    <main className="px-4 pt-5">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">{t('orders')}</h1>
        {state.ordering.allowed ? (
          <Button variant="secondary" onClick={onMore}>
            {t('orderMore')}
          </Button>
        ) : null}
      </div>
      {orders.length === 0 ? <EmptyState icon={ClipboardList} title={t('ordersEmpty')} hint={t('ordersEmptyHint')} /> : null}
      <div className="space-y-4">
        {orders.map((o) => {
          const at = REACHED[o.status] ?? -2;
          const ended = o.status === 'REJECTED' || o.status === 'CANCELLED';
          return (
            <Chit key={o.id}>
              <div className="flex items-center justify-between gap-3">
                <p className="text-lg font-bold">{tc('orderNumber', { n: o.number })}</p>
                <Pill tone={ORDER_TONE[o.status] ?? 'new'}>{tc(`status.${o.status}`)}</Pill>
              </div>
              {ended ? (
                o.reason ? <p className="mt-2 text-sm font-medium text-s-alert">{o.reason === 'approval_expired' ? t('expired') : t('rejectedReason', { reason: o.reason })}</p> : null
              ) : (
                <ol className="mt-3 grid grid-cols-4 gap-1" aria-label={tc(`status.${o.status}`)}>
                  {STEPS.map((s, i) => (
                    <li key={s} className="text-center">
                      <span className={cn('block h-1.5 rounded-full', i <= at ? (at === 3 ? 'bg-s-done' : at === 2 ? 'bg-s-ready' : 'bg-brand') : 'bg-line')} />
                      <span className={cn('mt-1 block text-xs leading-tight', i === at ? 'font-bold' : 'text-muted')}>{tc(`status.${s}`)}</span>
                    </li>
                  ))}
                </ol>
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
                    <span className="tnum">{formatPaisa(i.totalPaisa, locale)}</span>
                  </li>
                ))}
              </ul>
              {o.canCancel ? (
                <Button variant="ghost" size="sm" className="mt-2 -ms-2 min-h-11 text-s-alert" onClick={() => setCancel({ id: o.id, number: o.number })}>
                  {t('cancelOrder')}
                </Button>
              ) : null}
            </Chit>
          );
        })}
      </div>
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
