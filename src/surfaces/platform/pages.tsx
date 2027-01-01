'use client';

import { Building2, MonitorPlay, Pencil, Plus, RotateCcw, Timer } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import Link from 'next/link';
import { useState } from 'react';

import { Button, Card, ConfirmDialog, EmptyState, ErrorNote, Field, IconButton, Modal, MoneyField, PageHeader, Pill, Section, Select, SkeletonList, Table, Td, TextField, Toggle, type Tone } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useErrorText, type Json } from '@/core/client/api';
import type { PlatformOutput } from '@/core/client/types';
import { FLAG_KEYS } from '@/core/flags/keys';
import { formatDateTime } from '@/core/i18n/dates';
import { CURRENCY_CODES, currencyLabel, formatPaisa, type CurrencyCode } from '@/core/money';
import { HOME } from '@/core/region';
import { priceIn } from '@/modules/platform/client';
import { Tile } from '../reports/charts';
import { usePlatformCommand, usePlatformQuery } from './api';
import { InviteButton } from './invite';

export const STATUS_TONE: Record<string, Tone> = { trial: 'new', active: 'ready', past_due: 'prep', suspended: 'alert', cancelled: 'done' };
/** Estimate in US dollars, from token counts. */
const usd = (micros: number) => `$${(micros / 1_000_000).toFixed(2)}`;

export function Dashboard() {
  const t = useTranslations('platform.dash');
  const tf = useTranslations('admin.org.flag');
  const errText = useErrorText();
  const q = usePlatformQuery('platform.dashboard', undefined, { refetchInterval: 30_000 });
  if (q.isPending) return <SkeletonList />;
  if (!q.data) return <ErrorNote message={errText(q.error)} onRetry={() => void q.refetch()} />;
  const d = q.data;
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label={t('restaurants')} value={d.restaurants} />
        <Tile label={t('branches')} value={d.branches} />
        <Tile label={t('orders')} value={d.orders24h.toLocaleString('en')} />
        <Tile label={t('dead')} value={d.deadEvents} />
        <Tile label={t('waiting')} value={d.waitingEvents} />
        <Tile label={t('aiMessages')} value={d.aiMessages.toLocaleString('en')} />
        <Tile label={t('aiCost')} value={usd(d.aiCostMicros)} />
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <Section title={t('kills')}>
          {d.kills.length === 0 ? <p className="text-muted">{t('none')}</p> : null}
          <ul className="space-y-2">
            {d.kills.map((k, n) => (
              <li key={n} className="flex items-center gap-3">
                <Pill tone="alert">{tf(k.flagKey.replaceAll('.', '_') as never)}</Pill>
                <span className="text-sm text-muted">{k.reason}</span>
              </li>
            ))}
          </ul>
        </Section>
        <Section title={t('errors')}>
          <p>{d.sentry ? t('sentryOn') : t('sentryOff')}</p>
        </Section>
      </div>
    </div>
  );
}

