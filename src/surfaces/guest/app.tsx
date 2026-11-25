'use client';

import { ClipboardList, ConciergeBell, MessageCircleQuestion, ReceiptText, ShoppingBag, UtensilsCrossed, WifiOff } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import dynamic from 'next/dynamic';
import { useCallback, useMemo, useState, type CSSProperties } from 'react';

import { Button, cn, EmptyState } from '@/components/ui';
import { LanguageToggle } from '@/components/language';
import { toast } from '@/components/ui/toast';
import { brandVars } from '@/core/client/color';
import { formatPaisa } from '@/core/money';
import { findItem, type MenuSnapshot } from '@/modules/menu/client';
import { MenuBrowser, type MenuItemView, type MenuView } from '../menu/browser';
import { useCart, type CartEntry } from '../menu/cart';
import { ItemSheet } from '../menu/item-sheet';
import { AssistSheet } from './assist';
import { useGuestMenu, useGuestState, type Menu, type State } from './api';
import { CartSheet } from './cart-sheet';
import { OrdersView } from './orders';

// Loaded when first opened, so the menu itself stays light (§10.4).
const ChatSheet = dynamic(() => import('./chat').then((m) => m.ChatSheet), { ssr: false });
const BillView = dynamic(() => import('./bill').then((m) => m.BillView));

type Tab = 'menu' | 'orders' | 'bill';

