'use client';

import { AlertTriangle, Bell, Check, CircleCheck, Flame, Hourglass, LoaderCircle, X, type LucideIcon } from 'lucide-react';
import { Dialog as RDialog, Switch as RSwitch } from 'radix-ui';
import { useTranslations } from 'next-intl';
import { useId, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';

import { Roll, TabGlide, useDragDismiss } from '../motion';
import { moneyText } from '@/core/money';
import { cn } from './cn';

export { cn };

// ── Buttons ─────────────────────────────────────────────────────────────────
const variants = {
  primary: 'glint bg-brand text-on-brand hover:bg-brand-strong border border-transparent shadow-[var(--sheen),0_8px_18px_-8px_color-mix(in_oklab,var(--brand)_70%,transparent)]',
  secondary: 'bg-card text-ink border border-line-strong hover:bg-sunk shadow-lift-1',
  ghost: 'bg-transparent text-ink border border-transparent hover:bg-sunk',
  danger: 'glint bg-s-alert text-white border border-transparent shadow-[var(--sheen),0_8px_18px_-8px_rgb(185_28_28/0.7)]',
  quietDanger: 'bg-card text-s-alert border border-s-alert hover:bg-s-alert-soft',
  ready: 'glint bg-s-ready text-white border border-transparent shadow-[var(--sheen),0_8px_18px_-8px_color-mix(in_oklab,var(--s-ready)_70%,transparent)]',
} as const;
const sizes = {
  sm: 'min-h-9 px-3 text-sm rounded-lg gap-1.5',
  md: 'min-h-11 px-4 text-base rounded-xl gap-2',
  lg: 'min-h-14 px-5 text-lg rounded-xl gap-2.5',
} as const;

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: keyof typeof variants;
  size?: keyof typeof sizes;
  busy?: boolean;
  icon?: LucideIcon;
}

/** The look of a Button, for links that must be real <a> elements. */
export const buttonClass = (variant: keyof typeof variants = 'primary', size: keyof typeof sizes = 'md', className?: string) =>
  cn('press inline-flex items-center justify-center font-semibold select-none disabled:opacity-50 disabled:cursor-not-allowed', variants[variant], sizes[size], className);

export function Button({ variant = 'primary', size = 'md', busy, icon: Icon, className, children, disabled, type = 'button', ...rest }: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={buttonClass(variant, size, className)}
      {...rest}
    >
      {busy ? <LoaderCircle className="spinner size-5 shrink-0" aria-hidden /> : Icon ? <Icon className="size-5 shrink-0" aria-hidden /> : null}
      {children}
    </button>
  );
}

export function IconButton({ label, icon: Icon, className, ...rest }: Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> & { label: string; icon: LucideIcon }) {
  return (
    <button type="button" aria-label={label} title={label} className={cn('press grid size-11 shrink-0 place-items-center rounded-xl hover:bg-sunk disabled:opacity-40', className)} {...rest}>
      <Icon className="size-5" aria-hidden />
    </button>
  );
}

// ── Surfaces ────────────────────────────────────────────────────────────────
export function Card({ className, ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('rounded-2xl border border-line bg-card shadow-lift-1', className)} {...rest} />;
}

/** Paper slip with a torn lower edge: orders, tickets, bills. */
export function Chit({ className, outerClassName, ...rest }: React.HTMLAttributes<HTMLDivElement> & { outerClassName?: string }) {
  return (
    <div className={cn('chit-shadow', outerClassName)}>
      <div className={cn('chit rounded-t-xl bg-card px-4 pt-4', className)} {...rest} />
    </div>
  );
}

export function PageHeader({ title, hint, children }: { title: string; hint?: string; children?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="enter font-display text-3xl font-bold tracking-tight text-balance">{title}</h1>
        {hint ? <p className="enter mt-1 max-w-[65ch] text-muted" style={{ '--i': 1 } as React.CSSProperties}>{hint}</p> : null}
      </div>
      {children ? <div className="flex flex-wrap items-center gap-2">{children}</div> : null}
    </div>
  );
}

