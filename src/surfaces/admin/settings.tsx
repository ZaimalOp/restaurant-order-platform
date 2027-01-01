'use client';

import { Copy, Plus, RotateCcw, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { Button, Card, cn, ConfirmDialog, ErrorNote, Field, IconButton, Input, MoneyField, PageHeader, Section, Select, SkeletonList, TextField, Toggle } from '@/components/ui';
import { ZoneField } from '@/components/region-fields';
import { toast } from '@/components/ui/toast';
import { useErrorText, useStaffCommand, useStaffQuery, type Json } from '@/core/client/api';
import type { StaffOutput } from '@/core/client/types';
import { CURRENCIES, moneyText } from '@/core/money';
import { useBriefMoney, useCurrencyLabel, useDates, useMoney, useRegion } from '@/core/region/client';
import { PRESETS, REQUEST_TYPES, WEEKDAYS, type BranchConfig, type PresetKey } from '@/modules/config/client';

type Kind = { type: 'bool' } | { type: 'money' } | { type: 'num'; min: number; max: number; unit?: 'minutes' | 'seconds' } | { type: 'pct' } | { type: 'text'; dir?: 'rtl' } | { type: 'time' } | { type: 'zone' } | { type: 'select'; options: readonly string[]; numeric?: boolean } | { type: 'multi'; options: readonly string[] };
interface F {
  path: string;
  kind: Kind;
  when?: (v: Json<Record<string, unknown>>) => boolean;
}
const b = (path: string, when?: F['when']): F => ({ path, kind: { type: 'bool' }, when });
const n = (path: string, min: number, max: number, unit?: 'minutes' | 'seconds'): F => ({ path, kind: { type: 'num', min, max, unit } });
const s = (path: string, options: readonly string[], numeric?: boolean): F => ({ path, kind: { type: 'select', options, numeric } });

/** One description drives every settings form; the server validates the whole section with Zod (§9). */
const FORMS = {
  guestApp: [b('enabled'), s('defaultLocale', ['en', 'ur']), { path: 'languages', kind: { type: 'multi', options: ['en', 'ur'] } } as F, b('showPhotos'), b('menuViewableWhenOrderingClosed'), b('showPoweredBy'), b('games')],
  session: [s('opening', ['guest_with_staff_approval', 'staff_opens', 'guest_auto']), b('tableCode'), n('pendingApprovalExpiryMinutes', 1, 240, 'minutes'), n('idleWarningMinutes', 10, 1440, 'minutes')],
  ordering: [b('qrOrderingEnabled'), s('scope', ['all_orders', 'after_first_order']), n('maxItemsPerOrder', 1, 200), n('maxQuantityPerLine', 1, 100), n('maxOrdersPerVisitPerHour', 1, 100), b('allowItemNotes'), n('noteMaxLength', 0, 500), b('guestCanCancelBeforeAccepted'), b('allowOrdersAfterBillRequested'), b('respectOpeningHours')],
  kitchen: [b('acceptStep'), b('itemLevelStatus'), n('overdueAfterMinutes', 1, 240, 'minutes'), b('sound'), b('print.enabled'), b('print.autoPrintOnSubmit'), s('print.paperWidthMm', ['58', '80'], true)],
  service: [b('requestsEnabled'), { path: 'requestTypes', kind: { type: 'multi', options: REQUEST_TYPES } } as F, b('tasksEnabled'), s('assignmentMode', ['broadcast', 'section', 'round_robin', 'manual']), b('pickupStep'), n('escalation.firstAfterSeconds', 15, 3600, 'seconds'), n('escalation.managerAfterSeconds', 30, 7200, 'seconds'), n('duplicateRequestCooldownSeconds', 0, 1800, 'seconds')],
  billing: [b('enabled'), s('mode', ['internal', 'companion']), s('billRequestBy', ['guest_and_staff', 'staff_only']), b('showBillToGuest'), s('rounding', ['none', 'nearest_1', 'nearest_5', 'nearest_10']), { path: 'discountCaps.cashierMaxBps', kind: { type: 'pct' } } as F, { path: 'receiptFooterEn', kind: { type: 'text' } } as F, { path: 'receiptFooterUr', kind: { type: 'text', dir: 'rtl' } } as F],
  feedback: [{ path: 'reviewUrl', kind: { type: 'text' } } as F, s('alertAtOrBelow', ['0', '1', '2', '3', '4'], true)],
  takeaway: [b('enabled'), b('orderAhead'), n('leadMinutes', 5, 180, 'minutes'), n('aheadHours', 1, 24)],
  inventory: [b('enabled'), b('autoSoldOut')],
  loyalty: [
    b('enabled'),
    s('mode', ['stamps', 'points']),
    { ...n('stampsForReward', 2, 30), when: (v) => v.mode !== 'points' },
    { ...n('rupeesPerPoint', 1, 10_000), when: (v) => v.mode === 'points' },
    { ...n('pointsForReward', 10, 100_000), when: (v) => v.mode === 'points' },
    { path: 'minBillPaisa', kind: { type: 'money' } } as F,
    { path: 'rewardPaisa', kind: { type: 'money' } } as F,
  ],
  welcomeOffer: [
    b('enabled'),
    { path: 'titleEn', kind: { type: 'text' } } as F,
    { path: 'titleUr', kind: { type: 'text', dir: 'rtl' } } as F,
    { path: 'rewardPaisa', kind: { type: 'money' } } as F,
    { path: 'minBillPaisa', kind: { type: 'money' } } as F,
    n('validDays', 1, 365),
  ],
  foodSafety: [b('enabled')],
  wifi: [b('enabled'), { path: 'network', kind: { type: 'text' } } as F, { path: 'password', kind: { type: 'text' } } as F],
  security: [n('autoLockMinutes', 0, 240, 'minutes')],
  businessDay: [{ path: 'startsAt', kind: { type: 'time' } } as F, { path: 'timezone', kind: { type: 'zone' } } as F],
} as const satisfies Partial<Record<keyof BranchConfig, readonly F[]>>;
type Group = keyof typeof FORMS;

type Obj = Record<string, unknown>;
const get = (o: unknown, path: string): unknown => path.split('.').reduce<unknown>((v, k) => (v as Obj)?.[k], o);
function set(o: Obj, path: string, value: unknown): Obj {
  const [head, ...rest] = path.split('.');
  return { ...o, [head]: rest.length ? set(o[head] as Obj, rest.join('.'), value) : value };
}

type Settings = Json<StaffOutput<'settings.get'>>;

export function useSettings() {
  return useStaffQuery('settings.get', undefined, { staleTime: 5000 });
}

export function SettingsAdmin() {
  const t = useTranslations('admin.settings');
  const errText = useErrorText();
  const q = useSettings();
  const me = useStaffQuery('me.branch', undefined, { staleTime: 60_000 });
  const preset = useStaffCommand('settings.preset', { invalidate: ['settings.get'] });
  const [open, setOpen] = useState<Group>('ordering');
  if (q.isPending) return <SkeletonList />;
  if (!q.data) return <ErrorNote message={errText(q.error)} onRetry={() => void q.refetch()} />;
  const perms = new Set(me.data?.permissions ?? []);
  const groups = (Object.keys(FORMS) as Group[]).filter((g) => g !== 'billing' || perms.has('settings.tax.edit'));
  return (
    <>
      <PageHeader title={t('title')} hint={t('hint')} />
      <Section title={t('preset')} hint={t('presetHint')} className="mb-5">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {(Object.keys(PRESETS) as PresetKey[]).map((k) => (
            <button key={k} type="button" disabled={preset.isPending} onClick={() => preset.mutate({ preset: k }, { onSuccess: () => toast(t('presetApplied')), onError: (e) => toast(errText(e), 'error') })} className="press rounded-xl border border-line-strong p-3 text-start hover:bg-sunk">
              <span className="block font-bold">{t(`presets.${k}`)}</span>
              <span className="text-sm text-muted">{t(`presetHints.${k}`)}</span>
            </button>
          ))}
        </div>
      </Section>
      <div className="mb-4 flex gap-1 overflow-x-auto rounded-xl bg-sunk p-1" role="tablist" aria-label={t('title')}>
        {groups.map((g) => (
          <button key={g} type="button" role="tab" aria-selected={open === g} onClick={() => setOpen(g)} className={cn('press min-h-10 shrink-0 rounded-lg px-3 text-sm font-semibold', open === g ? 'bg-card shadow-sm' : 'text-muted')}>
            {t(`groups.${g}`)}
          </button>
        ))}
      </div>
      <GroupForm key={`${open}-${q.data.version}`} group={open} settings={q.data} />
      <History settings={q.data} />
    </>
  );
}

function GroupForm({ group, settings }: { group: Group; settings: Settings }) {
  const t = useTranslations('admin.settings');
  const tc = useTranslations('common');
  const errText = useErrorText();
  const router = useRouter();
  const [value, setValue] = useState<Obj>(settings.config[group] as Obj);
  const save = useStaffCommand('settings.save', { invalidate: ['settings.get', 'me.branch'] });
  const reset = useStaffCommand('settings.reset', { invalidate: ['settings.get', 'me.branch'] });
  const [ask, setAsk] = useState(false);
  const dirty = JSON.stringify(value) !== JSON.stringify(settings.config[group]);
  const fail = (e: unknown) => toast(errText(e), 'error');
  const saved = () => {
    toast(tc('saved'));
    // The branch's clock comes with the page, so every screen needs the new one.
    if (group === 'businessDay') router.refresh();
  };
  return (
    <Section
      title={t(`groups.${group}`)}
      action={
        <Button size="sm" variant="ghost" icon={RotateCcw} className="min-h-11" onClick={() => setAsk(true)}>
          {t('reset')}
        </Button>
      }
    >
      <div className="grid gap-x-8 gap-y-3 lg:grid-cols-2">
        {(FORMS[group] as readonly F[]).filter((f) => !f.when || f.when(value as never)).map((f) => (
          <SettingField key={f.path} group={group} f={f} value={get(value, f.path)} onChange={(v) => setValue(set(value, f.path, v))} />
        ))}
      </div>
      <div className="mt-5 flex justify-end">
        <Button disabled={!dirty} busy={save.isPending} onClick={() => save.mutate({ section: group, value }, { onSuccess: saved, onError: fail })}>
          {tc('save')}
        </Button>
      </div>
      <ConfirmDialog
        open={ask}
        onOpenChange={setAsk}
        title={t('resetAsk')}
        confirmLabel={t('reset')}
        busy={reset.isPending}
        onConfirm={async () => {
          await reset.mutateAsync({ section: group }).then(saved, fail);
          setAsk(false);
        }}
      />
    </Section>
  );
}

function SettingField({ group, f, value, onChange }: { group: Group; f: F; value: unknown; onChange: (v: unknown) => void }) {
  const t = useTranslations('admin.settings');
  const { country, currency } = useRegion();
  const symbol = useCurrencyLabel();
  const money = useMoney();
  const brief = useBriefMoney();
  // Examples in the hints are sized for the currency: "100 means a Rs 2,450 bill…", "1 means a £24.50 bill…".
  const { step } = CURRENCIES[currency];
  const words = { currency: symbol, per: moneyText(step), bill: money(step * 24.5) } as never;
  const key = `${group}_${f.path.replaceAll('.', '_')}`;
  const label = t(`f.${key}` as never, words);
  const hint = t.has(`h.${key}` as never) ? t(`h.${key}` as never, words) : undefined;
  const opt = (o: string) => t(`o.${key}.${o}` as never, (f.path === 'rounding' ? { amount: brief(Number(o.split('_')[1] ?? 0) * 100) } : undefined) as never);
  const k = f.kind;
  if (k.type === 'zone') return <ZoneField country={country} label={label} hint={hint} value={String(value)} onChange={onChange} />;
  if (k.type === 'bool') return <Toggle label={label} hint={hint} checked={Boolean(value)} onChange={onChange} />;
  if (k.type === 'money') return <MoneyField label={label} hint={hint} value={(value as number | null) ?? null} onValue={(v) => onChange(v ?? 0)} className="max-w-xs" />;
  if (k.type === 'num') {
    return (
      <Field label={label} hint={hint}>
        {(p) => (
          <span className="flex items-center gap-2">
            <Input {...p} type="number" min={k.min} max={k.max} className="max-w-32 tnum" value={String(value ?? '')} onChange={(e) => onChange(Math.min(k.max, Math.max(0, Math.round(Number(e.target.value)))))} />
            {k.unit ? <span className="text-muted">{t(k.unit)}</span> : null}
          </span>
        )}
      </Field>
    );
  }
  if (k.type === 'pct') {
    return (
      <Field label={label} hint={hint}>
        {(p) => (
          <span className="flex items-center gap-2">
            <Input {...p} type="number" min={0} max={100} step="0.5" className="max-w-32 tnum" value={String(Number(value) / 100)} onChange={(e) => onChange(Math.round(Number(e.target.value) * 100))} />
            <span className="text-muted">{t('percent')}</span>
          </span>
        )}
      </Field>
    );
  }
  if (k.type === 'select') {
    return (
      <Field label={label} hint={hint}>
        {(p) => (
          <Select {...p} value={String(value)} onChange={(e) => onChange(k.numeric ? Number(e.target.value) : e.target.value)}>
            {k.options.map((o) => (
              <option key={o} value={o}>
                {opt(o)}
              </option>
            ))}
          </Select>
        )}
      </Field>
    );
  }
  if (k.type === 'multi') {
    const list = (value as string[]) ?? [];
    return (
      <fieldset>
        <legend className="mb-1 font-semibold">{label}</legend>
        <div className="flex flex-wrap gap-2">
          {k.options.map((o) => {
            const on = list.includes(o);
            return (
              <button key={o} type="button" aria-pressed={on} onClick={() => onChange(on ? list.filter((x) => x !== o) : k.options.filter((x) => list.includes(x) || x === o))} className={cn('press min-h-11 rounded-full border px-3 text-sm font-medium', on ? 'border-brand bg-brand-soft' : 'border-line-strong')}>
                {opt(o)}
              </button>
            );
          })}
        </div>
      </fieldset>
    );
  }
  return <TextField label={label} hint={hint} type={k.type === 'time' ? 'time' : 'text'} dir={k.type === 'text' ? k.dir : undefined} value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} />;
}

