'use client';

import { Brand } from '@/components/brand';
import { ClipboardList, ConciergeBell, Megaphone, MessageCircleQuestion, ReceiptText, ShoppingBag, UtensilsCrossed, WifiOff } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import dynamic from 'next/dynamic';
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from 'react';

import { buzz, flyTo, Roll, TabGlide } from '@/components/motion';

import { Button, cn, EmptyState } from '@/components/ui';
import { LanguageToggle } from '@/components/language';
import { toast } from '@/components/ui/toast';
import { schemeVars } from '@/core/client/color';
import { Look } from '@/core/client/scheme';
import { useMoney } from '@/core/region/client';
import { designCss, own } from '@/modules/config/client';
import { findItem, type MenuSnapshot } from '@/modules/menu/client';
import { MenuBrowser, type MenuItemView, type MenuView } from '../menu/browser';
import { useCart, type CartEntry } from '../menu/cart';
import { ItemSheet } from '../menu/item-sheet';
import { AssistSheet } from './assist';
import { useGuestMenu, useGuestState, type Menu, type State } from './api';
import { CartSheet } from './cart-sheet';
import { JoinTable } from './join';
import { Logo, RestaurantLinks } from './look';
import { OrdersView } from './orders';
import { housePicks, Picks, Placed, Welcome } from './welcome';

// Loaded when first opened, so the menu itself stays light (§10.4).
const ChatSheet = dynamic(() => import('./chat').then((m) => m.ChatSheet), { ssr: false });
const BillView = dynamic(() => import('./bill').then((m) => m.BillView));

type Tab = 'menu' | 'orders' | 'bill';