export function Section({ title, hint, children, action, className }: { title: string; hint?: string; children: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <Card className={cn('enter p-4 sm:p-5', className)}>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-bold">{title}</h2>
          {hint ? <p className="mt-0.5 max-w-[70ch] text-sm text-muted">{hint}</p> : null}
        </div>
        {action}
      </div>
      {children}
    </Card>
  );
}

// ── Status (§19.2): colour is never the only signal ─────────────────────────
export type Tone = 'new' | 'prep' | 'ready' | 'done' | 'alert' | 'hold';
const tones: Record<Tone, { cls: string; icon: LucideIcon }> = {
  new: { cls: 'bg-s-new-soft text-s-new', icon: Bell },
  prep: { cls: 'bg-s-prep-soft text-s-prep', icon: Flame },
  ready: { cls: 'bg-s-ready-soft text-s-ready', icon: CircleCheck },
  done: { cls: 'bg-s-done-soft text-s-done', icon: Check },
  alert: { cls: 'bg-s-alert-soft text-s-alert', icon: AlertTriangle },
  hold: { cls: 'bg-s-hold-soft text-s-hold', icon: Hourglass },
};

export function Pill({ tone, children, className, icon }: { tone: Tone; children: ReactNode; className?: string; icon?: LucideIcon }) {
  const Icon = icon ?? tones[tone].icon;
  return (
    <span key={tone} className={cn('swap inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-sm font-semibold whitespace-nowrap', tones[tone].cls, className)}>
      <Icon className={cn('size-4 shrink-0', tone === 'prep' && !icon && 'flicker', tone === 'new' && !icon && 'ring-bell')} aria-hidden />
      {children}
    </span>
  );
}

export const ORDER_TONE: Record<string, Tone> = {
  PENDING_APPROVAL: 'hold',
  SUBMITTED: 'new',
  ACCEPTED: 'prep',
  PREPARING: 'prep',
  READY: 'ready',
  PICKED_UP: 'ready',
  SERVED: 'done',
  REJECTED: 'alert',
  CANCELLED: 'alert',
};
export const VISIT_TONE: Record<string, Tone> = { PENDING_APPROVAL: 'hold', OPEN: 'new', BILL_REQUESTED: 'alert', BILL_OPEN: 'prep', PAID: 'ready', CLOSED: 'done', CANCELLED: 'done' };
export const BILL_TONE: Record<string, Tone> = { DRAFT: 'new', ISSUED: 'prep', PARTIALLY_PAID: 'prep', PAID: 'ready', VOIDED: 'done' };

// ── States: every screen has loading, empty, error, offline, denied ─────────
export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('skeleton', className)} aria-hidden />;
}

export function SkeletonList({ rows = 4, className }: { rows?: number; className?: string }) {
  const t = useTranslations('common');
  return (
    <div role="status" className="space-y-3">
      <span className="sr-only">{t('loading')}</span>
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className={cn('h-20 w-full', className)} />
      ))}
    </div>
  );
}

export function EmptyState({ title, hint, icon: Icon, children }: { title: string; hint?: string; icon?: LucideIcon; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-6 py-10 text-center">
      {Icon ? (
        <span className="enter-pop mb-3 grid size-20 place-items-center rounded-full bg-brand-soft text-brand-strong" aria-hidden>
          <Icon className="bob size-9" />
        </span>
      ) : null}
      <p className="font-display text-lg font-bold">{title}</p>
      {hint ? <p className="max-w-[46ch] text-sm text-muted">{hint}</p> : null}
      {children ? <div className="mt-3">{children}</div> : null}
    </div>
  );
}

