'use client';

import { BellRing, Mail, Send, Smartphone } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';

import { Button, Card, ErrorNote, Field, PageHeader, Select, SkeletonList, TextField, Toggle } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useErrorText, useStaffCommand, useStaffQuery } from '@/core/client/api';
import { pick } from '@/core/i18n';
import { formatPaisa } from '@/core/money';
import { addDays } from '@/core/time';
import { AlertList } from './alerts';
import { useToday } from './shared';

/** The owner's morning summary (D-71): what it says for any day, where it goes, and when. */
export function Summary() {
  const t = useTranslations('office.summary');
  const locale = useLocale();
  const errText = useErrorText();
  const today = useToday();
  // Empty until the owner picks one: the server answers for the day the morning summary is about.
  const [picked, setDate] = useState<string | null>(null);
  const q = useStaffQuery('office.digest', { date: picked }, { staleTime: 30_000 });
  const date = picked ?? q.data?.digest.date ?? addDays(today, -1);
  const test = useStaffCommand('office.digestTest');
  const money = (p: number) => formatPaisa(Math.round(p / 100) * 100, locale);
  const d = q.data?.digest;
  const change =
    d && d.lastWeekSalesPaisa > 0
      ? Math.round(((d.salesPaisa - d.lastWeekSalesPaisa) / d.lastWeekSalesPaisa) * 100)
      : null;
  return (
    <>
      <PageHeader title={t('title')} hint={t('hint')}>
        <Button
          variant="secondary"
          icon={Send}
          busy={test.isPending}
          onClick={() =>
            test.mutate(
              { date },
              {
                onSuccess: (r) =>
                  toast(
                    r.pushed || r.emailed || r.whatsapp
                      ? t('testSent', { pushed: r.pushed, emailed: r.emailed, whatsapp: r.whatsapp })
                      : t('testNowhere'),
                  ),
                onError: (e) => toast(errText(e), 'error'),
              },
            )
          }
        >
          {t('sendMe')}
        </Button>
      </PageHeader>
      <div className="mb-5 flex flex-wrap items-end gap-3">
        <TextField
          label={t('day')}
          type="date"
          value={date}
          max={today}
          onChange={(e) => e.target.value && setDate(e.target.value)}
          className="w-48"
        />
      </div>
      {q.isPending ? (
        <SkeletonList rows={2} />
      ) : !q.data || !d ? (
        <ErrorNote message={errText(q.error)} onRetry={() => void q.refetch()} />
      ) : (
        <div className="grid gap-5 lg:grid-cols-[3fr_2fr]">
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              <Fact
                label={t('sales')}
                value={money(d.salesPaisa)}
                hint={change === null ? t('noLastWeek') : t(change >= 0 ? 'up' : 'down', { pct: Math.abs(change) })}
              />
              <Fact
                label={t('foodCost')}
                value={d.salesPaisa > 0 ? `${Math.round((d.stockUsedPaisa * 100) / d.salesPaisa)}%` : '—'}
                hint={money(d.stockUsedPaisa)}
              />
              <Fact label={t('spent')} value={money(d.expensesPaisa)} hint={t('spentHint')} />
              <Fact label={t('bills')} value={String(d.bills)} />
              <Fact
                label={t('rating')}
                value={d.rating === null ? '—' : `${d.rating} / 5`}
                hint={d.ratings ? t('ratings', { n: d.ratings }) : undefined}
              />
            </div>
            <Card className="p-4">
              <p className="mb-2 font-semibold">{t('topDishes')}</p>
              {d.topDishes.length ? (
                <ol className="list-inside list-decimal space-y-1">
                  {d.topDishes.map((x) => (
                    <li key={x.name}>
                      {pick(locale, x.name, x.nameUr)} <span className="text-muted tnum">× {x.quantity}</span>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="text-muted">{t('noSales')}</p>
              )}
            </Card>
            <section aria-label={t('toCheck')}>
              <h2 className="mb-2 text-lg font-bold">{t('toCheck')}</h2>
              <AlertList alerts={d.alerts} />
            </section>
          </div>
          <div className="space-y-5">
            <Card className="p-4">
              <p className="mb-3 flex items-center gap-2 font-semibold">
                <Smartphone className="size-5 text-brand-strong" aria-hidden />
                {t('asSent')}
              </p>
              <div className="rounded-2xl bg-sunk p-3">
                <p className="font-semibold">{q.data.text.title}</p>
                <p className="text-sm">{q.data.text.push}</p>
              </div>
              <details className="mt-3">
                <summary className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-medium text-muted">
                  <Mail className="size-4" aria-hidden />
                  {t('emailPreview')}
                </summary>
                <pre className="mt-2 rounded-xl bg-sunk p-3 font-sans text-sm whitespace-pre-wrap">
                  {q.data.text.email}
                </pre>
              </details>
            </Card>
            <Settings channels={q.data.channels} />
          </div>
        </div>
      )}
    </>
  );
}

function Fact({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Card className="p-3">
      <p className="text-sm text-muted">{label}</p>
      <p className="font-display text-xl font-extrabold tnum">{value}</p>
      {hint ? <p className="text-xs text-muted">{hint}</p> : null}
    </Card>
  );
}

/** When and how the summary is sent. Saved as the branch's own setting, with history like every other setting. */
function Settings({ channels }: { channels?: { email: boolean; whatsapp: boolean } }) {
  const t = useTranslations('office.summary');
  const tc = useTranslations('common');
  const errText = useErrorText();
  const q = useStaffQuery('settings.get');
  const save = useStaffCommand('settings.save', { invalidate: ['settings.get'] });
  const me = useStaffQuery('me.branch', undefined, { staleTime: 60_000 });
  const [draft, setDraft] = useState<{
    enabled: boolean;
    hour: number;
    push: boolean;
    email: boolean;
    whatsapp: boolean;
  } | null>(null);
  if (!me.data?.permissions.includes('settings.workflow.edit')) return null;
  if (!q.data) return q.isPending ? <SkeletonList rows={1} /> : <ErrorNote message={errText(q.error)} />;
  const f = draft ?? q.data.config.digest;
  return (
    <Card className="space-y-4 p-4">
      <p className="flex items-center gap-2 font-semibold">
        <BellRing className="size-5 text-brand-strong" aria-hidden />
        {t('settings')}
      </p>
      <Toggle
        label={t('enabled')}
        hint={t('enabledHint')}
        checked={f.enabled}
        onChange={(enabled) => setDraft({ ...f, enabled })}
      />
      <Field label={t('hour')}>
        {(p) => (
          <Select
            {...p}
            value={f.hour}
            onChange={(e) => setDraft({ ...f, hour: Number(e.target.value) })}
            disabled={!f.enabled}
          >
            {Array.from({ length: 24 }, (_, h) => (
              <option key={h} value={h}>
                {`${String(h).padStart(2, '0')}:00`}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Toggle
        label={t('push')}
        hint={t('pushHint')}
        checked={f.push}
        onChange={(push) => setDraft({ ...f, push })}
        disabled={!f.enabled}
      />
      <Toggle
        label={t('email')}
        hint={t('emailHint')}
        checked={f.email}
        onChange={(email) => setDraft({ ...f, email })}
        disabled={!f.enabled}
      />
      <Toggle
        label={t('whatsapp')}
        hint={channels?.whatsapp ? t('whatsappHint') : t('whatsappSetup')}
        checked={f.whatsapp}
        onChange={(whatsapp) => setDraft({ ...f, whatsapp })}
        disabled={!f.enabled}
      />
      <Button
        busy={save.isPending}
        disabled={!draft}
        onClick={() =>
          save.mutate(
            { section: 'digest', value: f },
            { onSuccess: () => (toast(tc('saved')), setDraft(null)), onError: (e) => toast(errText(e), 'error') },
          )
        }
      >
        {tc('save')}
      </Button>
    </Card>
  );
}
