'use client';

import { LoaderCircle, Pencil, Plus, ShoppingBag } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState, type CSSProperties } from 'react';

import { Roll, useFlip } from '@/components/motion';
import { Button, cn, EmptyState, ErrorNote, Field, Select, Sheet, Stepper, Textarea, TextField } from '@/components/ui';
import { pick } from '@/core/i18n';
import { useDates, useMoney } from '@/core/region/client';
import { findItem, priceLine, type MenuSnapshot } from '@/modules/menu/client';
import type { Cart, CartEntry } from '../menu/cart';
import { GuestError, guestCommand, type State } from './api';

type Phase = 'idle' | 'sending' | 'checking' | 'stuck';
interface Placed {
  orderNumber: number;
  status: string;
}

export function CartSheet({ token, open, onOpenChange, cart, menu, state, onEdit, onPlaced, onSuggest }: { token: string; open: boolean; onOpenChange: (o: boolean) => void; cart: Cart; menu: MenuSnapshot; state: State; onEdit: (l: CartEntry) => void; onPlaced: (n: number, pending: boolean) => void; onSuggest?: (itemId: string) => void }) {
  const money = useMoney();
  const dates = useDates();
  const t = useTranslations('guest');
  const tc = useTranslations('common');
  const te = useTranslations('errors');
  const locale = useLocale();
  const [phase, setPhase] = useState<Phase>('idle');
  const [error, setError] = useState<string | null>(null);
  const [problems, setProblems] = useState<Record<string, string>>({});
  const list = useFlip<HTMLUListElement>();
  // Takeaway (D-60): the first order says who collects it and when.
  const askPickup = Boolean(state.takeaway) && !state.visit;
  const [pickupName, setPickupName] = useState('');
  const [pickupAt, setPickupAt] = useState('');
  const slots = askPickup && state.takeaway?.orderAhead ? pickupSlots(state.takeaway.leadMinutes, state.takeaway.aheadHours) : [];

  /** Never shows "sent" before the server says so. Retries reuse the same key, so nothing is ordered twice (§10.3). */
  async function place() {
    setError(null);
    setProblems({});
    setPhase('sending');
    const lines = cart.lines.map((l) => ({ itemId: l.itemId, variantId: l.variantId, optionIds: l.optionIds, quantity: l.quantity, note: l.note || null, seenUnitPaisa: l.seenUnitPaisa }));
    const body = { idempotencyKey: cart.idempotencyKey, lines, note: cart.note || null, ...(askPickup ? { pickup: { name: pickupName.trim(), at: pickupAt || null } } : {}) };
    for (let attempt = 0; attempt < 7; attempt++) {
      try {
        const r = await guestCommand<Placed>(token, 'order', body);
        cart.clear();
        setPhase('idle');
        onPlaced(r.orderNumber, r.status === 'PENDING_APPROVAL');
        return;
      } catch (e) {
        const code = e instanceof GuestError ? e.code : 'INTERNAL';
        if (code === 'NETWORK' || code === 'INTERNAL') {
          setPhase('checking');
          await new Promise((r) => setTimeout(r, Math.min(8000, 800 * 2 ** attempt)));
          continue;
        }
        setPhase('idle');
        const details = e instanceof GuestError ? e.details : undefined;
        if (code === 'PRICE_CHANGED') {
          const changed = (details?.lines as { index: number; nowPaisa: number }[]) ?? [];
          setProblems(Object.fromEntries(changed.map((c) => [cart.lines[c.index]?.key, t('newPrice', { price: money(c.nowPaisa) })])));
          cart.acceptPrices(menu, changed);
        } else if (code === 'ITEMS_UNAVAILABLE') {
          const bad = (details?.lines as { index: number; problem: string }[]) ?? [];
          setProblems(Object.fromEntries(bad.map((c) => [cart.lines[c.index]?.key, t.has(`problem.${c.problem}`) ? t(`problem.${c.problem}`) : t('problem.NOT_ON_MENU')])));
        }
        const reason = details?.reason as string | undefined;
        setError(code === 'ORDERING_CLOSED' && reason && t.has(`closed.${reason}`) ? t(`closed.${reason}`) : te.has(code) ? te(code) : te('INTERNAL'));
        return;
      }
    }
    setPhase('stuck');
  }

  const busy = phase === 'sending' || phase === 'checking';
  return (
    <Sheet
      open={open}
      onOpenChange={(o) => !busy && onOpenChange(o)}
      title={t('cart')}
      footer={
        cart.lines.length ? (
          <div className="space-y-3">
            <div className="flex items-baseline justify-between">
              <span className="font-semibold">{t('subtotal')}</span>
              <span className="font-display text-2xl font-extrabold tnum">
                <Roll>{money(cart.totalPaisa)}</Roll>
              </span>
            </div>
            <p className="text-sm text-muted">{t('estimate')}</p>
            {error ? <ErrorNote message={error} /> : null}
            {phase === 'stuck' ? <ErrorNote message={t('stillChecking')} /> : null}
            {phase === 'checking' ? (
              <div role="status" className="rounded-xl bg-s-prep-soft px-4 py-3 text-s-prep">
                <p className="flex items-center gap-2 font-semibold">
                  <LoaderCircle className="spinner size-5" aria-hidden />
                  {t('checking')}
                </p>
                <p className="mt-1 text-sm">{t('checkingHint')}</p>
              </div>
            ) : null}
            {state.needsApproval && phase === 'idle' && !error ? <p className="text-sm text-muted">{state.canJoin ? t('join.cart') : t('needsApproval')}</p> : null}
            <Button size="lg" className={cn('w-full', busy && 'stripes')} busy={busy} disabled={!state.ordering.allowed || (askPickup && !pickupName.trim())} onClick={place}>
              {busy ? t('sending') : t('placeOrder')}
            </Button>
          </div>
        ) : null
      }
    >
      {cart.lines.length === 0 ? <EmptyState icon={ShoppingBag} title={t('cartEmpty')} hint={t('cartEmptyHint')} /> : null}
      <ul ref={list} className="relative divide-y divide-line">
        {cart.lines.map((l) => {
          const item = findItem(menu, l.itemId);
          const priced = priceLine(menu, l, new Date());
          const name = item ? pick(locale, item.nameEn, item.nameUr) : '';
          const detail = priced.ok ? [priced.line.variant ? pick(locale, priced.line.variant.nameEn, priced.line.variant.nameUr) : null, ...priced.line.options.map((o) => pick(locale, o.option.nameEn, o.option.nameUr))].filter(Boolean).join(locale === 'ur' ? '، ' : ', ') : '';
          return (
            <li key={l.key} data-flip={l.key} className="bg-card py-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold">{name}</p>
                  {detail ? <p className="text-sm text-muted">{detail}</p> : null}
                  {l.note ? <p className="text-sm text-muted italic">{l.note}</p> : null}
                  {problems[l.key] ? <p className="mt-1 text-sm font-semibold text-s-alert">{problems[l.key]}</p> : null}
                </div>
                <span className="shrink-0 font-semibold tnum">
                  <Roll>{money(l.seenUnitPaisa * l.quantity)}</Roll>
                </span>
              </div>
              <div className="mt-2 flex items-center justify-between">
                <button type="button" aria-label={`${tc('edit')}: ${name}`} disabled={busy} onClick={() => onEdit(l)} className="press flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-sm font-semibold text-brand-strong">
                  <Pencil className="size-4" aria-hidden />
                  {tc('edit')}
                </button>
                <Stepper label={name} min={0} max={state.ordering.maxQty} value={l.quantity} onChange={(n) => !busy && cart.setQuantity(l.key, n)} />
              </div>
            </li>
          );
        })}
      </ul>
      {onSuggest ? <Suggestions menu={menu} cart={cart} soldOut={state.soldOut} onPick={onSuggest} /> : null}
      {askPickup && cart.lines.length ? (
        <fieldset className="mt-4 space-y-3 rounded-2xl bg-sunk p-4">
          <legend className="sr-only">{t('pickupTitle')}</legend>
          <p className="font-bold">{t('pickupTitle')}</p>
          <TextField label={t('pickupName')} hint={t('pickupNameHint')} autoComplete="given-name" value={pickupName} maxLength={40} disabled={busy} onChange={(e) => setPickupName(e.target.value)} />
          {slots.length ? (
            <Field label={t('pickupWhen')}>
              {(p) => (
                <Select {...p} value={pickupAt} disabled={busy} onChange={(e) => setPickupAt(e.target.value)}>
                  <option value="">{t('pickupAsap')}</option>
                  {slots.map((s) => (
                    <option key={s.toISOString()} value={s.toISOString()}>
                      {dates.time(s)}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          ) : null}
        </fieldset>
      ) : null}
      {cart.lines.length && state.ordering.notes > 0 ? (
        <Field label={t('orderNote')} className="mt-3">
          {(p) => <Textarea {...p} rows={2} maxLength={state.ordering.notes} value={cart.note} disabled={busy} onChange={(e) => cart.setNote(e.target.value)} />}
        </Field>
      ) : null}
    </Sheet>
  );
}

/** "Goes well with your order" (D-58): what the restaurant paired with dishes in the cart, not already in it. */
function Suggestions({ menu, cart, soldOut, onPick }: { menu: MenuSnapshot; cart: Cart; soldOut: string[]; onPick: (itemId: string) => void }) {
  const money = useMoney();
  const t = useTranslations('guest');
  const locale = useLocale();
  const inCart = new Set(cart.lines.map((l) => l.itemId));
  const off = new Set(soldOut);
  const ids: string[] = [];
  for (const l of cart.lines) for (const p of findItem(menu, l.itemId)?.pairs ?? []) if (!inCart.has(p) && !off.has(p) && !ids.includes(p)) ids.push(p);
  const items = ids
    .slice(0, 4)
    .map((id) => findItem(menu, id))
    .filter((x) => x !== undefined);
  if (!items.length) return null;
  return (
    <section className="mt-4" aria-labelledby="pairs-h">
      <h3 id="pairs-h" className="mb-2 font-bold">
        {t('pairsCart')}
      </h3>
      <div className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">
        {items.map((i, n) => (
          <button key={i.id} type="button" onClick={() => onPick(i.id)} style={{ '--i': n } as CSSProperties} className="enter press flex min-h-12 shrink-0 items-center gap-2 rounded-full border border-line-strong bg-card px-3 text-sm font-semibold shadow-lift-1">
            <Plus className="size-4 text-brand-strong" aria-hidden />
            {pick(locale, i.nameEn, i.nameUr)}
            <span className="font-normal text-muted tnum">{money(i.pricePaisa)}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

/** Pickup times every 15 minutes, from the earliest allowed to the furthest ahead (D-60). The server checks again. */
function pickupSlots(leadMinutes: number, aheadHours: number): Date[] {
  const step = 15 * 60_000;
  const first = Math.ceil((Date.now() + leadMinutes * 60_000) / step) * step;
  const last = Date.now() + aheadHours * 3_600_000;
  const out: Date[] = [];
  for (let t = first; t <= last && out.length < 96; t += step) out.push(new Date(t));
  return out;
}