export function ErrorNote({ message, onRetry, className }: { message: string; onRetry?: () => void; className?: string }) {
  const t = useTranslations('common');
  return (
    <div role="alert" className={cn('flex flex-wrap items-center justify-between gap-3 rounded-xl bg-s-alert-soft px-4 py-3 text-s-alert', className)}>
      <span className="flex items-center gap-2 font-medium">
        <AlertTriangle className="size-5 shrink-0" aria-hidden />
        {message}
      </span>
      {onRetry ? (
        <Button variant="secondary" size="sm" onClick={onRetry}>
          {t('retry')}
        </Button>
      ) : null}
    </div>
  );
}

// ── Form fields ─────────────────────────────────────────────────────────────
const inputCls = 'w-full min-h-11 rounded-xl border border-line-strong bg-card px-3 py-2 text-base text-ink placeholder:text-muted transition-[border-color,box-shadow] duration-200 focus:border-brand focus:shadow-[0_0_0_4px_var(--brand-soft)] disabled:opacity-60 aria-invalid:border-s-alert';

export function Field({ label, hint, error, children, className }: { label: string; hint?: string; error?: string; children: (p: { id: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean }) => ReactNode; className?: string }) {
  const id = useId();
  const descr = hint || error ? `${id}-d` : undefined;
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1 block font-semibold">
        {label}
      </label>
      {children({ id, 'aria-describedby': descr, 'aria-invalid': error ? true : undefined })}
      {error || hint ? (
        <p id={descr} className={cn('mt-1 text-sm', error ? 'text-s-alert' : 'text-muted')}>
          {error ?? hint}
        </p>
      ) : null}
    </div>
  );
}

export function Input({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cn(inputCls, className)} {...rest} />;
}
export function Textarea({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cn(inputCls, 'min-h-20', className)} {...rest} />;
}
export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={cn(inputCls, 'appearance-auto', className)} {...rest}>
      {children}
    </select>
  );
}

export function TextField({ label, hint, error, className, ...rest }: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string; error?: string }) {
  return (
    <Field label={label} hint={hint} error={error} className={className}>
      {(p) => <Input {...p} {...rest} />}
    </Field>
  );
}

/** Amounts are typed in rupees, pounds or dollars and carried in paisa, pence or cents. */
export function MoneyField({ label, hint, value, onValue, className, min = 0, ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & { label: string; hint?: string; value: number | null; onValue: (paisa: number | null) => void }) {
  const [text, setText] = useState(value === null ? '' : moneyText(value));
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    const typed = text === '' ? null : Math.round(Number(text) * 100);
    if (typed !== value) setText(value === null ? '' : moneyText(value));
  }
  return (
    <Field label={label} hint={hint} className={className}>
      {(p) => (
        <Input
          {...p}
          {...rest}
          inputMode="decimal"
          type="text"
          className="tnum"
          value={text}
          onChange={(e) => {
            const v = e.target.value.replace(/[^\d.]/g, '');
            setText(v);
            if (v === '') return onValue(null);
            const n = Number(v);
            if (Number.isFinite(n) && n >= Number(min)) onValue(Math.round(n * 100));
          }}
        />
      )}
    </Field>
  );
}

export function Toggle({ label, hint, checked, onChange, disabled }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-4 py-2">
      <div className="min-w-0">
        <label htmlFor={id} className="font-semibold">
          {label}
        </label>
        {hint ? <p className="max-w-[60ch] text-sm text-muted">{hint}</p> : null}
      </div>
      <RSwitch.Root
        id={id}
        checked={checked}
        onCheckedChange={onChange}
        disabled={disabled}
        className="group/sw relative mt-0.5 h-7 w-12 shrink-0 rounded-full bg-line-strong shadow-[inset_0_2px_4px_rgb(0_0_0/0.18)] transition-colors duration-200 data-[state=checked]:bg-brand disabled:opacity-50"
      >
        <RSwitch.Thumb className="block size-5 translate-x-1 rounded-full bg-white shadow-md transition-transform duration-[380ms] [transition-timing-function:var(--spring)] data-[state=checked]:translate-x-6 rtl:-translate-x-1 rtl:data-[state=checked]:-translate-x-6" />
      </RSwitch.Root>
    </div>
  );
}

