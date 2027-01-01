'use client';

import { Download, ExternalLink, LifeBuoy, Plus, Trash2 } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { Button, ConfirmDialog, ErrorNote, Field, Modal, MoneyField, PageHeader, Pill, Section, Select, SkeletonList, Textarea, TextField, Toggle } from '@/components/ui';
import { PlaceFields, type Place } from '@/components/region-fields';
import { toast } from '@/components/ui/toast';
import { useErrorText, type Json } from '@/core/client/api';
import type { PlatformOutput } from '@/core/client/types';
import { FLAG_KEYS, type FlagKey } from '@/core/flags/keys';
import { formatDate, formatTime } from '@/core/i18n/dates';
import { currencyLabel, formatPaisa } from '@/core/money';
import { HOME, mainTimeZone } from '@/core/region';
import { localParts } from '@/core/time';
import { Tile } from '../reports/charts';
import { usePlatformCommand, usePlatformQuery } from './api';
import { LIMIT_KEYS, priceText, STATUS_TONE } from './pages';

type Detail = Json<PlatformOutput<'platform.org'>>;
const CHANGED = ['platform.org' as const, 'platform.orgs' as const, 'platform.dashboard' as const];

export function RestaurantDetail({ orgId }: { orgId: string }) {
  const t = useTranslations('platform.org');
  const ts = useTranslations('platform.status');
  const errText = useErrorText();
  const q = usePlatformQuery('platform.org', { orgId });
  if (q.isPending) return <SkeletonList />;
  if (!q.data) return <ErrorNote message={errText(q.error)} onRetry={() => void q.refetch()} />;
  const d = q.data;
  return (
    <>
      <PageHeader title={d.org.name} hint={d.org.slug}>
        <Pill tone={STATUS_TONE[d.org.status]}>{ts(d.org.status)}</Pill>
      </PageHeader>
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label={t('branches')} value={d.health?.branches ?? 0} />
        <Tile label={t('tables')} value={d.health?.tables ?? 0} />
        <Tile label={t('staff')} value={d.health?.staff ?? 0} />
        <Tile label={t('ai')} value={d.ai.messages30d.toLocaleString('en')} hint={t('aiLimit', { n: d.ai.monthLimit })} />
      </div>
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <div className="space-y-5">
          <Section title={t('branches')}>
            <ul className="divide-y divide-line">
              {d.branches.map((b) => (
                <li key={b.id} className="flex items-center gap-3 py-2">
                  <span className="flex-1 font-semibold">{b.name}</span>
                  {b.hasMenu ? null : <span className="text-sm text-s-prep">{t('noMenu')}</span>}
                </li>
              ))}
            </ul>
          </Section>
          <Country key={`${d.org.country}-${d.region.timeZone}`} d={d} />
          <Switches d={d} />
          <Support d={d} />
          <Status d={d} />
        </div>
        <div className="space-y-5">
          <Subscription key={d.subscription?.currentPeriodEnd ?? 'none'} d={d} />
          <Overrides key={JSON.stringify(d.subscription?.overrides)} d={d} />
          {d.org.isDemo ? null : <Danger d={d} />}
        </div>
      </div>
    </>
  );
}

/** Its country, currency and first time zone: can be corrected until the first order (D-89). */
function Country({ d }: { d: Detail }) {
  const t = useTranslations('platform.org');
  const tr = useTranslations('staff.region');
  const tc = useTranslations('common');
  const errText = useErrorText();
  const save = usePlatformCommand('platform.country', CHANGED);
  const now: Place = { country: d.org.country, timeZone: d.region.timeZone ?? mainTimeZone(d.org.country) };
  const [place, setPlace] = useState(now);
  const same = place.country === now.country && place.timeZone === now.timeZone;
  if (d.region.locked) {
    return (
      <Section title={t('region')} hint={d.org.isDemo ? t('regionDemo') : t('regionLocked', { currency: d.org.currency })}>
        <p className="font-semibold">
          {tr(`country.${d.org.country}`)} <span className="font-normal text-muted">{d.org.currency}</span>
        </p>
      </Section>
    );
  }
  return (
    <Section title={t('region')} hint={t('regionHint')}>
      <div className="space-y-4">
        <PlaceFields value={place} onChange={setPlace} />
        <Button variant="secondary" disabled={same} busy={save.isPending} onClick={() => save.mutate({ orgId: d.org.id, ...place }, { onSuccess: () => toast(tc('saved')), onError: (e) => toast(errText(e), 'error') })}>
          {tc('save')}
        </Button>
      </div>
    </Section>
  );
}

