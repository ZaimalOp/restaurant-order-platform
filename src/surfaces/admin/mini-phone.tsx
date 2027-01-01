'use client';

import { useTranslations } from 'next-intl';
import type { CSSProperties } from 'react';

import { cn } from '@/components/ui';
import { schemeVars, type Surface } from '@/core/client/color';
import { sizedFor } from '@/core/money';
import { COUNTRIES } from '@/core/region';
import { RegionProvider, useRegion } from '@/core/region/client';
import {
  cardVars,
  cornerVars,
  DEFAULT_DESIGN,
  faceVars,
  guestDesign,
  STYLE_KEYS,
  STYLES,
  withStyle,
  type Design,
  type StyleKey,
} from '@/modules/config/client';
import { ItemCard, MENU_TABS, type MenuItemView } from '../menu/browser';
import type { Place } from '@/components/region-fields';
import { Logo } from '../guest/look';
import { Welcome } from '../guest/welcome';

type Dish = 'burger' | 'fries' | 'wrap' | 'pasta' | 'lava' | 'cheesecake' | 'strawberry';
const PHOTO: Record<Dish, string> = {
  burger: 'burger',
  fries: 'fries',
  wrap: 'chicken-wrap',
  pasta: 'arrabbiata',
  lava: 'molten',
  cheesecake: 'cheesecake',
  strawberry: 'strawberry',
};
const PRICE: Record<Dish, number> = {
  burger: 890,
  fries: 350,
  wrap: 690,
  pasta: 980,
  lava: 620,
  cheesecake: 680,
  strawberry: 540,
};
/** The two on the cards come first, then the three in the banner follow on. */
const SHOWN: Record<StyleKey, Dish[]> = {
  house: ['burger', 'wrap', 'pasta', 'cheesecake', 'fries'],
  fastfood: ['burger', 'fries', 'wrap', 'burger', 'fries'],
  coffee: ['lava', 'cheesecake', 'strawberry', 'lava', 'cheesecake'],
  finedining: ['pasta', 'lava', 'cheesecake', 'pasta', 'lava'],
  grill: ['burger', 'wrap', 'fries', 'burger', 'wrap'],
  desi: ['wrap', 'fries', 'pasta', 'wrap', 'burger'],
  pizza: ['pasta', 'wrap', 'burger', 'pasta', 'lava'],
  bakery: ['strawberry', 'cheesecake', 'lava', 'strawberry', 'cheesecake'],
  fresh: ['strawberry', 'wrap', 'pasta', 'strawberry', 'wrap'],
  seaside: ['pasta', 'wrap', 'fries', 'pasta', 'cheesecake'],
};

interface PhoneLook {
  name: string;
  logo: string | null;
  color: string;
  accent: string;
  surface: Surface;
  design: Design;
}

