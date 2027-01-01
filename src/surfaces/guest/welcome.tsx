'use client';

import { Check, Flame } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef, type CSSProperties } from 'react';

import { burst, calm, Roll } from '@/components/motion';
import { cn } from '@/components/ui';
import { pick } from '@/core/i18n';
import { useMoney } from '@/core/region/client';
import { clock } from '@/core/time';
import { own } from '@/modules/config/client';
import { fromPrice } from '@/modules/menu/client';
import { Photo, type MenuItemView } from '../menu/browser';
import type { State } from './api';
import { PATTERN } from './look';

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

/**
 * Height, headline size, where the three dishes sit and the room the words leave them. Sizes shrink with the banner
 * (cqi = a hundredth of its width), so on a narrow phone the dishes never cover the words.
 */
const SIZES = {
  slim: {
    box: 'min-h-28 py-4',
    text: 'text-[min(1.5rem,8cqi)]',
    room: 'pe-[min(41%,10rem)]',
    dishes: ['end-[min(1.25rem,5cqi)] top-3 size-[min(4.75rem,21cqi)]', 'end-[min(5.5rem,25cqi)] bottom-2.5 size-[min(3.25rem,14cqi)]', '-end-4 -bottom-5 size-[min(4.25rem,19cqi)]'],
  },
  normal: {
    box: 'min-h-44 py-6',
    text: 'text-[min(2rem,9cqi)]',
    room: 'pe-[min(48%,12rem)]',
    dishes: ['end-[min(1.5rem,6cqi)] top-4 size-[min(7rem,30cqi)]', 'end-[min(6.5rem,28cqi)] bottom-3 size-[min(4.75rem,20cqi)]', '-end-5 -bottom-5 size-[min(6.5rem,28cqi)]'],
  },
  tall: {
    box: 'min-h-72 py-8',
    text: 'text-[min(2.5rem,10cqi)]',
    room: 'pe-[min(50%,13rem)]',
    dishes: ['end-[min(1.25rem,5cqi)] top-7 size-[min(8.5rem,36cqi)]', 'end-[min(6.75rem,28cqi)] bottom-8 size-[min(5.5rem,22cqi)]', '-end-7 -bottom-6 size-[min(8rem,34cqi)]'],
  },
} as const;

/** The restaurant's own front door: its colour or its photo, its words, three of its dishes (D-92). */
export function Welcome({ restaurant, picks }: { restaurant: Pick<State['restaurant'], 'cover' | 'design' | 'timezone'>; picks: MenuItemView[] }) {
  const t = useTranslations('guest');
  const locale = useLocale();
  const { cover, design, timezone } = restaurant;
  const { banner } = design;
  const h = hourIn(timezone);
  const part = h < 5 ? 'night' : h < 12 ? 'morning' : h < 17 ? 'afternoon' : h < 22 ? 'evening' : 'night';
  if (banner.kind === 'off') return null;
  const size = SIZES[banner.size];
  const photo = banner.kind === 'photo' ? cover : null;
  const dishes = banner.kind === 'dishes' && picks.length >= 3;
  return (
    <section className={cn('@container relative isolate mx-4 mt-4 overflow-hidden rounded-banner shadow-lift-2', photo ? 'bg-black text-white' : 'bg-brand text-on-brand')}>
      {photo ? (
        <>
          <Photo images={photo} alt="" sizes="(max-width: 768px) 100vw, 736px" className="absolute inset-0 -z-10 size-full" />
          <span aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-t from-black/80 via-black/50 to-black/30" />
        </>
      ) : (
        <>
          <span aria-hidden className="absolute inset-0 -z-10 bg-[radial-gradient(90%_120%_at_85%_10%,rgb(255_255_255/0.28),transparent_60%),linear-gradient(160deg,transparent_30%,rgb(0_0_0/0.28))]" />
          <span aria-hidden className={cn('guest-lattice absolute -inset-[72px] -z-10', PATTERN[banner.pattern])} />
        </>
      )}
      <div className={cn('flex flex-col ps-5', size.box, photo ? 'justify-end' : 'justify-center', dishes ? size.room : 'pe-5')}>
        <p className="enter text-[0.9375rem] font-semibold opacity-95" suppressHydrationWarning>
          {own(banner.greeting, locale, t(`hello.${part}`))}
        </p>
        <p className={cn('enter mt-1 font-display leading-[1.02] font-extrabold tracking-tight text-balance wrap-break-word', size.text)} style={{ '--i': 1 } as CSSProperties}>
          {own(banner.headline, locale, t('heroAsk'))}
        </p>
      </div>
      {dishes ? (
        <div aria-hidden className="absolute inset-0">
          {picks.slice(0, 3).map((p, i) => (
            <span key={p.id} className={cn('enter-pop absolute block overflow-hidden rounded-full ring-4 ring-white/85', size.dishes[i])} style={{ '--i': i * 3 + 2 } as CSSProperties}>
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
export function Picks({ items, title, badges, onPick }: { items: MenuItemView[]; title: string; badges: boolean; onPick: (i: MenuItemView) => void }) {
  const money = useMoney();
  const t = useTranslations('guest');
  const tc = useTranslations('common');
  const locale = useLocale();
  return (
    <section aria-labelledby="picks-h" className="pt-6">
      <h2 id="picks-h" className="px-4 font-display text-2xl font-extrabold tracking-tight">
        {title}
      </h2>
      <div className="flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pt-3 pb-5 [scrollbar-width:none]">
        {items.map((i, n) => {
          const { paisa, isFrom } = fromPrice(i);
          const name = pick(locale, i.nameEn, i.nameUr);
          const price = money(paisa);
          const tag = i.tags.find((x) => ['signature', 'chef_pick', 'bestseller', 'new'].includes(x));
          return (
            <button key={i.id} type="button" onClick={() => onPick(i)} className="pick-card press enter relative w-[13.5rem] shrink-0 snap-center overflow-hidden rounded-pick bg-tint text-start shadow-pick" style={{ '--i': n } as CSSProperties}>
              <span className="sr-only">{`${title}: `}</span>
              <span className="relative block aspect-[5/4] overflow-hidden">
                <Photo images={i.images!} alt="" sizes="216px" className="photo-drift size-full" />
                <span aria-hidden className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/45 to-transparent" />
                {tag && badges ? <span className="absolute start-3 top-3 rounded-pill bg-tag px-2.5 py-1 text-xs font-bold text-on-tag shadow-lift-1">{tc(`tag.${tag}`)}</span> : null}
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
export function Placed({ number, pattern, onDone }: { number: number; pattern: keyof typeof PATTERN; onDone: () => void }) {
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
      <span className={cn('absolute inset-0', PATTERN[pattern])} />
      <div className="relative grid justify-items-center gap-5">
        <span ref={tick} className="placed-tick grid size-32 place-items-center rounded-[calc(var(--r-banner)*1.257)] bg-white text-s-ready shadow-lift-3">
          <Check className="draw-check size-16" strokeWidth={3} />
        </span>
        <p className="enter font-display text-4xl font-extrabold tracking-tight" style={{ '--i': 6 } as CSSProperties}>
          <Roll onMount>{tc('orderNumber', { n: number })}</Roll>
        </p>
      </div>
    </div>
  );
}
