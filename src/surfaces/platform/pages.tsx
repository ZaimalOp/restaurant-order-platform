'use client';

import { Building2, MonitorPlay, Pencil, Plus, RotateCcw, Timer } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import Link from 'next/link';
import { useState } from 'react';

import { Button, Card, ConfirmDialog, EmptyState, ErrorNote, IconButton, Modal, MoneyField, PageHeader, Pill, Section, SkeletonList, Table, Td, TextField, Toggle, type Tone } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useErrorText, type Json } from '@/core/client/api';
import type { PlatformOutput } from '@/core/client/types';
import { FLAG_KEYS } from '@/core/flags/keys';
import { formatDateTime } from '@/core/i18n/dates';
import { formatPaisa } from '@/core/money';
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
          <Table head={[t('name'), t('status'), t('plan'), t('lastOrder'), t('orders7d'), t('health')]}>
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
                  <Td>
                    <Pill tone={STATUS_TONE[o.status]}>{o.isDemo ? t('demo') : ts(o.status)}</Pill>
                  </Td>
                  <Td>{o.plan}</Td>
                  <Td className="tnum">{o.lastOrderAt ? formatDateTime(o.lastOrderAt, locale) : t('never')}</Td>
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
            <p className="text-muted">{priceText(t, p, locale)}</p>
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

function PlanDialog({ plan, onClose }: { plan: Partial<Plan>; onClose: () => void }) {
  const t = useTranslations('platform.plans');
  const tl = useTranslations('platform.org.limits');
  const tf = useTranslations('admin.org.flag');
  const tc = useTranslations('common');
  const errText = useErrorText();
  const [f, setF] = useState({
    code: plan.code ?? '',
    name: plan.name ?? '',
    setupFeePaisa: (plan.setupFeePaisa ?? 0) as number | null,
    monthlyFeePaisa: (plan.monthlyFeePaisa ?? 0) as number | null,
    branchFeePaisa: (plan.branchFeePaisa ?? 0) as number | null,
    includedBranches: plan.includedBranches ?? 1,
    setupPerBranch: plan.setupPerBranch ?? false,
    active: plan.active ?? true,
    flags: (plan.entitlements?.flags ?? {}) as Record<string, boolean>,
    limits: { branches: 1, tables: 40, staff: 20, ai_messages_month: 2000, ai_messages_day: 200, ...plan.entitlements?.limits },
  });
  const save = usePlatformCommand('platform.savePlan', ['platform.plans']);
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
          onClick={() => save.mutate({ id: plan.id, code: f.code, name: f.name.trim(), setupFeePaisa: f.setupFeePaisa ?? 0, monthlyFeePaisa: f.monthlyFeePaisa ?? 0, branchFeePaisa: f.branchFeePaisa ?? 0, includedBranches: f.includedBranches, setupPerBranch: f.setupPerBranch, active: f.active, entitlements: { flags: f.flags, limits: f.limits } }, { onSuccess: onClose, onError: (e) => toast(errText(e), 'error') })}
        >
          {tc('save')}
        </Button>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label={t('name')} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        <TextField label={t('code')} dir="ltr" value={f.code} disabled={Boolean(plan.id)} onChange={(e) => setF({ ...f, code: e.target.value.toLowerCase() })} />
        <MoneyField label={t('setup')} value={f.setupFeePaisa} onValue={(v) => setF({ ...f, setupFeePaisa: v })} />
        <MoneyField label={t('monthly')} value={f.monthlyFeePaisa} onValue={(v) => setF({ ...f, monthlyFeePaisa: v })} />
        <MoneyField label={t('branchFee')} hint={t('branchFeeHint')} value={f.branchFeePaisa} onValue={(v) => setF({ ...f, branchFeePaisa: v })} />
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
              <span className="text-sm text-muted">{formatDateTime(p.createdAt, locale)}</span>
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

/** "Rs 9,999 a month + Rs 3,999 per extra branch", "Rs 6,999 per branch a month" (D-81). */
export function priceText(
  t: (key: string, values?: Record<string, string | number>) => string,
  p: { monthlyFeePaisa: number; branchFeePaisa?: number; includedBranches?: number; setupFeePaisa?: number; setupPerBranch?: boolean },
  locale: string,
): string {
  const branch = p.branchFeePaisa ?? 0;
  const monthly =
    branch && !p.monthlyFeePaisa
      ? t('perBranchMonth', { amount: formatPaisa(branch, locale) })
      : branch
        ? t('perMonthPlusBranch', { amount: formatPaisa(p.monthlyFeePaisa, locale), branch: formatPaisa(branch, locale), n: p.includedBranches ?? 1 })
        : t('perMonth', { amount: formatPaisa(p.monthlyFeePaisa, locale) });
  if (!p.setupFeePaisa) return monthly;
  return `${monthly} · ${t(p.setupPerBranch ? 'setupEachBranch' : 'setupOnce', { amount: formatPaisa(p.setupFeePaisa, locale) })}`;
}
