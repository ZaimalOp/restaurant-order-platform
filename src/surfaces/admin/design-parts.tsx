'use client';

import { ChevronDown, type LucideIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, type ReactNode } from 'react';

import { cn, Field, Input, Textarea } from '@/components/ui';

export const HEX = /^#[0-9a-fA-F]{6}$/;

/** A few pictures to choose one from. Real radio buttons underneath, so arrow keys and screen readers work. */
export function Choice<T extends string>({ label, hint, value, options, onChange, wide }: { label: string; hint?: string; value: T; options: { value: T; label: string; art?: ReactNode }[]; onChange: (v: T) => void; wide?: boolean }) {
  const name = useId();
  return (
    <fieldset>
      <legend className="font-semibold">{label}</legend>
      {hint ? <p className="max-w-[60ch] text-sm text-muted">{hint}</p> : null}
      <div className={cn('mt-2 grid gap-2', wide ? 'grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))]' : 'grid-cols-[repeat(auto-fill,minmax(7rem,1fr))]')}>
        {options.map((o) => (
          <label
            key={o.value}
            className="press relative flex min-h-12 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-line bg-card px-2 py-2.5 text-center text-sm leading-tight font-semibold hover:border-line-strong has-checked:border-brand has-checked:bg-brand-soft has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-brand"
          >
            <input type="radio" name={name} value={o.value} checked={o.value === value} onChange={() => onChange(o.value)} className="absolute size-px opacity-0" />
            {o.art ? (
              <span aria-hidden className="grid h-12 w-full place-items-center">
                {o.art}
              </span>
            ) : null}
            {o.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** The restaurant's own words, in the languages its menu has. What guests see while it is empty stands in the field. */
export function Words({ label, hint, max, value, normal, urdu, long, onChange }: { label: string; hint?: string; max: number; value: { en: string; ur: string }; normal?: { en: string; ur: string }; urdu: boolean; long?: boolean; onChange: (v: { en: string; ur: string }) => void }) {
  const t = useTranslations('admin.look');
  const Box = long ? Textarea : Input;
  return (
    <div className={cn('grid gap-3', urdu && 'sm:grid-cols-2')}>
      <Field label={urdu ? t('inEnglish', { label }) : label} hint={hint}>
        {(p) => <Box {...p} dir="auto" value={value.en} maxLength={max} placeholder={normal?.en} onChange={(e) => onChange({ ...value, en: e.target.value })} />}
      </Field>
      {urdu ? <Field label={t('inUrdu', { label })}>{(p) => <Box {...p} lang="ur" dir="rtl" value={value.ur} maxLength={max} placeholder={normal?.ur} onChange={(e) => onChange({ ...value, ur: e.target.value })} />}</Field> : null}
    </div>
  );
}

export function ColourField({ label, hint, value, onChange }: { label: string; hint: string; value: string; onChange: (v: string) => void }) {
  return (
    <Field label={label} hint={hint}>
      {(p) => (
        <span className="flex items-center gap-3">
          <input {...p} type="color" value={HEX.test(value) ? value : '#000000'} onChange={(e) => onChange(e.target.value)} className="h-11 w-16 cursor-pointer rounded-lg border border-line-strong bg-card p-1" />
          <Input aria-label={label} value={value} maxLength={7} dir="ltr" className="max-w-32" onChange={(e) => onChange(e.target.value)} />
        </span>
      )}
    </Field>
  );
}

/** One folded part of "More options". Its content is made only when it is opened. */
export function Fold({ icon: Icon, title, hint, open, onToggle, children }: { icon: LucideIcon; title: string; hint: string; open: boolean; onToggle: () => void; children: ReactNode }) {
  const id = useId();
  return (
    <div className="border-t border-line first:border-t-0">
      <h3>
        <button type="button" aria-expanded={open} aria-controls={id} onClick={onToggle} className="flex min-h-16 w-full items-center gap-3 rounded-xl px-1 py-3 text-start hover:bg-sunk">
          <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand-strong">
            <Icon className="size-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-bold">{title}</span>
            <span className="block text-sm text-muted">{hint}</span>
          </span>
          <ChevronDown aria-hidden className={cn('size-5 shrink-0 text-muted transition-transform duration-200', open && 'rotate-180')} />
        </button>
      </h3>
      <div id={id} hidden={!open} className="space-y-6 px-1 pt-2 pb-6">
        {open ? children : null}
      </div>
    </div>
  );
}

// ── Little drawings for the choices, in the page's own colours ──────────────
const bar = 'block h-1.5 rounded-full bg-line-strong';
const photo = 'block rounded-sm bg-brand';

export const LAYOUT_ART: Record<'list' | 'photos' | 'grid' | 'text', ReactNode> = {
  list: (
    <span className="w-16 space-y-1.5">
      {[0, 1].map((n) => (
        <span key={n} className="flex items-center gap-1.5">
          <span className="flex-1 space-y-1">
            <span className={bar} />
            <span className={cn(bar, 'w-2/3 opacity-50')} />
          </span>
          <span className={cn(photo, 'size-5')} />
        </span>
      ))}
    </span>
  ),
  photos: (
    <span className="w-16 space-y-1.5">
      <span className={cn(photo, 'h-7')} />
      <span className={bar} />
    </span>
  ),
  grid: (
    <span className="grid w-16 grid-cols-2 gap-1.5">
      {[0, 1].map((n) => (
        <span key={n} className="space-y-1">
          <span className={cn(photo, 'h-7')} />
          <span className={bar} />
        </span>
      ))}
    </span>
  ),
  text: (
    <span className="w-16 space-y-2.5">
      {[0, 1, 2].map((n) => (
        <span key={n} className="flex items-end gap-1">
          <span className={cn(bar, 'w-6')} />
          <span className="flex-1 border-b-2 border-dotted border-line-strong" />
          <span className="block h-1.5 w-3 rounded-full bg-brand" />
        </span>
      ))}
    </span>
  ),
};

export const TAB_ART: Record<'pills' | 'underline' | 'blocks', ReactNode> = {
  pills: (
    <span className="flex gap-1">
      <span className="h-5 w-8 rounded-full bg-brand" />
      <span className="h-5 w-6 rounded-full" />
    </span>
  ),
  underline: (
    <span className="flex gap-2 border-b border-line-strong">
      <span className="h-5 w-7 border-b-[3px] border-brand" />
      <span className="h-5 w-7" />
    </span>
  ),
  blocks: (
    <span className="flex gap-1">
      <span className="h-5 w-7 rounded-sm bg-brand" />
      <span className="h-5 w-7 rounded-sm border border-line-strong bg-sunk" />
    </span>
  ),
};

export const CORNER_ART: Record<'soft' | 'sharp' | 'round', ReactNode> = {
  soft: <span className="h-9 w-14 rounded-lg border-2 border-brand bg-brand-soft" />,
  sharp: <span className="h-9 w-14 border-2 border-brand bg-brand-soft" />,
  round: <span className="h-9 w-14 rounded-[1.1rem] border-2 border-brand bg-brand-soft" />,
};

export const CARD_ART: Record<'raised' | 'outlined' | 'flat', ReactNode> = {
  raised: <span className="h-9 w-14 rounded-lg bg-card shadow-lift-2" />,
  outlined: <span className="h-9 w-14 rounded-lg border-2 border-line-strong bg-card" />,
  flat: <span className="h-9 w-14 rounded-lg bg-brand-soft" />,
};

export const SIZE_ART = (rem: string): ReactNode => (
  <span className="font-bold" style={{ fontSize: rem }}>
    {'Aa'}
  </span>
);
