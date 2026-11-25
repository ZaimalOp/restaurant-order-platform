'use client';

import { Flame, Leaf, Plus, Search, X } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, useState } from 'react';

import { cn, EmptyState } from '@/components/ui';
import { pick } from '@/core/i18n';
import { formatPaisa } from '@/core/money';
import { clock } from '@/core/time';
import { fromPrice, isCategoryOpen, searchItems, type MenuSnapshot, type SnapItem } from '@/modules/menu/client';

/** Menu list shared by the guest app and staff order entry. */
export type MenuItemView = SnapItem & { images?: { s: string; m: string; l: string } | null };
export type MenuView = Omit<MenuSnapshot, 'items'> & { items: MenuItemView[] };

export function Photo({ images, alt, className, sizes }: { images: { s: string; m: string; l: string }; alt: string; className?: string; sizes: string }) {
  return <img src={images.s} srcSet={`${images.s} 320w, ${images.m} 640w, ${images.l} 1080w`} sizes={sizes} alt={alt} loading="lazy" decoding="async" className={cn('bg-sunk object-cover', className)} />;
}

export function ItemBadges({ item }: { item: SnapItem }) {
  const t = useTranslations('common');
  return (
    <>
      {item.spice ? (
        <span className="inline-flex items-center gap-0.5 text-sm font-medium text-s-alert">
          {Array.from({ length: item.spice }, (_, i) => (
            <Flame key={i} className="size-3.5" aria-hidden />
          ))}
          <span className="sr-only">{t('spice', { n: String(item.spice) })}</span>
        </span>
      ) : null}
      {item.veg ? (
        <span className="inline-flex items-center gap-1 text-sm font-medium text-s-ready">
          <Leaf className="size-3.5" aria-hidden />
          {t('vegetarian')}
        </span>
      ) : null}
      {item.tags
        .filter((x) => ['signature', 'new', 'bestseller', 'chef_pick'].includes(x))
        .slice(0, 1)
        .map((x) => (
          <span key={x} className="rounded-full bg-brand-soft px-2 py-0.5 text-xs font-semibold text-brand-strong">
            {t(`tag.${x}`)}
          </span>
        ))}
    </>
  );
}

export function ItemCard({ item, soldOut, closed, onPick, dense }: { item: MenuItemView; soldOut: boolean; closed?: string | null; onPick: (i: MenuItemView) => void; dense?: boolean }) {
  const locale = useLocale();
  const t = useTranslations('guest');
  const tc = useTranslations('common');
  const { paisa, isFrom } = fromPrice(item);
  const name = pick(locale, item.nameEn, item.nameUr);
  const description = pick(locale, item.descriptionEn, item.descriptionUr);
  const price = formatPaisa(paisa, locale);
  return (
    <button
      type="button"
      onClick={() => onPick(item)}
      aria-disabled={soldOut || undefined}
      className={cn('press group flex w-full items-stretch gap-3 rounded-2xl bg-card p-3 text-start', soldOut && 'opacity-60')}
    >
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-base leading-snug font-semibold">{name}</span>
        {description && !dense ? <span className="mt-0.5 line-clamp-2 text-sm leading-snug text-muted">{description}</span> : null}
        <span className="mt-auto flex flex-wrap items-center gap-x-2.5 gap-y-1 pt-2">
          <span className="font-bold tnum">{isFrom ? t('from', { price }) : price}</span>
          <ItemBadges item={item} />
        </span>
        {soldOut ? <span className="mt-1 text-sm font-semibold text-s-alert">{tc('soldOut')}</span> : closed ? <span className="mt-1 text-sm font-medium text-muted">{closed}</span> : null}
      </span>
      {item.images && !dense ? (
        <span className="relative shrink-0">
          <Photo images={item.images} alt="" sizes="104px" className="size-26 rounded-xl" />
          {soldOut ? null : (
            <span className="absolute -end-1.5 -bottom-1.5 grid size-9 place-items-center rounded-full bg-brand text-on-brand ring-4 ring-card" aria-hidden>
              <Plus className="size-5" />
            </span>
          )}
        </span>
      ) : soldOut ? null : (
        <span className="grid size-9 shrink-0 place-items-center self-center rounded-full bg-brand-soft text-brand-strong" aria-hidden>
          <Plus className="size-5" />
        </span>
      )}
    </button>
  );
}