export function GuestApp({ token, initialState, initialMenu, product, frame }: { token: string; initialState: State; initialMenu: Menu | null; product: string; frame?: boolean }) {
  const t = useTranslations('guest');
  const tc = useTranslations('common');
  const locale = useLocale();
  const { state, refresh, offline } = useGuestState(token, initialState);
  const menu = useGuestMenu(token, initialMenu, state.menuVersionId);
  const cart = useCart(`cart:${token}`);
  const [tab, setTab] = useState<Tab>('menu');
  const [item, setItem] = useState<MenuItemView | null>(null);
  const [editing, setEditing] = useState<CartEntry | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [assistOpen, setAssistOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatEver, setChatEver] = useState(false);

  const soldOut = useMemo(() => new Set(state.soldOut), [state.soldOut]);
  const vars = useMemo(() => brandVars(state.restaurant.color) as CSSProperties, [state.restaurant.color]);
  const openOrders = state.orders.filter((o) => !['SERVED', 'CANCELLED', 'REJECTED'].includes(o.status)).length;
  const canOrder = state.ordering.allowed;
  const waiting = state.service.requests.find((r) => r.status === 'open' || r.status === 'acknowledged');

  const openItem = useCallback(
    (id: string) => {
      const found = menu ? (findItem(menu.menu as unknown as MenuSnapshot, id) as MenuItemView | undefined) : undefined;
      if (found) {
        setEditing(null);
        setItem(found);
      }
    },
    [menu],
  );

  return (
    <div style={vars} className={cn('mx-auto min-h-dvh max-w-3xl', frame && 'max-w-none')}>
      <header className="sticky top-0 z-30 border-b border-line bg-card">
        <div className="flex items-center gap-2.5 px-4 py-2">
          {state.restaurant.logo ? <img src={state.restaurant.logo} alt="" className="size-10 shrink-0 rounded-xl object-cover" /> : null}
          <div className="min-w-0 flex-1">
            <p className="truncate leading-tight font-bold">{state.restaurant.name}</p>
            <p className="truncate text-sm text-muted">{tc('table', { label: state.table })}</p>
          </div>
          {state.restaurant.languages.length > 1 ? <LanguageToggle className="min-h-10 px-2.5 text-sm" /> : null}
          {state.service.enabled ? (
            <Button size="sm" icon={ConciergeBell} onClick={() => setAssistOpen(true)} className="min-h-11 bg-brand px-3 text-sm text-on-brand">
              <span className="max-w-[5.5rem] truncate">{waiting ? (waiting.status === 'acknowledged' ? t('onTheWay') : t('notifiedShort')) : t('callWaiter')}</span>
            </Button>
          ) : null}
        </div>
        {offline ? (
          <p role="status" className="flex items-center justify-center gap-2 bg-s-prep-soft px-4 py-1.5 text-sm font-semibold text-s-prep">
            <WifiOff className="size-4" aria-hidden />
            {t('offline')}
          </p>
        ) : null}
      </header>

      {tab === 'menu' ? (
        <main>
          {state.ordering.reason ? (
            <p role="status" className="mx-4 mt-3 rounded-xl bg-s-hold-soft px-4 py-3 text-[15px] font-medium text-s-hold">
              {t.has(`closed.${state.ordering.reason}`) ? t(`closed.${state.ordering.reason}`) : t('closed.paused')}
            </p>
          ) : null}
          {!menu || !state.restaurant.menuVisible ? (
            <EmptyState icon={UtensilsCrossed} title={t('noMenu')} hint={t('noMenuHint')} />
          ) : (
            <MenuBrowser
              menu={menu.menu as unknown as MenuView}
              soldOut={soldOut}
              timeZone={state.restaurant.timezone}
              stickyTop={61}
              onPick={(i) => {
                setEditing(null);
                setItem(i);
              }}
            />
          )}
        </main>
      ) : null}
      {tab === 'orders' ? <OrdersView token={token} state={state} refresh={refresh} onMore={() => setTab('menu')} /> : null}
      {tab === 'bill' ? <BillView token={token} state={state} refresh={refresh} /> : null}

      {state.restaurant.poweredBy ? <p className="pt-6 pb-36 text-center text-sm text-muted">{tc('poweredBy', { product })}</p> : <div className="pb-32" />}

      {/* Bottom bar: cart on top of the three places a guest can be. */}
      <div className={cn('fixed inset-x-0 bottom-0 z-30 mx-auto max-w-3xl', frame && 'max-w-none')}>
        <div className="flex items-end justify-between gap-3 px-4 pb-3">
          {tab === 'menu' && cart.count > 0 ? (
            <button type="button" onClick={() => setCartOpen(true)} className="press flex min-h-14 flex-1 items-center gap-3 rounded-2xl bg-brand px-4 text-on-brand shadow-lg">
              <ShoppingBag className="size-6" aria-hidden />
              <span className="flex-1 text-start font-bold">{t('viewCart')}</span>
              <span className="font-semibold tnum">{t('items', { n: cart.count })}</span>
              <span className="font-bold tnum">{formatPaisa(cart.totalPaisa, locale)}</span>
            </button>
          ) : (
            <span />
          )}
          {tab === 'menu' && state.ai.enabled && menu ? (
            <button
              type="button"
              onClick={() => {
                setChatEver(true);
                setChatOpen(true);
              }}
              aria-label={t('ai.open')}
              className={cn('press flex min-h-14 items-center gap-2 rounded-2xl border border-line bg-card px-4 font-semibold text-brand-strong shadow-lg', cart.count > 0 && 'px-3.5')}
            >
              <MessageCircleQuestion className="size-6" aria-hidden />
              {cart.count > 0 ? null : <span>{t('ai.open')}</span>}
            </button>
          ) : null}
        </div>
        <nav className="grid grid-cols-3 border-t border-line bg-card pb-[env(safe-area-inset-bottom)]" aria-label={t('menu')}>
          <TabButton icon={UtensilsCrossed} label={t('menu')} active={tab === 'menu'} onClick={() => setTab('menu')} />
          <TabButton icon={ClipboardList} label={t('orders')} active={tab === 'orders'} count={openOrders} onClick={() => setTab('orders')} />
          <TabButton icon={ReceiptText} label={t('billTab')} active={tab === 'bill'} dot={state.bill !== null && state.bill.status !== 'PAID'} onClick={() => setTab('bill')} />
        </nav>
      </div>

      {menu ? (
        <ItemSheet
          menu={menu.menu as unknown as MenuSnapshot}
          item={item}
          initial={editing}
          soldOut={item ? soldOut.has(item.id) : false}
          canOrder={canOrder}
          noteMax={state.ordering.notes}
          maxQty={state.ordering.maxQty}
          onClose={() => {
            setItem(null);
            setEditing(null);
          }}
          onSubmit={(line) => {
            if (editing) cart.replace(editing.key, line);
            else cart.add(line, state.ordering.maxQty);
            setItem(null);
            if (editing) setCartOpen(true);
            setEditing(null);
          }}
        />
      ) : null}
      {menu ? (
        <CartSheet
          token={token}
          open={cartOpen}
          onOpenChange={setCartOpen}
          cart={cart}
          menu={menu.menu as unknown as MenuSnapshot}
          state={state}
          onEdit={(line) => {
            const found = findItem(menu.menu as unknown as MenuSnapshot, line.itemId) as MenuItemView | undefined;
            if (!found) return;
            setCartOpen(false);
            setEditing(line);
            setItem(found);
          }}
          onPlaced={(n, pending) => {
            setCartOpen(false);
            setTab('orders');
            toast(pending ? t('orderedPending', { n }) : t('ordered', { n }), 'ok', 4500);
            window.scrollTo({ top: 0 });
            void refresh();
          }}
        />
      ) : null}
      <AssistSheet token={token} open={assistOpen} onOpenChange={setAssistOpen} state={state} refresh={refresh} />
      {chatEver && menu ? (
        <ChatSheet token={token} open={chatOpen} onOpenChange={setChatOpen} state={state} menu={menu.menu as unknown as MenuView} onOpenItem={openItem} onAddLines={(lines) => lines.forEach((l) => cart.add(l, state.ordering.maxQty))} onCallWaiter={() => void refresh()} />
      ) : null}
    </div>
  );
}

function TabButton({ icon: Icon, label, active, count, dot, onClick }: { icon: typeof ClipboardList; label: string; active: boolean; count?: number; dot?: boolean; onClick: () => void }) {
  return (
    <button type="button" aria-current={active ? 'page' : undefined} onClick={onClick} className={cn('relative flex min-h-15 flex-col items-center justify-center gap-0.5 text-sm font-semibold', active ? 'text-brand-strong' : 'text-muted')}>
      <span className="relative">
        <Icon className="size-6" aria-hidden />
        {count ? <span className="absolute -end-2.5 -top-1.5 min-w-5 rounded-full bg-s-new px-1 text-center text-xs leading-5 text-white tnum">{count}</span> : null}
        {dot ? <span className="absolute -end-1 -top-0.5 size-2.5 rounded-full bg-s-prep" aria-hidden /> : null}
      </span>
      {label}
    </button>
  );
}