/** How tall something really is: the header changes with the logo, the text size and the offline line. */
function useHeight(ref: RefObject<HTMLElement | null>, first: number): number {
  const [height, setHeight] = useState(first);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setHeight(Math.floor(el.getBoundingClientRect().height)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return height;
}

export function GuestApp({ token, initialState, initialMenu, product, frame, onLanguage }: { token: string; initialState: State; initialMenu: Menu | null; product: string; frame?: boolean; /** Instead of changing this browser's language. */ onLanguage?: () => void }) {
  const money = useMoney();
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
  const [placed, setPlaced] = useState<number | null>(null);
  const cartBar = useRef<HTMLButtonElement>(null);
  const nav = useRef<HTMLElement>(null);
  const header = useRef<HTMLElement>(null);
  const headerHeight = useHeight(header, 61);

  const soldOut = useMemo(() => new Set(state.soldOut), [state.soldOut]);
  const { restaurant } = state;
  const { design } = restaurant;
  const scheme = useMemo(
    () => schemeVars({ color: restaurant.color, accent: restaurant.accent, surface: restaurant.surface }),
    [restaurant.color, restaurant.accent, restaurant.surface],
  );
  const openOrders = state.orders.filter((o) => !['SERVED', 'CANCELLED', 'REJECTED'].includes(o.status)).length;
  const picks = useMemo(() => (menu ? housePicks((menu.menu as unknown as MenuView).items, soldOut) : []), [menu, soldOut]);
  const canOrder = state.ordering.allowed;
  const waiting = state.service.requests.find((r) => r.status === 'open' || r.status === 'acknowledged');

  const donePlaced = useCallback(() => setPlaced(null), []);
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
    <div style={scheme.style as CSSProperties} className={cn('mx-auto min-h-dvh max-w-3xl bg-paper text-ink', scheme.className, frame && 'max-w-none')}>
      <Look scheme={{ color: restaurant.color, accent: restaurant.accent, surface: restaurant.surface }} css={designCss(design)} />
      <header ref={header} className={cn('sticky top-0 z-30 shadow-lift-1', design.header.tone === 'colour' ? 'bar-brand' : 'bg-card/90 backdrop-blur-lg')}>
        <div className="flex items-center gap-2.5 px-4 py-2">
          {restaurant.logo && design.header.show !== 'name' ? <Logo src={restaurant.logo} shape={design.header.logo} className="enter-pop" /> : null}
          <div className="min-w-0 flex-1">
            <p dir="auto" lang={/[\u0600-\u06ff]/.test(restaurant.name) ? 'ur' : 'en'} className={cn('line-clamp-2 w-fit max-w-full font-display text-lg leading-[1.15] font-extrabold tracking-tight wrap-break-word max-[359px]:text-[0.9rem]', restaurant.logo && design.header.show === 'logo' && 'sr-only')}>{restaurant.name}</p>
            <p className="truncate text-sm text-muted">{state.takeaway ? t('takeawayHeader') : tc('table', { label: state.table })}</p>
          </div>
          {state.restaurant.languages.length > 1 ? <LanguageToggle onSwitch={onLanguage} className="min-h-10 px-2.5 text-sm" /> : null}
          {state.service.enabled ? (
            <Button size="sm" icon={ConciergeBell} onClick={() => setAssistOpen(true)} className={cn('min-h-11 bg-brand px-3 text-sm text-on-brand', waiting && 'halo overflow-visible after:hidden [&_svg]:origin-top [&_svg]:animate-[ring-bell_2.6s_var(--ease-in-out)_infinite]')}>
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
        <main key="menu" className="enter">
          {state.ordering.reason ? (
            <p role="status" className="mx-4 mt-3 rounded-xl bg-s-hold-soft px-4 py-3 text-[0.9375rem] font-medium text-s-hold">
              {t.has(`closed.${state.ordering.reason}`) ? t(`closed.${state.ordering.reason}`) : t('closed.paused')}
            </p>
          ) : null}
          {design.notice && own(design.notice, locale, '') ? (
            <p role="note" className="mx-4 mt-3 flex items-start gap-2.5 rounded-xl bg-brand-soft px-4 py-3 font-semibold text-brand-strong">
              <Megaphone className="mt-0.5 size-5 shrink-0" aria-hidden />
              <span dir="auto">{own(design.notice, locale, '')}</span>
            </p>
          ) : null}
          <JoinTable token={token} state={state} refresh={refresh} className="mx-4 mt-3" />
          {!menu || !state.restaurant.menuVisible ? (
            <EmptyState icon={UtensilsCrossed} title={t('noMenu')} hint={t('noMenuHint')} />
          ) : (
            <MenuBrowser
              intro={
                <>
                  <Welcome restaurant={restaurant} picks={picks} />
                  {design.menu.picks && picks.length > 1 ? (
                    <Picks
                      items={picks}
                      title={own(design.menu.picksTitle, locale, t('picks'))}
                      badges={design.menu.badges}
                      onPick={(i) => {
                        setEditing(null);
                        setItem(i);
                      }}
                    />
                  ) : null}
                </>
              }
              menu={menu.menu as unknown as MenuView}
              soldOut={soldOut}
              timeZone={state.restaurant.timezone}
              stickyTop={headerHeight}
              look={design.menu}
              onPick={(i) => {
                setEditing(null);
                setItem(i);
              }}
            />
          )}
        </main>
      ) : null}
      {tab === 'orders' ? <OrdersView key="orders" token={token} state={state} refresh={refresh} onMore={() => setTab('menu')} /> : null}
      {tab === 'bill' ? (
        <div key="bill" className="enter">
          <BillView token={token} state={state} refresh={refresh} />
        </div>
      ) : null}

      {tab === 'menu' ? <RestaurantLinks links={design.links} className="pt-8" /> : null}
      {state.restaurant.poweredBy ? (
        <p className="flex items-center justify-center gap-2 pt-6 pb-36 text-sm text-muted">
          <Brand kind="mark" height={18} decorative />
          {tc('poweredBy', { product })}
        </p>
      ) : (
        <div className="pb-32" />
      )}

      {/* Bottom bar: cart on top of the three places a guest can be. */}
      <div className={cn('fixed inset-x-0 bottom-0 z-30 mx-auto max-w-3xl', frame && 'max-w-none')}>
        <div className="flex items-end justify-between gap-3 px-4 pb-3">
          {tab === 'menu' && cart.count > 0 ? (
            <button ref={cartBar} type="button" onClick={() => setCartOpen(true)} className="cart-in press glint flex min-h-15 flex-1 items-center gap-3 rounded-bar bg-brand px-4 text-on-brand shadow-[var(--sheen),0_16px_34px_-10px_color-mix(in_oklab,var(--brand)_80%,black)]">
              <span key={cart.count} className="swap relative grid size-10 place-items-center rounded-xl bg-black/20" aria-hidden>
                <ShoppingBag className="size-6" />
                <span className="absolute -end-1.5 -top-1.5 min-w-5.5 rounded-full bg-white px-1 text-center text-sm leading-5.5 font-extrabold text-[#0e2529] tnum">{cart.count}</span>
              </span>
              <span className="flex-1 text-start text-lg font-bold whitespace-nowrap">{t('viewCart')}</span>
              <span className="sr-only">{t('items', { n: cart.count })}</span>
              <span className="text-lg font-bold tnum">
                <Roll>{money(cart.totalPaisa)}</Roll>
              </span>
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
              className={cn('cart-in press flex min-h-15 items-center gap-2 rounded-bar border border-line bg-card px-4 font-semibold text-brand-strong shadow-lift-3', cart.count > 0 && 'px-4')}
            >
              <MessageCircleQuestion className="bob size-6" aria-hidden />
              {cart.count > 0 ? null : <span>{t('ai.open')}</span>}
            </button>
          ) : null}
        </div>
        <nav ref={nav} className="relative grid grid-cols-3 gap-1 border-t border-line bg-card/95 px-2 pt-1 pb-[max(0.25rem,env(safe-area-inset-bottom))] backdrop-blur-lg" aria-label={t('menu')}>
          <TabGlide strip={nav} active={tab} className="rounded-2xl bg-brand-soft" />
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
          soldOutIds={soldOut}
          onOpen={(id) => {
            const found = findItem(menu.menu as unknown as MenuSnapshot, id) as MenuItemView | undefined;
            if (!found) return;
            setEditing(null);
            setItem(found);
          }}
          onClose={() => {
            setItem(null);
            setEditing(null);
          }}
          onSubmit={(line) => {
            if (editing) cart.replace(editing.key, line);
            else {
              cart.add(line, state.ordering.maxQty);
              buzz(12);
              const photo = document.querySelector('[data-sheet-photo]');
              // The bar appears with the first dish, so wait until it is there to fly into.
              requestAnimationFrame(() => requestAnimationFrame(() => flyTo(photo, cartBar.current)));
            }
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
          onSuggest={(id) => {
            const found = findItem(menu.menu as unknown as MenuSnapshot, id) as MenuItemView | undefined;
            if (!found) return;
            setCartOpen(false);
            setEditing(null);
            setItem(found);
          }}
          onPlaced={(n, pending) => {
            setCartOpen(false);
            setTab('orders');
            setPlaced(n);
            buzz(30);
            toast(pending ? t('orderedPending', { n }) : t('ordered', { n }), 'ok', 4500);
            window.scrollTo({ top: 0 });
            void refresh();
          }}
        />
      ) : null}
      {placed !== null ? <Placed number={placed} pattern={design.banner.pattern} onDone={donePlaced} /> : null}
      <AssistSheet token={token} open={assistOpen} onOpenChange={setAssistOpen} state={state} refresh={refresh} />
      {chatEver && menu ? (
        <ChatSheet token={token} open={chatOpen} onOpenChange={setChatOpen} state={state} menu={menu.menu as unknown as MenuView} onOpenItem={openItem} onAddLines={(lines) => lines.forEach((l) => cart.add(l, state.ordering.maxQty))} onCallWaiter={() => void refresh()} />
      ) : null}
    </div>
  );
}

function TabButton({ icon: Icon, label, active, count, dot, onClick }: { icon: typeof ClipboardList; label: string; active: boolean; count?: number; dot?: boolean; onClick: () => void }) {
  return (
    <button type="button" data-active={active} aria-current={active ? 'page' : undefined} onClick={onClick} className={cn('press relative flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-2xl text-sm font-semibold', active ? 'text-brand-strong' : 'text-muted')}>
      <span className="relative">
        <span key={String(active)} className={cn('block', active && 'nav-hop')}>
          <Icon className="size-6" aria-hidden />
        </span>
        {count ? (
          <span key={count} className="swap absolute -end-2.5 -top-1.5 min-w-5 rounded-full bg-brand px-1 text-center text-xs leading-5 text-on-brand tnum">
            {count}
          </span>
        ) : null}
        {dot ? <span className="live-dot absolute -end-1.5 -top-1 text-s-prep" aria-hidden /> : null}
      </span>
      {label}
    </button>
  );
}
