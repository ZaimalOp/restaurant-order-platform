'use client';

import { useCallback, useEffect, useState } from 'react';

import { priceLine, type MenuSnapshot } from '@/modules/menu/client';

/** A cart on one device. It lives in the browser; the server re-prices everything on submit. */
export interface CartEntry {
  key: string;
  itemId: string;
  variantId: string | null;
  optionIds: string[];
  quantity: number;
  note: string;
  seenUnitPaisa: number;
}
interface Stored {
  lines: CartEntry[];
  note: string;
  /** Kept until the server confirms, so a retry is never a second order (§10.3). */
  idempotencyKey: string;
}

const newKey = () => `${Date.now().toString(36)}-${crypto.getRandomValues(new Uint32Array(3)).join('-')}`;
const empty = (): Stored => ({ lines: [], note: '', idempotencyKey: newKey() });
const same = (a: CartEntry, b: Omit<CartEntry, 'key'>) => a.itemId === b.itemId && a.variantId === b.variantId && a.note === b.note && [...a.optionIds].sort().join() === [...b.optionIds].sort().join();

export function useCart(storageKey: string) {
  const [state, setState] = useState<Stored>(empty);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    // Read once after mount: the server cannot know this device's cart.
    const t = setTimeout(() => {
      try {
        const raw = localStorage.getItem(storageKey);
        if (raw) {
          const v = JSON.parse(raw) as Stored;
          if (Array.isArray(v.lines) && typeof v.idempotencyKey === 'string') setState(v);
        }
      } catch {
        // A private window without storage still works for this page view.
      }
      setReady(true);
    }, 0);
    return () => clearTimeout(t);
  }, [storageKey]);

  useEffect(() => {
    if (!ready) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify(state));
    } catch {
      // ignore
    }
  }, [state, ready, storageKey]);

  const add = useCallback((line: Omit<CartEntry, 'key'>, maxQty = 20) => {
    setState((s) => {
      const hit = s.lines.find((l) => same(l, line));
      const lines = hit ? s.lines.map((l) => (l === hit ? { ...l, quantity: Math.min(maxQty, l.quantity + line.quantity) } : l)) : [...s.lines, { ...line, key: newKey() }];
      return { ...s, lines };
    });
  }, []);
  const replace = useCallback((key: string, line: Omit<CartEntry, 'key'>) => setState((s) => ({ ...s, lines: s.lines.map((l) => (l.key === key ? { ...line, key } : l)) })), []);
  const setQuantity = useCallback((key: string, quantity: number) => setState((s) => ({ ...s, lines: quantity <= 0 ? s.lines.filter((l) => l.key !== key) : s.lines.map((l) => (l.key === key ? { ...l, quantity } : l)) })), []);
  const setNote = useCallback((note: string) => setState((s) => ({ ...s, note })), []);
  const clear = useCallback(() => setState(empty()), []);
  /** After PRICE_CHANGED the guest sees and accepts today's prices: the server's where it said them, else priced now. */
  const acceptPrices = useCallback((menu: MenuSnapshot, fromServer: { index: number; nowPaisa: number }[] = []) => {
    const said = new Map(fromServer.map((c) => [c.index, c.nowPaisa]));
    setState((s) => ({
      ...s,
      lines: s.lines.map((l, i) => {
        if (said.has(i)) return { ...l, seenUnitPaisa: said.get(i)! };
        const r = priceLine(menu, l, new Date());
        return r.ok ? { ...l, seenUnitPaisa: r.line.unitPaisa } : l;
      }),
    }));
  }, []);

  const count = state.lines.reduce((n, l) => n + l.quantity, 0);
  const totalPaisa = state.lines.reduce((n, l) => n + l.seenUnitPaisa * l.quantity, 0);
  return { ...state, ready, count, totalPaisa, add, replace, setQuantity, setNote, clear, acceptPrices };
}
export type Cart = ReturnType<typeof useCart>;
