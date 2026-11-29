'use client';

import { Check, Plus } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState, type CSSProperties } from 'react';

import { Roll } from '@/components/motion';
import { Button, cn, Field, Sheet, Stepper, Textarea } from '@/components/ui';
import { pick } from '@/core/i18n';
import { formatPaisa } from '@/core/money';
import { dealPrice, findItem, priceLine, type MenuSnapshot } from '@/modules/menu/client';
import { ItemBadges, Photo, type MenuItemView } from './browser';
import type { CartEntry } from './cart';

/** Sizes, options with min/max, quantity, note. The same rules run again on the server. */
export function ItemSheet({
  menu,
  item,
  initial,
  soldOut,
  canOrder,
  noteMax,
  maxQty,
  onClose,
  onSubmit,
  onOpen,
  soldOutIds,
}: {
  menu: MenuSnapshot;
  item: MenuItemView | null;
  initial?: CartEntry | null;
  soldOut: boolean;
  canOrder: boolean;
  noteMax: number;
  maxQty: number;
  onClose: () => void;
  onSubmit: (line: Omit<CartEntry, 'key'>) => void;
  /** Opens another item: shown as "Goes well with" when given (D-58). */
  onOpen?: (itemId: string) => void;
  soldOutIds?: ReadonlySet<string>;
}) {
  return (
    <Sheet open={item !== null} onOpenChange={(o) => !o && onClose()} title={item ? <ItemTitle item={item} /> : null}>
      {item ? <Form key={initial?.key ?? item.id} menu={menu} item={item} initial={initial} soldOut={soldOut} canOrder={canOrder} noteMax={noteMax} maxQty={maxQty} onSubmit={onSubmit} onOpen={initial ? undefined : onOpen} soldOutIds={soldOutIds} /> : null}
    </Sheet>
  );
}

function ItemTitle({ item }: { item: MenuItemView }) {
  const locale = useLocale();
  return <>{pick(locale, item.nameEn, item.nameUr)}</>;
}

