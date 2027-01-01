'use client';

import { ConciergeBell, Send, ShoppingBag, ThumbsDown, ThumbsUp } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';

import { Button, cn, Sheet } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { pick } from '@/core/i18n';
import { useBriefMoney, useMoney, useRegion } from '@/core/region/client';
import { availableChips, budgetLimit, chipItems, type Chip } from '@/modules/ai/client';
import { priceLine, type MenuSnapshot } from '@/modules/menu/client';
import { ItemCard, type MenuItemView, type MenuView } from '../menu/browser';
import type { CartEntry } from '../menu/cart';
import { GuestError, guestCommand, type State } from './api';

interface Proposal {
  itemId: string;
  variantId?: string | null;
  optionIds: string[];
  quantity: number;
  note?: string | null;
  unitPaisa: number;
}
interface Answer {
  messageId: string | null;
  text: string;
  items: string[];
  cart: Proposal[] | null;
  staff: { note: string } | null;
  tier: string;
}
type Entry = { id: number; who: 'guest'; text: string } | { id: number; who: 'assistant'; answer: Answer; cartDone?: boolean; staffDone?: boolean; rated?: boolean };

export function ChatSheet({
  token,
  open,
  onOpenChange,
  state,
  menu,
  onOpenItem,
  onAddLines,
  onCallWaiter,
}: {
  token: string;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  state: State;
  menu: MenuView;
  onOpenItem: (id: string) => void;
  onAddLines: (lines: Omit<CartEntry, 'key'>[]) => void;
  onCallWaiter: () => void;
}) {
  const t = useTranslations('guest.ai');
  const te = useTranslations('errors');
  const locale = useLocale();
  const [log, setLog] = useState<Entry[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const soldOut = new Set(state.soldOut);
  const { currency } = useRegion();
  const budget = useBriefMoney()(budgetLimit(currency));
  const chips = availableChips(menu as unknown as MenuSnapshot, currency, soldOut);
  const last = log[log.length - 1]?.id;

  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end', behavior: 'smooth' });
  }, [last, busy]);

  const push = (e: Omit<Extract<Entry, { who: 'guest' }>, 'id'> | Omit<Extract<Entry, { who: 'assistant' }>, 'id'>) => setLog((l) => [...l, { ...e, id: (l[l.length - 1]?.id ?? 0) + 1 } as Entry]);
  const patch = (id: number, p: Partial<Extract<Entry, { who: 'assistant' }>>) => setLog((l) => l.map((e) => (e.id === id && e.who === 'assistant' ? { ...e, ...p } : e)));

  /** Tier 0: no server, no cost, works even when the assistant is down. */
  function chip(c: Chip) {
    push({ who: 'guest', text: t(`chip.${c}`, { amount: budget }) });
    const items = chipItems(menu as unknown as MenuSnapshot, c, currency, soldOut).map((i) => i.id);
    push({ who: 'assistant', answer: { messageId: null, text: items.length ? '' : t('chipEmpty'), items, cart: null, staff: null, tier: 'chip' } });
  }

  async function ask(question: string) {
    const q = question.trim();
    if (!q || busy) return;
    setText('');
    push({ who: 'guest', text: q });
    setBusy(true);
    try {
      push({ who: 'assistant', answer: await guestCommand<Answer>(token, 'ask', { question: q }) });
    } catch (e) {
      const code = e instanceof GuestError ? e.code : 'INTERNAL';
      push({ who: 'assistant', answer: { messageId: null, text: te.has(code) && code !== 'INTERNAL' ? te(code) : te('AI_UNAVAILABLE'), items: [], cart: null, staff: state.service.enabled ? { note: '' } : null, tier: 'fallback' } });
    }
    setBusy(false);
  }

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={t('title')}
      hint={t('privacy')}
      className="h-[92dvh]"
      footer={
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void ask(text);
          }}
        >
          <label className="sr-only" htmlFor="ai-q">
            {t('placeholder')}
          </label>
          <input id="ai-q" value={text} onChange={(e) => setText(e.target.value)} maxLength={400} placeholder={t('placeholder')} enterKeyHint="send" autoComplete="off" className="min-h-12 min-w-0 flex-1 rounded-xl border border-line-strong bg-card px-4 text-base" />
          <Button type="submit" icon={Send} disabled={!text.trim() || busy} aria-label={t('send')} className="min-h-12 px-4" />
        </form>
      }
    >
      <div className="flex min-h-full flex-col">
        <p className="enter-pop origin-top-left rounded-2xl rounded-ss-sm bg-sunk px-4 py-3">{locale === 'ur' ? state.ai.welcomeUr : state.ai.welcomeEn}</p>
        <div className="my-3 flex flex-wrap gap-2">
          {chips.map((c) => (
            <button key={c} type="button" onClick={() => chip(c)} className="enter-pop press min-h-11 rounded-full border border-line-strong bg-card px-4 text-[0.9375rem] font-semibold shadow-lift-1">
              {t(`chip.${c}`, { amount: budget })}
            </button>
          ))}
        </div>
        <div className="space-y-4" aria-live="polite">
          {log.map((e) =>
            e.who === 'guest' ? (
              <p key={e.id} className="enter-pop ms-auto w-fit max-w-[85%] origin-bottom-right rounded-2xl rounded-se-sm bg-brand px-4 py-2.5 text-on-brand shadow-lift-1" dir="auto">
                {e.text}
              </p>
            ) : (
              <div key={e.id} className="enter max-w-[96%] space-y-2.5">
                {e.answer.text ? (
                  <p className="w-fit rounded-2xl rounded-ss-sm bg-sunk px-4 py-3 whitespace-pre-line" dir="auto">
                    {e.answer.text}
                  </p>
                ) : null}
                {e.answer.items.length ? (
                  <div className="space-y-2">
                    {e.answer.items.flatMap((id) => {
                      const item = menu.items.find((i) => i.id === id) as MenuItemView | undefined;
                      return item
                        ? [
                            <div key={id} className="enter rounded-2xl border border-line shadow-lift-1">
                              <ItemCard item={item} soldOut={soldOut.has(id)} onPick={(i) => onOpenItem(i.id)} dense />
                            </div>,
                          ]
                        : [];
                    })}
                  </div>
                ) : null}
                {e.answer.cart ? <CartProposal lines={e.answer.cart} menu={menu} done={Boolean(e.cartDone)} canOrder={state.ordering.allowed} onAdd={(lines) => { onAddLines(lines); patch(e.id, { cartDone: true }); toast(t('added')); }} /> : null}
                {e.answer.staff && state.service.enabled ? (
                  <Button
                    variant="secondary"
                    icon={ConciergeBell}
                    disabled={e.staffDone}
                    onClick={async () => {
                      patch(e.id, { staffDone: true });
                      try {
                        await guestCommand(token, 'request', { type: 'call_waiter', note: e.answer.staff?.note || null });
                        toast(t('thanks'));
                      } catch (err) {
                        const code = err instanceof GuestError ? err.code : 'INTERNAL';
                        toast(te.has(code) ? te(code) : te('INTERNAL'), code === 'COOLDOWN' ? 'info' : 'error');
                      }
                      onCallWaiter();
                    }}
                  >
                    {t('callYes')}
                  </Button>
                ) : null}
                {e.answer.messageId ? (
                  <div className="flex gap-1 text-muted">
                    {e.rated ? (
                      <span className="text-sm">{t('thanks')}</span>
                    ) : (
                      (['up', 'down'] as const).map((r) => (
                        <button
                          key={r}
                          type="button"
                          aria-label={t(r)}
                          onClick={() => {
                            patch(e.id, { rated: true });
                            void guestCommand(token, 'rateAnswer', { messageId: e.answer.messageId, rating: r }).catch(() => {});
                          }}
                          className="press grid size-11 place-items-center rounded-lg hover:bg-sunk"
                        >
                          {r === 'up' ? <ThumbsUp className="size-4" aria-hidden /> : <ThumbsDown className="size-4" aria-hidden />}
                        </button>
                      ))
                    )}
                  </div>
                ) : null}
              </div>
            ),
          )}
          {busy ? (
            <p role="status" className="flex items-center gap-2 text-muted">
              <span className="typing" aria-hidden>
                <i />
                <i />
                <i />
              </span>
              {t('thinking')}
            </p>
          ) : null}
        </div>
        <div ref={end} />
      </div>
    </Sheet>
  );
}