function Switches({ d }: { d: Detail }) {
  const t = useTranslations('platform.org');
  const errText = useErrorText();
  const kill = usePlatformCommand('platform.kill', CHANGED);
  const [ask, setAsk] = useState<{ key: FlagKey; on: boolean; label: string } | null>(null);
  const rows: { key: FlagKey; label: string }[] = [
    { key: 'ordering.qr', label: t('pauseOrders') },
    { key: 'ai.assistant', label: t('stopAi') },
    { key: 'payments.provider', label: t('stopProvider') },
  ];
  return (
    <Section title={t('switches')} hint={t('switchesHint')}>
      {rows.map((r) => (
        <Toggle key={r.key} label={r.label} checked={d.kills.includes(r.key)} onChange={(on) => setAsk({ ...r, on })} />
      ))}
      <ConfirmDialog
        open={ask !== null}
        onOpenChange={(o) => !o && setAsk(null)}
        title={ask?.label ?? ''}
        confirmLabel={ask?.label ?? ''}
        danger={ask?.on}
        busy={kill.isPending}
        reason={{ label: t('reason'), required: true }}
        onConfirm={async (reason) => {
          await kill.mutateAsync({ orgId: d.org.id, flagKey: ask!.key, on: ask!.on, reason: reason.padEnd(5, '.') }).catch((e) => toast(errText(e), 'error'));
          setAsk(null);
        }}
      />
    </Section>
  );
}

function Support({ d }: { d: Detail }) {
  const t = useTranslations('platform.org');
  const locale = useLocale();
  const errText = useErrorText();
  const start = usePlatformCommand('platform.support', CHANGED);
  const end = usePlatformCommand('platform.endSupport', CHANGED);
  const [ask, setAsk] = useState(false);
  return (
    <Section title={t('support')} hint={t('supportHint')}>
      {d.support ? (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm text-muted">{t('supportUntil', { time: formatTime(d.support.expiresAt, locale, HOME.timeZone) })}</p>
          <a href={`/app/${d.org.slug}/admin`} className="press inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand px-4 font-semibold text-on-brand">
            <ExternalLink className="size-5" aria-hidden />
            {t('openSupport')}
          </a>
          <Button variant="secondary" busy={end.isPending} onClick={() => end.mutate({ orgId: d.org.id }, { onError: (e) => toast(errText(e), 'error') })}>
            {t('endSupport')}
          </Button>
        </div>
      ) : (
        <Button variant="secondary" icon={LifeBuoy} onClick={() => setAsk(true)}>
          {t('startSupport')}
        </Button>
      )}
      <ConfirmDialog
        open={ask}
        onOpenChange={setAsk}
        title={t('startSupport')}
        body={t('supportHint')}
        confirmLabel={t('startSupport')}
        busy={start.isPending}
        reason={{ label: t('reason'), required: true }}
        onConfirm={async (reason) => {
          await start.mutateAsync({ orgId: d.org.id, reason: reason.padEnd(5, '.') }).catch((e) => toast(errText(e), 'error'));
          setAsk(false);
        }}
      />
    </Section>
  );
}

function Status({ d }: { d: Detail }) {
  const t = useTranslations('platform.org');
  const ts = useTranslations('platform.status');
  const errText = useErrorText();
  const set = usePlatformCommand('platform.status', CHANGED);
  const [next, setNext] = useState(d.org.status);
  const [ask, setAsk] = useState(false);
  return (
    <Section title={t('status')} hint={t('statusHint')}>
      <div className="flex flex-wrap items-end gap-3">
        <Select aria-label={t('status')} value={next} onChange={(e) => setNext(e.target.value as typeof next)} className="w-auto">
          {(['trial', 'active', 'past_due', 'suspended', 'cancelled'] as const).map((s) => (
            <option key={s} value={s}>
              {ts(s)}
            </option>
          ))}
        </Select>
        <Button variant="secondary" disabled={next === d.org.status} onClick={() => setAsk(true)}>
          {t('setStatus')}
        </Button>
      </div>
      <ConfirmDialog
        open={ask}
        onOpenChange={setAsk}
        title={`${t('setStatus')}: ${ts(next)}`}
        body={t('statusHint')}
        confirmLabel={t('setStatus')}
        danger={next === 'suspended' || next === 'cancelled'}
        busy={set.isPending}
        reason={{ label: t('reason'), required: true }}
        onConfirm={async (reason) => {
          await set.mutateAsync({ orgId: d.org.id, status: next, reason: reason.padEnd(5, '.') }).catch((e) => toast(errText(e), 'error'));
          setAsk(false);
        }}
      />
    </Section>
  );
}