export function Restaurants() {
  const t = useTranslations('platform.orgs');
  const locale = useLocale();
  const ts = useTranslations('platform.status');
  const tt = useTranslations('platform.trial');
  const tr = useTranslations('staff.region');
  const errText = useErrorText();
  const q = usePlatformQuery('platform.orgs');
  const [text, setText] = useState('');
  const [now] = useState(() => Date.now());
  if (q.isPending) return <SkeletonList />;
  if (!q.data) return <ErrorNote message={errText(q.error)} onRetry={() => void q.refetch()} />;
  const needle = text.trim().toLowerCase();
  const list = q.data.filter((o) => !needle || o.name.toLowerCase().includes(needle) || o.slug.includes(needle));
  return (
    <>
      <PageHeader title={t('name')}>
        <InviteButton />
        <Link href="/platform/trial" className="press inline-flex min-h-11 items-center gap-2 rounded-xl border border-line-strong bg-card px-4 font-semibold">
          <Timer className="size-5" aria-hidden />
          {tt('button')}
        </Link>
        <Link href="/platform/create" className="press inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand px-4 font-semibold text-on-brand">
          <Plus className="size-5" aria-hidden />
          {t('create')}
        </Link>
      </PageHeader>
      <TextField label={t('search')} value={text} onChange={(e) => setText(e.target.value)} className="mb-4 max-w-md" />
      {list.length === 0 ? <EmptyState icon={Building2} title={t('empty')} /> : null}
      {list.length ? (
        <Card className="p-2">
          <Table head={[t('name'), t('country'), t('status'), t('plan'), t('lastOrder'), t('orders7d'), t('health')]}>
            {list.map((o) => {
              const quiet = !o.lastOrderAt || now - Date.parse(o.lastOrderAt) > 3 * 86_400_000;
              const health: [Tone, string] = o.deadEvents > 0 ? ['alert', t('problem')] : quiet ? ['done', t('quiet')] : ['ready', t('healthy')];
              return (
                <tr key={o.id}>
                  <Td>
                    <Link href={`/platform/restaurants/${o.id}`} className="text-base font-bold text-brand-strong underline">
                      {o.name}
                    </Link>
                    <span className="block text-muted" dir="ltr">
                      {o.slug}
                    </span>
                  </Td>
                  <Td>{tr(`country.${o.country}`)}</Td>
                  <Td>
                    <Pill tone={STATUS_TONE[o.status]}>{o.isDemo ? t('demo') : ts(o.status)}</Pill>
                  </Td>
                  <Td>{o.plan}</Td>
                  <Td className="tnum">{o.lastOrderAt ? formatDateTime(o.lastOrderAt, locale, HOME.timeZone) : t('never')}</Td>
                  <Td className="tnum">{o.orders7d.toLocaleString('en')}</Td>
                  <Td>
                    <Pill tone={health[0]}>{health[1]}</Pill>
                  </Td>
                </tr>
              );
            })}
          </Table>
        </Card>
      ) : null}
    </>
  );
}

type Plan = Json<PlatformOutput<'platform.plans'>>[number];
export const LIMIT_KEYS = ['branches', 'tables', 'staff', 'ai_messages_month', 'ai_messages_day'] as const;

export function PlansPage() {
  const t = useTranslations('platform.plans');
  const locale = useLocale();
  const errText = useErrorText();
  const q = usePlatformQuery('platform.plans');
  const [edit, setEdit] = useState<Partial<Plan> | null>(null);
  if (q.isPending) return <SkeletonList />;
  if (!q.data) return <ErrorNote message={errText(q.error)} onRetry={() => void q.refetch()} />;
  return (
    <>
      <PageHeader title={t('title')}>
        <Button icon={Plus} onClick={() => setEdit({})}>
          {t('new')}
        </Button>
      </PageHeader>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {q.data.map((p) => (
          <Card key={p.id} className="p-4">
            <p className="flex items-center justify-between gap-2 text-lg font-bold">
              {p.name}
              <IconButton label={p.name} icon={Pencil} onClick={() => setEdit(p)} />
            </p>
            {CURRENCY_CODES.filter((c) => priceIn(p, c)).map((c) => (
              <p key={c} className="text-muted">
                {priceText(t, p, locale, c)}
              </p>
            ))}
            <p className="mt-2 text-sm text-muted">
              {t('features')}: {Object.values(p.entitlements.flags).filter(Boolean).length}/{FLAG_KEYS.length}
            </p>
          </Card>
        ))}
      </div>
      {edit ? <PlanDialog plan={edit} onClose={() => setEdit(null)} /> : null}
    </>
  );
}