function Form({ menu, item, initial, soldOut, canOrder, noteMax, maxQty, onSubmit, onOpen, soldOutIds }: { menu: MenuSnapshot; item: MenuItemView; initial?: CartEntry | null; soldOut: boolean; canOrder: boolean; noteMax: number; maxQty: number; onSubmit: (line: Omit<CartEntry, 'key'>) => void; onOpen?: (itemId: string) => void; soldOutIds?: ReadonlySet<string> }) {
  const locale = useLocale();
  const t = useTranslations('guest');
  const tc = useTranslations('common');
  const [variantId, setVariant] = useState<string | null>(initial?.variantId ?? item.variants.find((v) => v.isDefault)?.id ?? item.variants[0]?.id ?? null);
  const [options, setOptions] = useState<string[]>(initial?.optionIds ?? item.groups.flatMap((g) => g.options.filter((o) => o.isDefault).slice(0, g.max).map((o) => o.id)));
  const [quantity, setQuantity] = useState(initial?.quantity ?? 1);
  const [note, setNote] = useState(initial?.note ?? '');
  const [tried, setTried] = useState(false);

  const [now] = useState(() => new Date());
  const priced = priceLine(menu, { itemId: item.id, variantId, optionIds: options }, now);
  const deal = priced.ok ? priced.line.deal : null;
  const list = item.variants.find((v) => v.id === variantId)?.pricePaisa ?? item.pricePaisa;
  const base = deal ? dealPrice(list, deal.rateBps) : list;
  const unit = priced.ok ? priced.line.unitPaisa : base + item.groups.flatMap((g) => g.options).filter((o) => options.includes(o.id)).reduce((s, o) => s + o.deltaPaisa, 0);
  const was = deal ? list : !item.variants.length && item.compareAtPaisa && item.compareAtPaisa > list ? item.compareAtPaisa : null;
  const pairs = onOpen
    ? (item.pairs ?? [])
        .map((id) => findItem(menu, id) as MenuItemView | undefined)
        .filter((x): x is MenuItemView => x !== undefined && !soldOutIds?.has(x.id))
    : [];
  const missing = !priced.ok && priced.problem === 'TOO_FEW_OPTIONS' ? priced.groupId : null;

  function toggle(groupId: string, optionId: string, max: number, min: number) {
    setOptions((cur) => {
      const group = item.groups.find((g) => g.id === groupId)!;
      const inGroup = cur.filter((o) => group.options.some((x) => x.id === o));
      if (cur.includes(optionId)) return max === 1 && min === 1 ? cur : cur.filter((o) => o !== optionId);
      if (max === 1) return [...cur.filter((o) => !inGroup.includes(o)), optionId];
      return inGroup.length >= max ? cur : [...cur, optionId];
    });
  }

  function submit() {
    setTried(true);
    if (!priced.ok) {
      if (missing) document.getElementById(`g-${missing}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    onSubmit({ itemId: item.id, variantId, optionIds: options, quantity, note: note.trim(), seenUnitPaisa: priced.line.unitPaisa });
  }

  return (
    <div className="-mx-5 -my-4">
      {item.images ? (
        <div data-sheet-photo className="relative overflow-hidden">
          <Photo images={item.images} alt={pick(locale, item.nameEn, item.nameUr)} sizes="(max-width: 640px) 100vw, 576px" className="sheet-photo aspect-[16/11] w-full" />
          <span aria-hidden className="absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-card to-transparent" />
        </div>
      ) : null}
      <div className="space-y-5 px-5 py-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="font-display text-2xl font-extrabold tnum">
              <Roll>{formatPaisa(base, locale)}</Roll>
            </span>
            {was ? (
              <s className="text-muted tnum">
                <span className="sr-only">{t('wasPrice')} </span>
                {formatPaisa(was, locale)}
              </s>
            ) : null}
            {deal ? (
              <span className="rounded-full bg-s-ready-soft px-2 py-0.5 text-xs font-semibold text-s-ready">{pick(locale, deal.nameEn, deal.nameUr)}</span>
            ) : was ? (
              <span className="rounded-full bg-s-ready-soft px-2 py-0.5 text-xs font-semibold text-s-ready">{t('save', { amount: formatPaisa(was - base, locale) })}</span>
            ) : null}
            <ItemBadges item={item} />
            {item.prepMinutes ? <span className="text-sm text-muted">{t('estimateTime', { n: item.prepMinutes })}</span> : null}
          </div>
          {item.descriptionEn ? <p className="mt-2 text-muted">{pick(locale, item.descriptionEn, item.descriptionUr)}</p> : null}
          {item.containsEn ? (
            <p className="mt-2 text-sm">
              <span className="font-semibold">{t('contains')}</span>
              {': '}
              {pick(locale, item.containsEn, item.containsUr)}
              <span className="block text-muted">{t('containsHint')}</span>
            </p>
          ) : null}
        </div>

        {item.variants.length ? (
          <fieldset>
            <legend className="mb-2 font-bold">{t('chooseSize')}</legend>
            <div className="grid gap-2">
              {item.variants.map((v, n) => (
                <Choice key={v.id} i={n} type="radio" name={`v-${item.id}`} checked={variantId === v.id} onChange={() => setVariant(v.id)} label={pick(locale, v.nameEn, v.nameUr)} price={formatPaisa(v.pricePaisa, locale)} />
              ))}
            </div>
          </fieldset>
        ) : null}

        {item.groups.map((g) => {
          const chosen = g.options.filter((o) => options.includes(o.id)).length;
          const rule = g.min === g.max ? t('pickExactly', { n: g.min }) : g.min > 0 ? t('pickRange', { min: g.min, max: g.max }) : t('pickUpTo', { n: g.max });
          const bad = tried && missing === g.id;
          return (
            <fieldset key={g.id} id={`g-${g.id}`} className={cn(bad && 'rounded-xl outline-3 outline-offset-4 outline-s-alert')} aria-describedby={`r-${g.id}`}>
              <legend className="mb-2 flex w-full flex-wrap items-center gap-x-2 font-bold">
                {pick(locale, g.nameEn, g.nameUr)}
                <span id={`r-${g.id}`} className={cn('text-sm font-normal', bad ? 'text-s-alert' : 'text-muted')}>
                  {rule}
                </span>
                {g.min > 0 && chosen >= g.min ? <Check className="draw-check size-4 text-s-ready" aria-hidden /> : g.min > 0 ? <span className="rounded-full bg-s-prep-soft px-2 text-xs text-s-prep">{t('required')}</span> : null}
              </legend>
              <div className="grid gap-2">
                {g.options.map((o, n) => {
                  const on = options.includes(o.id);
                  return (
                    <Choice
                      key={o.id}
                      i={n}
                      type={g.max === 1 && g.min === 1 ? 'radio' : 'checkbox'}
                      name={`g-${g.id}`}
                      checked={on}
                      disabled={!on && g.max > 1 && chosen >= g.max}
                      onChange={() => toggle(g.id, o.id, g.max, g.min)}
                      label={pick(locale, o.nameEn, o.nameUr)}
                      price={o.deltaPaisa > 0 ? `+${formatPaisa(o.deltaPaisa, locale)}` : o.deltaPaisa < 0 ? formatPaisa(o.deltaPaisa, locale) : undefined}
                    />
                  );
                })}
              </div>
            </fieldset>
          );
        })}

        {pairs.length ? (
          <section aria-labelledby={`pairs-${item.id}`}>
            <h3 id={`pairs-${item.id}`} className="mb-2 font-bold">
              {t('pairsItem')}
            </h3>
            <div className="grid gap-2">
              {pairs.map((p, n) => (
                <button key={p.id} type="button" onClick={() => onOpen?.(p.id)} style={{ '--i': n + 3 } as CSSProperties} className="enter press flex min-h-13 items-center gap-3 rounded-2xl border border-line px-3 text-start">
                  {p.images ? <Photo images={p.images} alt="" sizes="48px" className="size-11 shrink-0 rounded-xl" /> : null}
                  <span className="flex-1 font-medium">{pick(locale, p.nameEn, p.nameUr)}</span>
                  <span className="text-muted tnum">{formatPaisa(p.pricePaisa, locale)}</span>
                  <Plus className="size-5 text-brand-strong" aria-hidden />
                </button>
              ))}
            </div>
          </section>
        ) : null}

        {canOrder && noteMax > 0 ? (
          <Field label={t('noteLabel')} hint={`${note.length}/${noteMax}`}>
            {(p) => <Textarea {...p} rows={2} maxLength={noteMax} value={note} placeholder={t('notePlaceholder')} onChange={(e) => setNote(e.target.value)} />}
          </Field>
        ) : null}
      </div>
      <div className="sticky -bottom-4 -mb-4 flex items-center gap-3 border-t border-line bg-card px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        {soldOut ? (
          <p className="flex-1 py-2 text-center font-semibold text-s-alert">{tc('soldOut')}</p>
        ) : canOrder ? (
          <>
            <Stepper label={tc('quantity')} value={quantity} max={maxQty} onChange={setQuantity} />
            <Button size="lg" className="flex-1 justify-between" onClick={submit}>
              <span>{initial ? tc('save') : t('add')}</span>
              <span className="tnum">
                <Roll>{formatPaisa(unit * quantity, locale)}</Roll>
              </span>
            </Button>
          </>
        ) : null}
      </div>
    </div>
  );
}

function Choice({ type, name, checked, onChange, label, price, disabled, i = 0 }: { i?: number; type: 'radio' | 'checkbox'; name: string; checked: boolean; onChange: () => void; label: string; price?: string; disabled?: boolean }) {
  return (
    <label style={{ '--i': i + 3 } as CSSProperties} className={cn('enter press relative flex min-h-13 items-center gap-3 rounded-2xl border-2 px-3.5', checked ? 'border-brand bg-brand-soft shadow-lift-1' : 'border-line', disabled && 'opacity-45')}>
      <input type={type} name={name} checked={checked} disabled={disabled} onChange={onChange} className="peer sr-only" />
      <span aria-hidden className={cn('grid size-6 shrink-0 place-items-center border-2 transition-colors duration-200 peer-focus-visible:outline-3 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand', type === 'radio' ? 'rounded-full' : 'rounded-lg', checked ? 'border-brand bg-brand text-on-brand' : 'border-line-strong bg-card')}>
        {checked ? <Check className="draw-check size-4" strokeWidth={3.2} /> : null}
      </span>
      <span className="flex-1 font-medium">{label}</span>
      {price ? <span className="text-muted tnum">{price}</span> : null}
    </label>
  );
}