function Subscription({ d }: { d: Detail }) {
  const t = useTranslations('platform.org');
  const tp = useTranslations('platform.plans');
  const tc = useTranslations('common');
  const locale = useLocale();
  const errText = useErrorText();
  const plans = usePlatformQuery('platform.plans');
  const save = usePlatformCommand('platform.subscription', CHANGED);
  const [f, setF] = useState({ planId: d.subscription?.planId ?? '', periodEnd: d.subscription?.currentPeriodEnd?.slice(0, 10) ?? '', notes: d.subscription?.notes ?? '' });
  const [paying, setPaying] = useState(false);
  if (!d.subscription) return null;
  return (
    <Section
      title={t('subscription')}
      action={
        <Button variant="secondary" icon={Plus} onClick={() => setPaying(true)}>
          {t('recordPayment')}
        </Button>
      }
    >
      <div className="space-y-4">
        <Field label={t('plan')}>
          {(p) => (
            <Select {...p} value={f.planId} onChange={(e) => setF({ ...f, planId: e.target.value })}>
              {plans.data?.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name} ({priceText(tp, x, locale, d.org.currency)})
                </option>
              ))}
            </Select>
          )}
        </Field>
        {d.subscription.price ? null : <p className="text-sm text-s-prep">{t('noPrice', { currency: d.org.currency })}</p>}
        <TextField label={t('periodEnd')} type="date" value={f.periodEnd} onChange={(e) => setF({ ...f, periodEnd: e.target.value })} />
        <Field label={t('notes')}>{(p) => <Textarea {...p} value={f.notes} maxLength={1000} onChange={(e) => setF({ ...f, notes: e.target.value })} />}</Field>
        <Button busy={save.isPending} onClick={() => save.mutate({ orgId: d.org.id, planId: f.planId || undefined, currentPeriodEnd: f.periodEnd || null, notes: f.notes.trim() || null }, { onSuccess: () => toast(tc('saved')), onError: (e) => toast(errText(e), 'error') })}>
          {tc('save')}
        </Button>
        <ul className="divide-y divide-line">
          {d.subscription.payments.map((p) => (
            <li key={p.id} className="flex justify-between gap-3 py-1.5">
              <span>
                {t(`kinds.${p.kind}`)}{' '}
                <span className="text-sm text-muted">
                  <bdi>{formatDate(p.receivedAt, locale, HOME.timeZone)}</bdi> <bdi>{p.reference}</bdi>
                </span>
              </span>
              <span className="tnum">{formatPaisa(p.amountPaisa, locale, p.currency, true)}</span>
            </li>
          ))}
        </ul>
      </div>
      {paying ? <PaymentDialog d={d} onClose={() => setPaying(false)} /> : null}
    </Section>
  );
}