type Fees = { setupFeePaisa: number | null; monthlyFeePaisa: number | null; branchFeePaisa: number | null };
const NO_FEES: Fees = { setupFeePaisa: null, monthlyFeePaisa: null, branchFeePaisa: null };
const isSet = (f: Fees | undefined): f is Fees => Boolean(f) && Object.values(f!).some((v) => v !== null);
const filled = (f: Fees) => ({ setupFeePaisa: f.setupFeePaisa ?? 0, monthlyFeePaisa: f.monthlyFeePaisa ?? 0, branchFeePaisa: f.branchFeePaisa ?? 0 });

function PlanDialog({ plan, onClose }: { plan: Partial<Plan>; onClose: () => void }) {
  const t = useTranslations('platform.plans');
  const tl = useTranslations('platform.org.limits');
  const tf = useTranslations('admin.org.flag');
  const tc = useTranslations('common');
  const errText = useErrorText();
  const [f, setF] = useState({
    code: plan.code ?? '',
    name: plan.name ?? '',
    prices: {
      ...plan.prices,
      PKR: { setupFeePaisa: plan.setupFeePaisa ?? 0, monthlyFeePaisa: plan.monthlyFeePaisa ?? 0, branchFeePaisa: plan.branchFeePaisa ?? 0 },
    } as Partial<Record<CurrencyCode, Fees>>,
    includedBranches: plan.includedBranches ?? 1,
    setupPerBranch: plan.setupPerBranch ?? false,
    active: plan.active ?? true,
    flags: (plan.entitlements?.flags ?? {}) as Record<string, boolean>,
    limits: { branches: 1, tables: 40, staff: 20, ai_messages_month: 2000, ai_messages_day: 200, ...plan.entitlements?.limits },
  });
  const save = usePlatformCommand('platform.savePlan', ['platform.plans']);
  const locale = useLocale();
  const [shown, setShown] = useState<CurrencyCode>('PKR');
  const fees = f.prices[shown] ?? NO_FEES;
  const setFees = (patch: Partial<Fees>) => setF({ ...f, prices: { ...f.prices, [shown]: { ...fees, ...patch } } });
  const currency = currencyLabel(shown, locale, true);
  const abroad = Object.fromEntries(CURRENCY_CODES.filter((c) => c !== 'PKR').flatMap((c) => (isSet(f.prices[c]) ? [[c, filled(f.prices[c])]] : [])));
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={plan.name ?? t('new')}
      className="max-w-2xl"
      footer={
        <Button
          busy={save.isPending}
          disabled={!/^[a-z0-9_-]{2,40}$/.test(f.code) || !f.name.trim()}
          onClick={() => save.mutate({ id: plan.id, code: f.code, name: f.name.trim(), ...filled(f.prices.PKR ?? NO_FEES), prices: abroad, includedBranches: f.includedBranches, setupPerBranch: f.setupPerBranch, active: f.active, entitlements: { flags: f.flags, limits: f.limits } }, { onSuccess: onClose, onError: (e) => toast(errText(e), 'error') })}
        >
          {tc('save')}
        </Button>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label={t('name')} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        <TextField label={t('code')} dir="ltr" value={f.code} disabled={Boolean(plan.id)} onChange={(e) => setF({ ...f, code: e.target.value.toLowerCase() })} />
        <Field label={t('pricesIn')} hint={t('pricesInHint')} className="sm:col-span-2">
          {(p) => (
            <Select {...p} value={shown} onChange={(e) => setShown(e.target.value as CurrencyCode)}>
              {CURRENCY_CODES.map((c) => (
                <option key={c} value={c}>
                  {isSet(f.prices[c]) ? `${c} ✓` : c}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <MoneyField key={`setup-${shown}`} label={t('setup', { currency })} value={fees.setupFeePaisa} onValue={(setupFeePaisa) => setFees({ setupFeePaisa })} />
        <MoneyField key={`monthly-${shown}`} label={t('monthly', { currency })} value={fees.monthlyFeePaisa} onValue={(monthlyFeePaisa) => setFees({ monthlyFeePaisa })} />
        <MoneyField key={`branch-${shown}`} label={t('branchFee', { currency })} hint={t('branchFeeHint')} value={fees.branchFeePaisa} onValue={(branchFeePaisa) => setFees({ branchFeePaisa })} />
        <TextField label={t('includedBranches')} type="number" min={0} max={100} value={f.includedBranches} onChange={(e) => setF({ ...f, includedBranches: Math.max(0, Math.round(Number(e.target.value))) })} />
        <div className="sm:col-span-2">
          <Toggle label={t('setupPerBranch')} checked={f.setupPerBranch} onChange={(setupPerBranch) => setF({ ...f, setupPerBranch })} />
        </div>
        <div className="sm:col-span-2">
          <Toggle label={t('active')} checked={f.active} onChange={(active) => setF({ ...f, active })} />
        </div>
        <fieldset className="sm:col-span-2">
          <legend className="font-bold">{t('features')}</legend>
          <div className="grid gap-x-6 sm:grid-cols-2">
            {FLAG_KEYS.map((k) => (
              <Toggle key={k} label={tf(k.replaceAll('.', '_') as never)} checked={Boolean(f.flags[k])} onChange={(v) => setF({ ...f, flags: { ...f.flags, [k]: v } })} />
            ))}
          </div>
        </fieldset>
        <fieldset className="sm:col-span-2">
          <legend className="mb-2 font-bold">{t('limits')}</legend>
          <div className="grid gap-3 sm:grid-cols-3">
            {LIMIT_KEYS.map((k) => (
              <TextField key={k} label={tl(k)} type="number" min={0} value={f.limits[k]} onChange={(e) => setF({ ...f, limits: { ...f.limits, [k]: Math.max(0, Math.round(Number(e.target.value))) } })} />
            ))}
          </div>
        </fieldset>
      </div>
    </Modal>
  );
}

export function SystemPage() {
  const t = useTranslations('platform.system');
  const locale = useLocale();
  const errText = useErrorText();
  const q = usePlatformQuery('platform.system', undefined, { refetchInterval: 15_000 });
  const retry = usePlatformCommand('platform.retry', ['platform.system', 'platform.dashboard']);
  if (q.isPending) return <SkeletonList />;
  if (!q.data) return <ErrorNote message={errText(q.error)} onRetry={() => void q.refetch()} />;
  const { outbox, ai, limits, payments, provider, supabase } = q.data;
  const fail = { onError: (e: unknown) => toast(errText(e), 'error') };
  return (
    <div className="space-y-5">
      <PageHeader title={t('title')} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {(['pending', 'failed', 'dead'] as const).map((s) => (
          <Tile key={s} label={`${t('outbox')}: ${t(s)}`} value={outbox.counts[s] ?? 0} />
        ))}
        <Tile label={t('provider')} value={provider} />
        <Tile label={t('database')} value={supabase ? t('supabase') : t('local')} />
      </div>
      <Section
        title={t('outbox')}
        action={
          outbox.problems.length ? (
            <Button variant="secondary" icon={RotateCcw} busy={retry.isPending} onClick={() => retry.mutate({ ids: outbox.problems.map((p) => p.id).slice(0, 100) }, fail)}>
              {t('retryAll')}
            </Button>
          ) : null
        }
      >
        {outbox.problems.length === 0 ? <p className="text-s-ready">{t('none')}</p> : null}
        <ul className="divide-y divide-line">
          {outbox.problems.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-3 py-2">
              <Pill tone={p.status === 'dead' ? 'alert' : 'prep'}>{t(p.status as 'dead')}</Pill>
              <code className="text-sm" dir="ltr">
                {p.type}
              </code>
              <span className="min-w-0 flex-1 truncate text-sm text-muted" dir="ltr">
                {p.last_error}
              </span>
              <Button size="sm" variant="secondary" onClick={() => retry.mutate({ ids: [p.id] }, fail)}>
                {t('retry')}
              </Button>
            </li>
          ))}
        </ul>
      </Section>
      <Section title={t('payments')} hint={t('paymentsHint')}>
        {payments.length === 0 ? <p className="text-s-ready">{t('none')}</p> : null}
        <ul className="divide-y divide-line">
          {payments.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-3 py-2">
              <Pill tone="alert">{p.providerKey}</Pill>
              <span className="min-w-0 flex-1" dir="ltr">
                {p.result}
              </span>
              <span className="text-sm text-muted">{formatDateTime(p.createdAt, locale, HOME.timeZone)}</span>
            </li>
          ))}
        </ul>
      </Section>
      <div className="grid gap-5 lg:grid-cols-2">
        <Section title={t('ai')}>
          <ul className="divide-y divide-line">
            {ai.map((a) => (
              <li key={a.name} className="flex justify-between gap-3 py-1.5">
                <span>{a.name}</span>
                <span className="tnum">
                  {t('questions', { n: a.messages })} <span className="text-muted">{usd(a.costMicros)}</span>
                </span>
              </li>
            ))}
          </ul>
        </Section>
        <Section title={t('limits')}>
          <ul className="divide-y divide-line">
            {limits.map((l) => (
              <li key={l.name} className="flex justify-between gap-3 py-1.5">
                <code className="text-sm" dir="ltr">
                  {l.name}
                </code>
                <span className="tnum">{t('limitLine', { n: l.subjects, peak: l.peak })}</span>
              </li>
            ))}
          </ul>
        </Section>
      </div>
    </div>
  );
}

export function DemoPage() {
  const t = useTranslations('platform.demo');
  const errText = useErrorText();
  const [ask, setAsk] = useState(false);
  const reset = usePlatformCommand('platform.resetDemo', ['platform.orgs']);
  return (
    <>
      <PageHeader title={t('title')} hint={t('hint')} />
      <div className="flex flex-wrap gap-3">
        <a href="/demo" className="press inline-flex min-h-14 items-center gap-2 rounded-xl bg-brand px-5 text-lg font-semibold text-on-brand">
          <MonitorPlay className="size-5" aria-hidden />
          {t('open')}
        </a>
        <Button size="lg" variant="secondary" icon={RotateCcw} busy={reset.isPending} onClick={() => setAsk(true)}>
          {t('reset')}
        </Button>
      </div>
      <ConfirmDialog
        open={ask}
        onOpenChange={setAsk}
        title={t('resetAsk')}
        body={t('hint')}
        confirmLabel={t('reset')}
        danger
        busy={reset.isPending}
        onConfirm={async () => {
          await reset.mutateAsync(undefined as never).then(
            () => toast(t('resetDone')),
            (e) => toast(errText(e), 'error'),
          );
          setAsk(false);
        }}
      />
    </>
  );
}

/** "Rs 9,999 a month + Rs 3,999 per extra branch", "£69 per branch a month" (D-81, D-89); says so when the plan has no price in that currency. */
export function priceText(t: (key: string, values?: Record<string, string | number>) => string, plan: Parameters<typeof priceIn>[0], locale: string, currency: CurrencyCode): string {
  const p = priceIn(plan, currency);
  if (!p) return t('onRequest');
  const money = (paisa: number) => formatPaisa(paisa, locale, currency, true);
  const monthly =
    p.branchFeePaisa && !p.monthlyFeePaisa
      ? t('perBranchMonth', { amount: money(p.branchFeePaisa) })
      : p.branchFeePaisa
        ? t('perMonthPlusBranch', { amount: money(p.monthlyFeePaisa), branch: money(p.branchFeePaisa), n: p.includedBranches })
        : t('perMonth', { amount: money(p.monthlyFeePaisa) });
  if (!p.setupFeePaisa) return monthly;
  return `${monthly} · ${t(p.setupPerBranch ? 'setupEachBranch' : 'setupOnce', { amount: money(p.setupFeePaisa) })}`;
}
