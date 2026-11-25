'use client';

import { Check, Flame } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef, type CSSProperties } from 'react';

import { burst, calm, Roll } from '@/components/motion';
import { cn } from '@/components/ui';
import { pick } from '@/core/i18n';
import { formatPaisa } from '@/core/money';
import { clock } from '@/core/time';
import { fromPrice } from '@/modules/menu/client';
import { Photo, type MenuItemView } from '../menu/browser';
import type { State } from './api';

/** What the restaurant itself marked as special, with a photo, and still available. */
export function housePicks(items: MenuItemView[], soldOut: ReadonlySet<string>): MenuItemView[] {
  const rank = (i: MenuItemView) => ['signature', 'chef_pick', 'bestseller', 'new'].findIndex((t) => (i.tags as string[]).includes(t));
  return items
    .filter((i) => i.images && !soldOut.has(i.id) && rank(i) >= 0)
    .sort((a, b) => rank(a) - rank(b))
    .slice(0, 8);
}

function hourIn(timeZone: string): number {
  return Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone }).format(clock.now()));
}

/** The restaurant's own front door: its colour, its name, three of its dishes. */
export function Welcome({ state, picks }: { state: State; picks: MenuItemView[] }) {
  const t = useTranslations('guest');
  const tc = useTranslations('common');
  const h = hourIn(state.restaurant.timezone);
  const part = h < 5 ? 'night' : h < 12 ? 'morning' : h < 17 ? 'afternoon' : h < 22 ? 'evening' : 'night';
  return (
    <section className="relative isolate mx-4 mt-4 overflow-hidden rounded-[1.75rem] bg-brand text-on-brand shadow-lift-2">
      <span aria-hidden className="absolute inset-0 -z-10 bg-[radial-gradient(90%_120%_at_85%_10%,rgb(255_255_255/0.28),transparent_60%),linear-gradient(160deg,transparent_30%,rgb(0_0_0/0.28))]" />
      <span aria-hidden className="guest-lattice star-lattice absolute -inset-[72px] -z-10" />
      <div className={cn('flex min-h-44 flex-col justify-center py-6 ps-5', picks.length >= 3 ? 'pe-[44%]' : 'pe-5')}>
        <p className="enter text-[15px] font-semibold opacity-95" suppressHydrationWarning>
          {t(`hello.${part}`)}
        </p>
        <p className="enter mt-1 font-display text-[1.75rem] leading-[1.05] font-extrabold tracking-tight text-balance" style={{ '--i': 1 } as CSSProperties}>
          {t('heroAsk')}
        </p>
        <p className="enter mt-3 w-fit rounded-full bg-black/25 px-3 py-1 text-sm font-semibold text-white" style={{ '--i': 2 } as CSSProperties}>
          {tc('table', { label: state.table })}
        </p>
      </div>
      {picks.length >= 3 ? (
        <div aria-hidden className="absolute inset-y-0 end-0 w-[46%]">
          {picks.slice(0, 3).map((p, i) => (
            <span key={p.id} className={cn('enter-pop absolute block overflow-hidden rounded-full ring-4 ring-white/85', ['end-6 top-4 size-28', 'end-28 bottom-3 size-20', '-end-5 -bottom-5 size-26'][i])} style={{ '--i': i * 3 + 2 } as CSSProperties}>
              <span className="bob block size-full" style={{ animationDelay: `${i * -1100}ms` }}>
                <Photo images={p.images!} alt="" sizes="112px" className="size-full scale-125" />
              </span>
            </span>
          ))}
        </div>
      ) : null}
    </section>
  );
}

/** A row to swipe through. The card in the middle stands a little taller. */
export function Picks({ items, onPick }: { items: MenuItemView[]; onPick: (i: MenuItemView) => void }) {
  const t = useTranslations('guest');
  const tc = useTranslations('common');
  const locale = useLocale();
  return (
    <section aria-labelledby="picks-h" className="pt-6">
      <h2 id="picks-h" className="px-4 font-display text-2xl font-extrabold tracking-tight">
        {t('picks')}
      </h2>
      <div className="flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pt-3 pb-5 [scrollbar-width:none]">
        {items.map((i, n) => {
          const { paisa, isFrom } = fromPrice(i);
          const name = pick(locale, i.nameEn, i.nameUr);
          const price = formatPaisa(paisa, locale);
          const tag = i.tags.find((x) => ['signature', 'chef_pick', 'bestseller', 'new'].includes(x));
          return (
            <button key={i.id} type="button" aria-label={t('pickLabel', { name })} onClick={() => onPick(i)} className="pick-card press enter relative w-[13.5rem] shrink-0 snap-center overflow-hidden rounded-[1.5rem] bg-card text-start shadow-lift-2" style={{ '--i': n } as CSSProperties}>
              <span className="relative block aspect-[5/4] overflow-hidden">
                <Photo images={i.images!} alt="" sizes="216px" className="photo-drift size-full" />
                <span aria-hidden className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/45 to-transparent" />
                {tag ? <span className="absolute start-3 top-3 rounded-full bg-white/95 px-2.5 py-1 text-xs font-bold text-[#0e2529] shadow-lift-1">{tc(`tag.${tag}`)}</span> : null}
                {i.spice ? (
                  <span aria-hidden className="absolute end-3 top-3 flex text-white drop-shadow">
                    {Array.from({ length: i.spice }, (_, k) => (
                      <Flame key={k} className="flicker size-4 fill-[#ff7a1a] text-[#ffb224]" style={{ animationDelay: `${k * -400}ms` }} />
                    ))}
                  </span>
                ) : null}
              </span>
              <span className="block px-4 pt-3 pb-4">
                <span className="block truncate text-lg leading-tight font-bold">{name}</span>
                <span className="mt-1 block font-bold text-brand-strong tnum">{isFrom ? t('from', { price }) : price}</span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

/** One good moment: the kitchen has the order. It never blocks a tap and leaves by itself. */
export function Placed({ number, onDone }: { number: number; onDone: () => void }) {
  const tc = useTranslations('common');
  const tick = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const quiet = calm();
    const a = setTimeout(() => burst(tick.current, 34), 380);
    const b = setTimeout(onDone, quiet ? 900 : 2300);
    return () => {
      clearTimeout(a);
      clearTimeout(b);
    };
  }, [onDone]);
  return (
    <div aria-hidden className="placed pointer-events-none fixed inset-0 z-[55] grid place-items-center bg-brand text-on-brand">
      <span className="star-lattice absolute inset-0" />
      <div className="relative grid justify-items-center gap-5">
        <span ref={tick} className="placed-tick grid size-32 place-items-center rounded-[2.2rem] bg-white text-s-ready shadow-lift-3">
          <Check className="draw-check size-16" strokeWidth={3} />
        </span>
        <p className="enter font-display text-4xl font-extrabold tracking-tight" style={{ '--i': 6 } as CSSProperties}>
          <Roll onMount>{tc('orderNumber', { n: number })}</Roll>
        </p>
      </div>
    </div>
  );
}
