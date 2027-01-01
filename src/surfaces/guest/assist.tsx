'use client';

import { CircleCheck, CircleHelp, ConciergeBell, Droplets, Footprints, ReceiptText, Layers2, Utensils, XCircle, type LucideIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState, type CSSProperties } from 'react';

import { cn, Sheet } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { GuestError, guestCommand, type State } from './api';

export const REQUEST_ICON: Record<string, LucideIcon> = { call_waiter: ConciergeBell, water: Droplets, cutlery: Utensils, napkins: Layers2, bill: ReceiptText, help: CircleHelp, cancel_item: XCircle };

/** Always one tap away (§1.3). */
export function AssistSheet({ token, open, onOpenChange, state, refresh }: { token: string; open: boolean; onOpenChange: (o: boolean) => void; state: State; refresh: () => Promise<void> }) {
  const t = useTranslations('guest');
  const tc = useTranslations('common');
  const te = useTranslations('errors');
  const [busy, setBusy] = useState<string | null>(null);
  const types = state.service.types.filter((x) => (x === 'bill' ? state.live && state.visit?.status !== 'PENDING_APPROVAL' && state.service.billByGuest : x === 'cancel_item' ? state.live && state.orders.length > 0 : true));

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
        {types.map((type, n) => {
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
              style={{ '--i': n } as CSSProperties}
              className={cn('enter press hover-lift flex min-h-26 flex-col items-center justify-center gap-2 rounded-3xl border-2 px-2 text-center font-semibold', live ? 'border-brand bg-brand-soft' : 'border-line bg-card shadow-lift-1', type === 'call_waiter' && 'glint col-span-2 min-h-28 border-transparent bg-brand text-lg text-on-brand shadow-lift-2')}
            >
              <Icon className={cn(type === 'call_waiter' ? 'ring-bell-loop size-10' : 'size-8', busy === type && 'ring-bell-loop', live && type !== 'call_waiter' && 'bob')} aria-hidden />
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