function History({ settings }: { settings: Settings }) {
  const dates = useDates();
  const t = useTranslations('admin.settings');
  if (settings.history.length < 2) return null;
  return (
    <details className="mt-5 rounded-2xl border border-line bg-card p-4">
      <summary className="min-h-11 cursor-pointer font-bold">{t('history')}</summary>
      <ul className="mt-2 space-y-1 text-sm text-muted">
        {settings.history.map((h) => (
          <li key={h.version} className="tnum">
            {t('version', { n: h.version })} — {dates.dateTime(h.createdAt)}
          </li>
        ))}
      </ul>
    </details>
  );
}

export function HoursAdmin() {
  const t = useTranslations('admin.hours');
  const errText = useErrorText();
  const q = useSettings();
  if (q.isPending) return <SkeletonList />;
  if (!q.data) return <ErrorNote message={errText(q.error)} onRetry={() => void q.refetch()} />;
  return (
    <>
      <PageHeader title={t('title')} hint={t('hint')} />
      <HoursForm key={q.data.version} settings={q.data} />
    </>
  );
}

type Hours = Partial<Record<(typeof WEEKDAYS)[number], { open: string; close: string }[]>>;

function HoursForm({ settings }: { settings: Settings }) {
  const t = useTranslations('admin.hours');
  const tc = useTranslations('common');
  const errText = useErrorText();
  const [h, setH] = useState<Hours>(settings.config.hours as Hours);
  const save = useStaffCommand('settings.save', { invalidate: ['settings.get'] });
  return (
    <Card className="divide-y divide-line p-4">
      {WEEKDAYS.map((d) => {
        const spans = h[d] ?? [];
        return (
          <div key={d} className="flex flex-wrap items-center gap-3 py-3">
            <span className="w-28 font-semibold">{t(`days.${d}`)}</span>
            {spans.length === 0 ? <span className="text-muted">{t('closed')}</span> : null}
            {spans.map((x, i) => (
              <span key={i} className="flex items-center gap-2">
                <Input type="time" aria-label={`${t(`days.${d}`)} ${t('open')}`} className="w-32" value={x.open} onChange={(e) => setH({ ...h, [d]: spans.map((y, j) => (j === i ? { ...y, open: e.target.value } : y)) })} />
                <Input type="time" aria-label={`${t(`days.${d}`)} ${t('close')}`} className="w-32" value={x.close} onChange={(e) => setH({ ...h, [d]: spans.map((y, j) => (j === i ? { ...y, close: e.target.value } : y)) })} />
                <IconButton label={tc('remove')} icon={X} onClick={() => setH({ ...h, [d]: spans.filter((_, j) => j !== i) })} />
              </span>
            ))}
            <span className="ms-auto flex gap-2">
              {spans.length < 4 ? (
                <Button size="sm" variant="ghost" icon={Plus} className="min-h-11" onClick={() => setH({ ...h, [d]: [...spans, { open: '12:00', close: '23:00' }] })}>
                  {t('add')}
                </Button>
              ) : null}
              {spans.length ? (
                <Button size="sm" variant="ghost" icon={Copy} className="min-h-11" onClick={() => setH(Object.fromEntries(WEEKDAYS.map((w) => [w, spans])) as Hours)}>
                  {t('copyAll')}
                </Button>
              ) : null}
            </span>
          </div>
        );
      })}
      <div className="flex justify-end pt-4">
        <Button busy={save.isPending} onClick={() => save.mutate({ section: 'hours', value: Object.fromEntries(Object.entries(h).filter(([, v]) => v && v.length)) }, { onSuccess: () => toast(tc('saved')), onError: (e) => toast(errText(e), 'error') })}>
          {tc('save')}
        </Button>
      </div>
    </Card>
  );
}
