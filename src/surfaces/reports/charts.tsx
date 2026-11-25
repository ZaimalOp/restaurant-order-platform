'use client';

import { Info } from 'lucide-react';
import { Popover } from 'radix-ui';
import { useTranslations } from 'next-intl';
import { useState, type ReactNode, type CSSProperties } from 'react';

import { Roll } from '@/components/motion';

import { Card, cn } from '@/components/ui';

/** Definition of a metric, one tap away (§11.7). */
export function Def({ text }: { text: string }) {
  const t = useTranslations('analytics');
  return (
    <Popover.Root>
      <Popover.Trigger aria-label={t('what')} className="press -m-2 grid size-9 shrink-0 place-items-center rounded-full text-muted hover:text-ink">
        <Info className="size-4" aria-hidden />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content sideOffset={4} collisionPadding={12} className="popover z-50 max-w-72 rounded-xl border border-line bg-card p-3 text-sm shadow-lg">
          {text}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

export function Tile({ label, value, def, hint }: { label: string; value: ReactNode; def?: string; hint?: string }) {
  return (
    <Card className="enter hover-lift min-w-0 p-4">
      <p className="flex items-center justify-between gap-2 text-sm font-medium text-muted">
        {label}
        {def ? <Def text={def} /> : null}
      </p>
      <p className="mt-1 font-display text-3xl font-extrabold tracking-tight">{typeof value === 'string' ? <Roll onMount>{value}</Roll> : value}</p>
      {hint ? <p className="mt-0.5 text-sm text-muted">{hint}</p> : null}
    </Card>
  );
}

export function Panel({ title, hint, def, children, className }: { title: string; hint?: string; def?: string; children: ReactNode; className?: string }) {
  return (
    <Card className={cn('enter min-w-0 p-4 sm:p-5', className)}>
      <div className="mb-4 flex items-start justify-between gap-2">
        <div>
          <h2 className="font-display text-xl font-bold">{title}</h2>
          {hint ? <p className="text-sm text-muted">{hint}</p> : null}
        </div>
        {def ? <Def text={def} /> : null}
      </div>
      {children}
    </Card>
  );
}

export function TableToggle({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  const t = useTranslations('analytics');
  return (
    <details className="mt-3">
      <summary className="min-h-9 cursor-pointer text-sm font-medium text-muted">{t('showTable')}</summary>
      <div className="mt-2 max-h-72 overflow-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-muted">
              {head.map((h) => (
                <th key={h} scope="col" className="px-2 py-1 text-start font-semibold">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line tnum">
            {rows.map((r, i) => (
              <tr key={i}>
                {r.map((c, j) => (
                  <td key={j} className="px-2 py-1">
                    {c}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

const niceMax = (v: number): number => {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  return ([1, 2, 2.5, 5, 10].find((m) => m * p >= v) ?? 10) * p;
};

/** One measure over days: columns from one baseline, value on hover and focus. */
export function Columns({ data, format, label }: { data: { key: string; value: number; tip: string; tick: string }[]; format: (n: number) => string; label: string }) {
  const [at, setAt] = useState<number | null>(null);
  const max = niceMax(Math.max(...data.map((d) => d.value), 0));
  const every = Math.ceil(data.length / 8);
  return (
    <div dir="ltr" role="group" aria-label={label}>
      <div className="relative h-56 ps-16">
        {[0, 0.5, 1].map((f) => (
          <div key={f} className="absolute inset-x-0 flex h-0 items-center" style={{ bottom: `${f * 100}%` }}>
            <span className="w-14 pe-2 text-end text-xs text-muted tnum">{format(max * f)}</span>
            <span className={cn('h-px flex-1', f === 0 ? 'bg-line-strong' : 'bg-line')} />
          </div>
        ))}
        <div className="relative flex h-full items-end gap-[2px]">
          {data.map((d, i) => (
            <div key={d.key} tabIndex={0} role="img" aria-label={d.tip} className="relative flex h-full min-w-0 flex-1 items-end justify-center outline-offset-0" onMouseEnter={() => setAt(i)} onMouseLeave={() => setAt(null)} onFocus={() => setAt(i)} onBlur={() => setAt(null)}>
              <span className="grow-y w-full max-w-6 rounded-t-[4px] bg-viz-1 transition-opacity duration-200" style={{ height: `${(d.value / max) * 100}%`, opacity: at === null || at === i ? 1 : 0.45, '--i': i } as CSSProperties} />
            </div>
          ))}
          {at !== null ? (
            <div className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 rounded-lg border border-line bg-card px-2.5 py-1.5 text-sm font-medium whitespace-nowrap shadow" style={{ left: `clamp(6rem, ${((at + 0.5) / data.length) * 100}%, calc(100% - 6rem))` }}>
              {data[at].tip}
            </div>
          ) : null}
        </div>
      </div>
      <div className="flex gap-[2px] ps-16 pt-1.5">
        {data.map((d, i) => (
          <span key={d.key} className="relative h-4 min-w-0 flex-1">
            {i % every === 0 ? <span className={cn('absolute start-1/2 -translate-x-1/2 text-xs whitespace-nowrap text-muted tnum', (i / every) % 2 === 1 && 'max-sm:hidden')}>{d.tick}</span> : null}
          </span>
        ))}
      </div>
    </div>
  );
}

/** Ranked bars with the value at the tip. One series, so the title carries its identity. */
export function Bars({ data, format }: { data: { key: string; label: string; value: number; note?: string }[]; format: (n: number) => string }) {
  const max = Math.max(...data.map((d) => d.value), 1);
  return (
    <ul className="space-y-2.5">
      {data.map((d, n) => (
        <li key={d.key}>
          <p className="flex justify-between gap-3 text-sm">
            <span className="min-w-0 truncate font-medium">{d.label}</span>
            <span className="shrink-0 tnum">
              {format(d.value)}
              {d.note ? (
                <span dir="ltr" className="ms-2 text-muted">
                  {d.note}
                </span>
              ) : null}
            </span>
          </p>
          <div className="mt-1 h-2.5">
            <span className="grow-x block h-full min-w-[3px] rounded-e-[4px] bg-viz-1" style={{ width: `${(d.value / max) * 100}%`, '--i': n } as CSSProperties} />
          </div>
        </li>
      ))}
    </ul>
  );
}

/** One whole split in two parts, with a legend (two series, never colour alone). */
export function SplitBar({ parts }: { parts: { label: string; value: number; cls: string }[] }) {
  const total = parts.reduce((s, p) => s + p.value, 0);
  if (!total) return null;
  return (
    <div>
      <div className="flex h-7 gap-[2px]" role="img" aria-label={parts.map((p) => `${p.label}: ${p.value} (${Math.round((p.value / total) * 100)}%)`).join(', ')}>
        {parts
          .filter((p) => p.value > 0)
          .map((p) => (
            <span key={p.label} className={cn('grow-x rounded-[4px]', p.cls)} style={{ width: `${(p.value / total) * 100}%` }} />
          ))}
      </div>
      <ul className="mt-2.5 flex flex-wrap gap-x-5 gap-y-1 text-sm">
        {parts.map((p) => (
          <li key={p.label} className="flex items-center gap-2">
            <span className={cn('size-3 rounded-sm', p.cls)} aria-hidden />
            {p.label} <b dir="ltr" className="tnum">{`${Math.round((p.value / total) * 100)}%`}</b> <span className="text-muted tnum">{p.value.toLocaleString('en')}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Weekday by hour: one hue, light to dark. */
export function Heat({ cells, dayLabel, tip }: { cells: { weekday: number; hour: number; orders: number }[]; dayLabel: (d: number) => string; tip: (d: number, h: number, n: number) => string }) {
  const [at, setAt] = useState<string | null>(null);
  const by = new Map(cells.map((c) => [`${c.weekday}:${c.hour}`, c.orders]));
  const max = Math.max(...cells.map((c) => c.orders), 1);
  const hours = [...new Set(cells.map((c) => c.hour))].sort((a, b) => ((a + 18) % 24) - ((b + 18) % 24));
  return (
    <div dir="ltr">
      <div className="overflow-x-auto">
        <div className="grid min-w-[34rem] gap-[2px]" style={{ gridTemplateColumns: `3rem repeat(${hours.length}, minmax(0, 1fr))` }}>
          {[1, 2, 3, 4, 5, 6, 0].flatMap((d) => [
            <span key={`l${d}`} className="pe-2 text-end text-xs leading-7 text-muted">
              {dayLabel(d)}
            </span>,
            ...hours.map((h) => {
              const n = by.get(`${d}:${h}`) ?? 0;
              const text = tip(d, h, n);
              return <span key={`${d}:${h}`} tabIndex={0} role="img" aria-label={text} onMouseEnter={() => setAt(text)} onMouseLeave={() => setAt(null)} onFocus={() => setAt(text)} onBlur={() => setAt(null)} className="h-7 rounded-[3px]" style={{ background: n === 0 ? 'var(--sunk)' : `color-mix(in oklab, var(--brand-strong) ${Math.round(15 + (n / max) * 85)}%, #e3f1ef)` }} />;
            }),
          ])}
          <span />
          {hours.map((h, i) => (
            <span key={h} className="text-center text-xs text-muted tnum">
              {i % 2 === 0 ? String(h).padStart(2, '0') : ''}
            </span>
          ))}
        </div>
      </div>
      <p className="mt-2 min-h-5 text-sm text-muted" aria-live="polite">
        {at ?? ''}
      </p>
    </div>
  );
}
