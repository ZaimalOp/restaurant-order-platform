'use client';

import { CircleCheck, CircleHelp, ConciergeBell, Droplets, Footprints, ReceiptText, Scissors, Utensils, XCircle, type LucideIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { cn, Sheet } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { GuestError, guestCommand, type State } from './api';

export const REQUEST_ICON: Record<string, LucideIcon> = { call_waiter: ConciergeBell, water: Droplets, cutlery: Utensils, napkins: Scissors, bill: ReceiptText, help: CircleHelp, cancel_item: XCircle };

/** Always one tap away (§1.3). */
export function AssistSheet({ token, open, onOpenChange, state, refresh }: { token: string; open: boolean; onOpenChange: (o: boolean) => void; state: State; refresh: () => Promise<void> }) {
  const t = useTranslations('guest');
  const tc = useTranslations('common');
  const te = useTranslations('errors');
  const [busy, setBusy] = useState<string | null>(null);
  const types = state.service.types.filter((x) => (x === 'bill' ? state.live && state.service.billByGuest : x === 'cancel_item' ? state.orders.length > 0 : true));

  async function ask(type: string) {
    setBusy(type);
    try {
      await guestCommand(token, 'request', { type });
      toast(t('notified'));
    } catch (e) {
      const code = e instanceof GuestError ? e.code : 'INTERNAL';
      toast(te.has(code) ? te(code) : te('INTERNAL'), code === 'COOLDOWN' ? 'info' : 'error');
    }
    await refresh();
    setBusy(null);
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={t('assistTitle')} hint={t('assistHint')}>
      <div className="grid grid-cols-2 gap-3">
        {types.map((type) => {
          const Icon = REQUEST_ICON[type] ?? ConciergeBell;
          const last = state.service.requests.find((r) => r.type === type);
          const live = last && (last.status === 'open' || last.status === 'acknowledged');
          return (
            <button
              key={type}
              type="button"
              disabled={busy !== null}
              aria-busy={busy === type}
              onClick={() => ask(type)}
              className={cn('press flex min-h-24 flex-col items-center justify-center gap-1.5 rounded-2xl border px-2 text-center font-semibold', live ? 'border-brand bg-brand-soft' : 'border-line bg-card', type === 'call_waiter' && 'col-span-2 min-h-20 border-transparent bg-brand text-on-brand')}
            >
              <Icon className="size-7" aria-hidden />
              {tc(`request.${type}`)}
              {live ? (
                <span className={cn('flex items-center gap-1 text-sm', type === 'call_waiter' ? 'text-on-brand' : 'text-brand-strong')}>
                  {last.status === 'acknowledged' ? <Footprints className="size-4" aria-hidden /> : <CircleCheck className="size-4" aria-hidden />}
                  {last.status === 'acknowledged' ? t('onTheWay') : t('notified')}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    </Sheet>
  );
}