function PaymentDialog({ d, onClose }: { d: Detail; onClose: () => void }) {
  const t = useTranslations('platform.org');
  const tc = useTranslations('common');
  const locale = useLocale();
  const errText = useErrorText();
  const price = d.subscription?.price ?? null;
  const [f, setF] = useState({ kind: 'monthly' as 'setup' | 'monthly' | 'other', amount: (price?.monthlyFeePaisa ?? null) as number | null, method: 'Bank transfer', reference: '', receivedAt: localParts(new Date(), HOME.timeZone).date });
  const record = usePlatformCommand('platform.payment', CHANGED);
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={t('recordPayment')}
      footer={
        <Button busy={record.isPending} disabled={!f.amount || f.method.trim().length < 2} onClick={() => record.mutate({ orgId: d.org.id, kind: f.kind, amountPaisa: f.amount ?? 0, method: f.method.trim(), reference: f.reference.trim() || null, receivedAt: f.receivedAt }, { onSuccess: onClose, onError: (e) => toast(errText(e), 'error') })}>
          {tc('save')}
        </Button>
      }
    >
      <div className="space-y-4">
        <Field label={t('kind')}>
          {(p) => (
            <Select {...p} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as typeof f.kind, amount: e.target.value === 'setup' ? (price?.setupFeePaisa ?? null) : e.target.value === 'monthly' ? (price?.monthlyFeePaisa ?? null) : null })}>
              {(['setup', 'monthly', 'other'] as const).map((k) => (
                <option key={k} value={k}>
                  {t(`kinds.${k}`)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <MoneyField label={t('amount', { currency: currencyLabel(d.org.currency, locale, true) })} value={f.amount} onValue={(amount) => setF({ ...f, amount })} />
        <TextField label={t('method')} value={f.method} maxLength={40} onChange={(e) => setF({ ...f, method: e.target.value })} />
        <TextField label={t('reference')} value={f.reference} maxLength={80} onChange={(e) => setF({ ...f, reference: e.target.value })} />
        <TextField label={t('receivedAt')} type="date" value={f.receivedAt} onChange={(e) => setF({ ...f, receivedAt: e.target.value })} />
      </div>
    </Modal>
  );
}

function Overrides({ d }: { d: Detail }) {
  const t = useTranslations('platform.org');
  const tf = useTranslations('admin.org.flag');
  const tc = useTranslations('common');
  const errText = useErrorText();
  const save = usePlatformCommand('platform.subscription', CHANGED);
  const [flags, setFlags] = useState<Record<string, boolean>>((d.subscription?.overrides.flags ?? {}) as Record<string, boolean>);
  const [limits, setLimits] = useState<Record<string, string>>(Object.fromEntries(LIMIT_KEYS.map((k) => [k, String((d.subscription?.overrides.limits as Record<string, number> | undefined)?.[k] ?? '')])));
  return (
    <details className="rounded-2xl border border-line bg-card p-4">
      <summary className="min-h-11 cursor-pointer text-lg font-bold">{t('overrides')}</summary>
      <p className="mb-3 text-sm text-muted">{t('overridesHint')}</p>
      <div className="space-y-2">
        {FLAG_KEYS.map((k) => (
          <div key={k} className="flex items-center justify-between gap-3">
            <span className="font-medium">{tf(k.replaceAll('.', '_') as never)}</span>
            <Select
              aria-label={tf(k.replaceAll('.', '_') as never)}
              className="w-auto"
              value={flags[k] === undefined ? '' : flags[k] ? 'on' : 'off'}
              onChange={(e) => {
                const next = { ...flags };
                if (e.target.value === '') delete next[k];
                else next[k] = e.target.value === 'on';
                setFlags(next);
              }}
            >
              <option value="">{t('asPlan')}</option>
              <option value="on">{t('forceOn')}</option>
              <option value="off">{t('forceOff')}</option>
            </Select>
          </div>
        ))}
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {LIMIT_KEYS.map((k) => (
          <TextField key={k} label={t(`limits.${k}`)} inputMode="numeric" value={limits[k]} placeholder={String(d.entitlements.limits[k])} onChange={(e) => setLimits({ ...limits, [k]: e.target.value.replace(/\D/g, '') })} />
        ))}
      </div>
      <Button
        className="mt-4"
        busy={save.isPending}
        onClick={() =>
          save.mutate(
            { orgId: d.org.id, overrides: { flags: flags as never, limits: Object.fromEntries(LIMIT_KEYS.filter((k) => limits[k] !== '').map((k) => [k, Number(limits[k])])) as never } },
            { onSuccess: () => toast(tc('saved')), onError: (e) => toast(errText(e), 'error') },
          )
        }
      >
        {tc('save')}
      </Button>
    </details>
  );
}

function Danger({ d }: { d: Detail }) {
  const router = useRouter();
  const t = useTranslations('platform.org');
  const errText = useErrorText();
  const del = usePlatformCommand('platform.deleteOrg', ['platform.orgs']);
  const [code, setCode] = useState('');
  return (
    <Section title={t('danger')} className="border-s-alert">
      <div className="space-y-5">
        <div>
          <a href={`/api/platform/export/${d.org.id}`} className="press inline-flex min-h-11 items-center gap-2 rounded-xl border border-line-strong px-4 font-semibold hover:bg-sunk">
            <Download className="size-5" aria-hidden />
            {t('export')}
          </a>
          <p className="mt-1 text-sm text-muted">{t('exportHint')}</p>
        </div>
        {d.org.status === 'cancelled' ? (
          <div className="space-y-2">
            <TextField label={t('delete')} hint={t('deleteHint', { code: d.org.slug })} dir="ltr" value={code} onChange={(e) => setCode(e.target.value)} />
            <Button
              variant="danger"
              icon={Trash2}
              disabled={code !== d.org.slug}
              busy={del.isPending}
              onClick={() =>
                del.mutate(
                  { orgId: d.org.id, confirm: code },
                  {
                    onSuccess: () => {
                      toast(t('deleted'));
                      router.push('/platform/restaurants');
                    },
                    onError: (e) => toast(errText(e), 'error'),
                  },
                )
              }
            >
              {t('delete')}
            </Button>
          </div>
        ) : null}
      </div>
    </Section>
  );
}
