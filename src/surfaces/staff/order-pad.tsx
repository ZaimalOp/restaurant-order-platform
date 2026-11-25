'use client';

import { Send, X } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useMemo, useState } from 'react';

import { Button, ErrorNote, IconButton, SkeletonList, Stepper } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { ApiError, useErrorText, useStaffCommand, useStaffQuery } from '@/core/client/api';
import { pick } from '@/core/i18n';
import { formatPaisa } from '@/core/money';
import { findItem, type MenuSnapshot } from '@/modules/menu/client';
import { MenuBrowser, type MenuItemView, type MenuView } from '../menu/browser';
import { useCart } from '../menu/cart';
import { ItemSheet } from '../menu/item-sheet';

/** Staff take an order for a table with the same menu the guest sees (§10, §11.3). */
export function OrderPad({ tableId, label, onClose }: { tableId: string; label: string; onClose: () => void }) {
  const t = useTranslations('waiter');
  const tc = useTranslations('common');
  const locale = useLocale();
  const errText = useErrorText();
  const menu = useStaffQuery('menu.current', undefined, { staleTime: 30_000 });
  const me = useStaffQuery('me.branch', undefined, { staleTime: 60_000 });
  const cart = useCart(`pad:${tableId}`);
  const [item, setItem] = useState<MenuItemView | null>(null);
  const place = useStaffCommand('order.create', { invalidate: ['waiter.home', 'cashier.board', 'visit.detail', 'floor.view'] });
  const soldOut = useMemo(() => new Set(menu.data?.soldOut ?? []), [menu.data]);
  const snapshot = menu.data?.menu as MenuSnapshot | null | undefined;

  async function send() {
    try {
      const r = await place.mutateAsync({
        tableId,
        idempotencyKey: cart.idempotencyKey,
        lines: cart.lines.map((l) => ({ itemId: l.itemId, variantId: l.variantId, optionIds: l.optionIds, quantity: l.quantity, note: l.note || null, seenUnitPaisa: l.seenUnitPaisa })),
        note: cart.note || null,
      });
      cart.clear();
      toast(t('sent', { n: r.orderNumber }));
      onClose();
    } catch (e) {
      if (e instanceof ApiError && e.code === 'PRICE_CHANGED' && snapshot) {
        await menu.refetch();
        cart.acceptPrices(snapshot);
      }
      toast(errText(e), 'error');
    }
  }

  return (
    <div role="dialog" aria-modal="true" aria-label={t('orderFor', { label })} className="fixed inset-0 z-40 flex flex-col bg-paper text-ink">
      <header className="flex items-center justify-between gap-2 border-b border-line bg-card px-4 py-2">
        <h2 className="text-lg font-bold">{t('orderFor', { label })}</h2>
        <IconButton label={tc('close')} icon={X} onClick={onClose} />
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto lg:grid lg:grid-cols-[1fr_24rem] lg:overflow-hidden">
        <div className="lg:min-h-0 lg:overflow-y-auto">
          {menu.isPending ? <SkeletonList className="m-4" /> : null}
          {menu.isError ? <ErrorNote className="m-4" message={errText(menu.error)} onRetry={() => void menu.refetch()} /> : null}
          {snapshot ? <MenuBrowser menu={snapshot as unknown as MenuView} soldOut={soldOut} timeZone={me.data?.branch.timezone ?? 'Asia/Karachi'} onPick={setItem} dense footerSpace="pb-8" /> : null}
        </div>
        <aside className="border-t border-line bg-card p-4 lg:flex lg:min-h-0 lg:flex-col lg:overflow-y-auto lg:border-s lg:border-t-0">
          <h3 className="mb-2 font-bold">{t('cart')}</h3>
          {cart.lines.length === 0 ? <p className="text-muted">{t('cartEmpty')}</p> : null}
          <ul className="divide-y divide-line">
            {cart.lines.map((l) => {
              const it = snapshot ? findItem(snapshot, l.itemId) : undefined;
              const name = it ? pick(locale, it.nameEn, it.nameUr) : '';
              return (
                <li key={l.key} className="flex items-center gap-3 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">{name}</p>
                    {l.note ? <p className="text-sm text-muted">{l.note}</p> : null}
                    <p className="text-sm tnum">{formatPaisa(l.seenUnitPaisa * l.quantity, locale)}</p>
                  </div>
                  <Stepper label={name} min={0} max={menu.data?.maxQty ?? 20} value={l.quantity} onChange={(n) => cart.setQuantity(l.key, n)} />
                </li>
              );
            })}
          </ul>
        </aside>
      </div>
      <footer className="flex items-center gap-4 border-t border-line bg-card px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <span className="text-xl font-bold tnum">{formatPaisa(cart.totalPaisa, locale)}</span>
        <Button size="lg" icon={Send} className="flex-1" disabled={cart.lines.length === 0} busy={place.isPending} onClick={send}>
          {t('send')}
        </Button>
      </footer>
      {snapshot ? (
        <ItemSheet
          menu={snapshot}
          item={item}
          soldOut={item ? soldOut.has(item.id) : false}
          canOrder
          noteMax={menu.data?.noteMax ?? 0}
          maxQty={menu.data?.maxQty ?? 20}
          onClose={() => setItem(null)}
          onSubmit={(line) => {
            cart.add(line, menu.data?.maxQty ?? 20);
            setItem(null);
          }}
        />
      ) : null}
    </div>
  );
}
