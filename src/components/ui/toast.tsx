'use client';

import { useSyncExternalStore } from 'react';
import { AlertTriangle, CircleCheck, Info } from 'lucide-react';

import { cn } from './cn';

/** Small toast store: no provider, call toast() from anywhere. */
interface Item {
  id: number;
  text: string;
  kind: 'ok' | 'error' | 'info';
}
let items: Item[] = [];
let seq = 0;
const subs = new Set<() => void>();
const publish = (next: Item[]) => {
  items = next;
  subs.forEach((s) => s());
};

export function toast(text: string, kind: Item['kind'] = 'ok', ms = kind === 'error' ? 6000 : 3200): void {
  const id = ++seq;
  publish([...items.slice(-2), { id, text, kind }]);
  setTimeout(() => publish(items.filter((i) => i.id !== id)), ms);
}

const EMPTY: Item[] = [];
const icons = { ok: CircleCheck, error: AlertTriangle, info: Info };

export function Toaster() {
  const list = useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    () => items,
    () => EMPTY,
  );
  return (
    <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-[calc(5.25rem+env(safe-area-inset-bottom))] z-[60] flex flex-col items-center gap-2 px-4">
      {list.map((i) => {
        const Icon = icons[i.kind];
        return (
          <div
            key={i.id}
            role={i.kind === 'error' ? 'alert' : 'status'}
            className={cn('toast pointer-events-auto flex max-w-md items-center gap-2.5 rounded-xl px-4 py-3 font-medium shadow-lg', i.kind === 'error' ? 'bg-[#8f1414] text-white' : 'bg-[#12302f] text-white')}
          >
            <Icon className="size-5 shrink-0" aria-hidden />
            <span>{i.text}</span>
          </div>
        );
      })}
    </div>
  );
}