/** A small guest phone, drawn with the guest app's own parts, so a style looks here as it will on the table. */
function MiniPhone({ look, dishes }: { look: PhoneLook; dishes: Dish[] }) {
  const t = useTranslations('admin.look');
  const { currency, timeZone } = useRegion();
  const { design } = look;
  const scheme = schemeVars({ color: look.color, accent: look.accent, surface: look.surface });
  const vars = {
    ...scheme.style,
    ...faceVars(design.font),
    ...cornerVars(design.corners),
    ...cardVars(design.cards),
    '--tag-fill': 'var(--saffron)',
    '--tag-ink': 'var(--on-saffron)',
  };
  const item = (d: Dish, n: number): MenuItemView => ({
    id: `${d}-${n}`,
    categoryId: 'mini',
    nameEn: t(`dish.${d}`),
    nameUr: null,
    descriptionEn: t(`dishAbout.${d}`),
    descriptionUr: null,
    pricePaisa: sizedFor(PRICE[d] * 100, currency),
    image: null,
    images: {
      s: `/images/dishes/${PHOTO[d]}.webp`,
      m: `/images/dishes/${PHOTO[d]}.webp`,
      l: `/images/dishes/${PHOTO[d]}.webp`,
    },
    spice: null,
    veg: null,
    containsEn: null,
    containsUr: null,
    tags: n === 0 ? ['signature'] : [],
    aliases: [],
    prepMinutes: null,
    stationId: 'mini',
    variants: [],
    groups: [],
  });
  const items = dishes.map(item);
  const tab = MENU_TABS[design.menu.tabs];
  return (
    <div
      inert
      aria-hidden
      style={vars as CSSProperties}
      className={cn(
        // It ends where the picture ends: nothing hidden may lie behind the name below it, or contrast checkers read the two together.
        'still [zoom:0.39] sm:[zoom:0.46] flex h-[24.1rem] sm:h-[23.9rem] w-80 flex-col *:shrink-0 overflow-hidden rounded-t-[2.6rem] border-[10px] border-b-0 border-[#101522] bg-paper text-start text-ink',
        scheme.className,
      )}
    >
      <div className={cn('shadow-lift-1', design.header.tone === 'colour' ? 'bar-brand' : 'bg-card')}>
        <div className="flex items-center gap-2.5 px-4 py-3">
          {look.logo ? (
            <Logo src={look.logo} shape={design.header.logo} />
          ) : (
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand font-display text-xl font-bold text-on-brand">
              {look.name.trim().slice(0, 1)}
            </span>
          )}
          <span dir="auto" className="truncate font-display text-xl font-extrabold">{look.name}</span>
        </div>
      </div>
      <Welcome restaurant={{ cover: null, design: guestDesign(design), timezone: timeZone }} picks={items.slice(2)} />
      <div className={cn('flex gap-1 px-4 pt-3', design.menu.tabs === 'underline' ? 'border-b border-line' : 'pb-1')}>
        {(['one', 'two', 'three'] as const).map((k, n) => (
          <span
            key={k}
            className={cn(
              'grid min-h-11 place-items-center font-semibold',
              tab.tab,
              n === 0 ? cn(tab.glide, tab.on) : tab.off,
            )}
          >
            {t(`tab.${k}`)}
          </span>
        ))}
      </div>
      <div
        className={cn(
          'grid px-4 pt-3',
          design.menu.layout === 'grid' ? 'grid-cols-2 gap-3' : design.menu.layout === 'text' ? '' : 'gap-3',
        )}
      >
        {items.slice(0, 2).map((i) => (
          <ItemCard key={i.id} item={i} soldOut={false} onPick={() => {}} look={design.menu} blank />
        ))}
      </div>
    </div>
  );
}

/**
 * The ready-made styles to tap on (D-92). With `own` colours every style is drawn in the restaurant's colours, which
 * is how it will then be saved.
 */
export function StylePicker({
  name,
  logo,
  value,
  own,
  design = DEFAULT_DESIGN,
  onPick,
}: {
  name: string;
  logo: string | null;
  value: StyleKey | null;
  own: { color: string; accent: string } | null;
  design?: Design;
  onPick: (key: StyleKey) => void;
}) {
  const t = useTranslations('admin.look.styles');
  return (
    <ul className="grid grid-cols-2 gap-2 sm:grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))] sm:gap-3">
      {STYLE_KEYS.map((key) => {
        const style = STYLES[key];
        const on = value === key;
        return (
          <li
            key={key}
            className={cn(
              'group relative flex flex-col items-center gap-3 rounded-2xl border-2 p-2.5 transition-colors sm:p-3',
              on ? 'border-brand bg-brand-soft' : 'border-line hover:border-line-strong',
            )}
          >
            <div>
              <MiniPhone
                look={{
                  name,
                  logo,
                  color: own?.color ?? style.color,
                  accent: own?.accent ?? style.accent,
                  surface: style.surface,
                  design: withStyle(design, key),
                }}
                dishes={SHOWN[key]}
              />
            </div>
            <span className="w-full text-start">
              {/* The button covers the whole card; the phone inside is only a picture. */}
              <button
                type="button"
                aria-pressed={on}
                onClick={() => onPick(key)}
                className="text-start font-bold outline-none after:absolute after:inset-0 after:rounded-2xl focus-visible:after:outline-3 focus-visible:after:outline-offset-2 focus-visible:after:outline-brand"
              >
                {t(`${key}.name`)}
              </button>
              <span className="mt-0.5 block text-sm leading-snug text-muted">{t(`${key}.hint`)}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** The same choice for a restaurant that does not exist yet: the founder's wizard and the 15-minute trial. */
export function FirstStyle({
  name,
  place,
  value,
  color,
  onPick,
}: {
  name: string;
  place: Place;
  value: StyleKey | null;
  color?: string | null;
  onPick: (key: StyleKey) => void;
}) {
  const t = useTranslations('platform.wizard');
  return (
    <div>
      <p className="font-semibold">{t('look')}</p>
      <p className="mb-3 text-sm text-muted">{t('lookHint')}</p>
      <RegionProvider region={{ ...place, currency: COUNTRIES[place.country].currency }}>
        <StylePicker
          name={name.trim() || t('lookName')}
          logo={null}
          value={value ?? 'house'}
          own={color ? { color, accent: STYLES[value ?? 'house'].accent } : null}
          onPick={onPick}
        />
      </RegionProvider>
    </div>
  );
}