/** Nothing is added until the guest taps (§13.4). */
function CartProposal({ lines, menu, done, canOrder, onAdd }: { lines: Proposal[]; menu: MenuView; done: boolean; canOrder: boolean; onAdd: (l: Omit<CartEntry, 'key'>[]) => void }) {
  const money = useMoney();
  const t = useTranslations('guest.ai');
  const locale = useLocale();
  const snapshot = menu as unknown as MenuSnapshot;
  const total = lines.reduce((s, l) => s + l.unitPaisa * l.quantity, 0);
  return (
    <div className="enter rounded-2xl border-2 border-brand bg-card p-4 shadow-lift-2">
      <ul className="space-y-1.5">
        {lines.map((l, i) => {
          const r = priceLine(snapshot, l, new Date());
          const extra = r.ok ? [r.line.variant ? pick(locale, r.line.variant.nameEn, r.line.variant.nameUr) : '', ...r.line.options.map((o) => pick(locale, o.option.nameEn, o.option.nameUr))].filter(Boolean).join(', ') : '';
          const item = menu.items.find((x) => x.id === l.itemId);
          return (
            <li key={i} className="flex gap-3">
              <span className="font-bold tnum">{l.quantity}×</span>
              <span className="flex-1">
                {item ? pick(locale, item.nameEn, item.nameUr) : ''}
                {extra ? <span className="block text-sm text-muted">{extra}</span> : null}
              </span>
              <span className="tnum">{money(l.unitPaisa * l.quantity)}</span>
            </li>
          );
        })}
      </ul>
      <Button
        className={cn('mt-3 w-full justify-between', done && 'opacity-60')}
        icon={ShoppingBag}
        disabled={done || !canOrder}
        onClick={() => onAdd(lines.map((l) => ({ itemId: l.itemId, variantId: l.variantId ?? null, optionIds: l.optionIds, quantity: l.quantity, note: l.note ?? '', seenUnitPaisa: l.unitPaisa })))}
      >
        <span className="flex-1 text-start">{done ? t('added') : t('addAll')}</span>
        <span className="tnum">{money(total)}</span>
      </Button>
    </div>
  );
}