export function Segmented<T extends string>({ value, onChange, options, label, className }: { value: T; onChange: (v: T) => void; options: { value: T; label: string; count?: number }[]; label: string; className?: string }) {
  const strip = useRef<HTMLDivElement>(null);
  return (
    <div ref={strip} role="tablist" aria-label={label} className={cn('relative flex gap-1 overflow-x-auto rounded-xl bg-sunk p-1 [scrollbar-width:none]', className)}>
      <TabGlide strip={strip} active={value} className="rounded-lg bg-card shadow-lift-1" />
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={o.value === value}
          data-active={o.value === value}
          onClick={() => onChange(o.value)}
          className={cn('press relative min-h-10 flex-1 rounded-lg px-3 text-sm font-semibold whitespace-nowrap', o.value === value ? 'text-ink' : 'text-muted hover:text-ink')}
        >
          {o.label}
          {o.count ? <span key={o.count} className={cn('swap ms-1.5 inline-block rounded-full px-1.5 py-0.5 text-xs tnum', o.value === value ? 'bg-brand text-on-brand' : 'bg-card')}>{o.count}</span> : null}
        </button>
      ))}
    </div>
  );
}

// ── Overlays ────────────────────────────────────────────────────────────────
interface OverlayProps {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  title: ReactNode;
  hint?: string;
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
}

function CloseX() {
  const t = useTranslations('common');
  return (
    <RDialog.Close className="press grid size-11 shrink-0 place-items-center rounded-xl hover:bg-sunk" aria-label={t('close')}>
      <X className="size-5" aria-hidden />
    </RDialog.Close>
  );
}

/** Bottom sheet on phones. */
export function Sheet({ open, onOpenChange, title, hint, children, footer, className }: OverlayProps) {
  const { ref, handle } = useDragDismiss<HTMLDivElement>(() => onOpenChange(false));
  return (
    <RDialog.Root open={open} onOpenChange={onOpenChange}>
      <RDialog.Portal>
        <RDialog.Overlay className="overlay" />
        <RDialog.Content
          ref={ref}
          className={cn('sheet fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[92dvh] w-full max-w-xl flex-col rounded-t-[1.75rem] bg-card shadow-lift-3 outline-none', className)}
          {...(hint ? {} : { 'aria-describedby': undefined })}
        >
          <div {...handle} className="relative flex touch-none items-start justify-between gap-2 border-b border-line pt-4 pb-2 ps-5 pe-2">
            <span aria-hidden className="absolute start-1/2 top-2 h-1.5 w-11 -translate-x-1/2 rounded-full bg-line rtl:translate-x-1/2" />
            <div className="min-w-0 pt-2">
              <RDialog.Title className="font-display text-xl font-bold">{title}</RDialog.Title>
              {hint ? <RDialog.Description className="text-sm text-muted">{hint}</RDialog.Description> : null}
            </div>
            <CloseX />
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">{children}</div>
          {footer ? <div className="border-t border-line px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">{footer}</div> : null}
        </RDialog.Content>
      </RDialog.Portal>
    </RDialog.Root>
  );
}

export function Modal({ open, onOpenChange, title, hint, children, footer, className }: OverlayProps) {
  return (
    <RDialog.Root open={open} onOpenChange={onOpenChange}>
      <RDialog.Portal>
        <RDialog.Overlay className="overlay" />
        <div className="pointer-events-none fixed inset-0 z-50 grid place-items-center p-3">
          <RDialog.Content
            className={cn('modal pointer-events-auto flex max-h-[92dvh] w-full max-w-lg flex-col rounded-3xl bg-card shadow-lift-3 outline-none', className)}
            {...(hint ? {} : { 'aria-describedby': undefined })}
          >
            <div className="flex items-start justify-between gap-2 border-b border-line py-2 ps-5 pe-2">
              <div className="min-w-0 py-2">
                <RDialog.Title className="font-display text-xl font-bold">{title}</RDialog.Title>
                {hint ? <RDialog.Description className="text-sm text-muted">{hint}</RDialog.Description> : null}
              </div>
              <CloseX />
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">{children}</div>
            {footer ? <div className="flex flex-wrap justify-end gap-2 border-t border-line px-5 py-3">{footer}</div> : null}
          </RDialog.Content>
        </div>
      </RDialog.Portal>
    </RDialog.Root>
  );
}