/** Sticky category tabs that follow the scroll, with search over English, Urdu and Roman Urdu. */
export function MenuBrowser({ menu, soldOut, timeZone, onPick, stickyTop = 0, dense, footerSpace = 'pb-32' }: { menu: MenuView; soldOut: ReadonlySet<string>; timeZone: string; onPick: (i: MenuItemView) => void; stickyTop?: number; dense?: boolean; footerSpace?: string }) {
  const locale = useLocale();
  const t = useTranslations('guest');
  const tc = useTranslations('common');
  const [q, setQ] = useState('');
  const [active, setActive] = useState(menu.categories[0]?.id ?? '');
  const tabs = useRef<HTMLDivElement>(null);
  const jumping = useRef(false);
  // Category hours are re-checked each minute without reloading the menu.
  const [now, setNow] = useState(() => clock.now());
  useEffect(() => {
    const i = setInterval(() => setNow(clock.now()), 60_000);
    return () => clearInterval(i);
  }, []);

  const found = useMemo(() => (q.trim() ? (searchItems(menu as MenuSnapshot, q) as MenuItemView[]) : null), [menu, q]);
  const byCategory = useMemo(() => new Map(menu.categories.map((c) => [c.id, menu.items.filter((i) => i.categoryId === c.id)])), [menu]);

  useEffect(() => {
    if (found) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (jumping.current) return;
        const top = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (top) setActive(top.target.id.slice(4));
      },
      { rootMargin: `-${stickyTop + 120}px 0px -55% 0px` },
    );
    for (const c of menu.categories) {
      const el = document.getElementById(`cat-${c.id}`);
      if (el) io.observe(el);
    }
    return () => io.disconnect();
  }, [menu, found, stickyTop]);

  useEffect(() => {
    const strip = tabs.current;
    const tab = strip?.querySelector<HTMLElement>('[aria-current="true"]');
    if (strip && tab) strip.scrollTo({ left: tab.offsetLeft - strip.clientWidth / 2 + tab.clientWidth / 2, behavior: 'smooth' });
  }, [active]);

  function jump(id: string) {
    setActive(id);
    jumping.current = true;
    const el = document.getElementById(`cat-${id}`);
    if (el) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - stickyTop - 118, behavior: 'smooth' });
    setTimeout(() => (jumping.current = false), 700);
  }

  return (
    <div className={footerSpace}>
      <div className="sticky z-20 bg-paper" style={{ top: stickyTop }}>
        <div className="px-4 pt-3 pb-2">
          <div className="relative">
            <Search className="pointer-events-none absolute start-3 top-1/2 size-5 -translate-y-1/2 text-muted" aria-hidden />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={t('searchPlaceholder')}
              aria-label={tc('search')}
              className="min-h-11 w-full rounded-xl border border-line bg-card ps-10 pe-11 text-base placeholder:text-muted [&::-webkit-search-cancel-button]:hidden"
            />
            {q ? (
              <button type="button" aria-label={t('searchClear')} onClick={() => setQ('')} className="absolute end-0 top-0 grid size-11 place-items-center">
                <X className="size-5" aria-hidden />
              </button>
            ) : null}
          </div>
        </div>
        {found ? null : (
          <div ref={tabs} className="flex gap-1.5 overflow-x-auto border-b border-line px-4 pb-2 [scrollbar-width:none]">
            {menu.categories.map((c) => (
              <button
                key={c.id}
                type="button"
                aria-current={active === c.id}
                onClick={() => jump(c.id)}
                className={cn('press min-h-11 shrink-0 rounded-full px-4 text-[15px] font-semibold', active === c.id ? 'bg-brand text-on-brand' : 'bg-card text-ink')}
              >
                {pick(locale, c.nameEn, c.nameUr)}
              </button>
            ))}
          </div>
        )}
      </div>

      {found ? (
        <div className="space-y-2.5 px-4 pt-3">
          {found.length === 0 ? <EmptyState icon={Search} title={t('noResults', { q })} hint={t('noResultsHint')} /> : null}
          {found.map((i) => (
            <ItemCard key={i.id} item={i} soldOut={soldOut.has(i.id)} onPick={onPick} dense={dense} />
          ))}
        </div>
      ) : (
        menu.categories.map((c) => {
          const open = isCategoryOpen(c, now, timeZone);
          const closed = open || !c.schedule ? null : t('servedFrom', { from: c.schedule.from, to: c.schedule.to });
          return (
            <section key={c.id} id={`cat-${c.id}`} className="px-4 pt-5" aria-labelledby={`h-${c.id}`}>
              <div className="mb-2.5 flex items-baseline justify-between gap-3">
                <h2 id={`h-${c.id}`} className="text-xl font-bold">
                  {pick(locale, c.nameEn, c.nameUr)}
                </h2>
                {c.schedule ? <span className="text-sm text-muted">{t('servedFrom', { from: c.schedule.from, to: c.schedule.to })}</span> : null}
              </div>
              <div className={cn('grid gap-2.5', dense ? 'sm:grid-cols-2 xl:grid-cols-3' : 'md:grid-cols-2')}>
                {(byCategory.get(c.id) ?? []).map((i) => (
                  <ItemCard key={i.id} item={i} soldOut={soldOut.has(i.id)} closed={closed} onPick={onPick} dense={dense} />
                ))}
              </div>
            </section>
          );
        })
      )}
    </div>
  );
}