/** Confirmation for destructive or financial actions, with a reason where one is required. */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  body,
  confirmLabel,
  onConfirm,
  reason,
  danger,
  busy,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  title: string;
  body?: ReactNode;
  confirmLabel: string;
  onConfirm: (reason: string) => void | Promise<void>;
  /** `below` can show something that depends on the reason typed so far. */
  reason?: { label: string; required: boolean; suggestions?: string[]; below?: (text: string) => ReactNode };
  danger?: boolean;
  busy?: boolean;
}) {
  const t = useTranslations('common');
  const [text, setText] = useState('');
  const missing = reason?.required && text.trim().length < 3;
  return (
    <Modal
      open={open}
      onOpenChange={(o) => {
        if (!o) setText('');
        onOpenChange(o);
      }}
      title={title}
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            {t('cancel')}
          </Button>
          <Button
            variant={danger ? 'danger' : 'primary'}
            busy={busy}
            disabled={missing}
            onClick={async () => {
              await onConfirm(text.trim());
              setText('');
            }}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {body ? <div className="text-muted">{body}</div> : null}
        {reason ? (
          <>
            {reason.suggestions?.length ? (
              <div className="flex flex-wrap gap-2">
                {reason.suggestions.map((s) => (
                  <button key={s} type="button" onClick={() => setText(s)} className={cn('press min-h-10 rounded-full border px-3 text-sm font-medium', text === s ? 'border-brand bg-brand-soft' : 'border-line-strong')}>
                    {s}
                  </button>
                ))}
              </div>
            ) : null}
            <Field label={reason.label} hint={reason.required ? t('reasonRequired') : t('optional')}>
              {(p) => <Textarea {...p} value={text} maxLength={300} onChange={(e) => setText(e.target.value)} />}
            </Field>
            {reason.below?.(text)}
          </>
        ) : null}
      </div>
    </Modal>
  );
}

export function Stepper({ value, onChange, min = 1, max = 20, label }: { value: number; onChange: (n: number) => void; min?: number; max?: number; label: string }) {
  const t = useTranslations('common');
  return (
    <div className="inline-flex items-center rounded-xl border border-line-strong bg-card" role="group" aria-label={label}>
      <button type="button" aria-label={t('less')} disabled={value <= min} onClick={() => onChange(value - 1)} className="press grid size-11 place-items-center text-2xl leading-none disabled:opacity-30">
        −
      </button>
      <span className="min-w-8 text-center text-lg font-bold tnum" aria-live="polite">
        <Roll>{String(value)}</Roll>
      </span>
      <button type="button" aria-label={t('more')} disabled={value >= max} onClick={() => onChange(value + 1)} className="press grid size-11 place-items-center text-2xl leading-none disabled:opacity-30">
        +
      </button>
    </div>
  );
}

export function Table({ head, children, className }: { head: string[]; children: ReactNode; className?: string }) {
  return (
    <div className={cn('overflow-x-auto', className)}>
      <table className="w-full text-start text-sm">
        <thead>
          <tr className="border-b border-line text-muted">
            {head.map((h, i) => (
              <th key={i} scope="col" className="px-3 py-2 text-start font-semibold whitespace-nowrap">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line [&>tr]:transition-colors [&>tr:hover]:bg-sunk/60">{children}</tbody>
      </table>
    </div>
  );
}
export function Td({ className, ...rest }: React.TdHTMLAttributes<HTMLTableCellElement>) {
  return <td className={cn('px-3 py-2.5 align-middle', className)} {...rest} />;
}
