'use client';

import { BarChart3, Copy, Download } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';

import { Button, EmptyState, ErrorNote, PageHeader, Segmented, SkeletonList, Table, Td, TextField } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { callApi, useErrorText, useStaffApi, useStaffQuery, type Json } from '@/core/client/api';
import type { StaffOutput } from '@/core/client/types';
import { pick } from '@/core/i18n';
import { formatDateTime, formatDay } from '@/core/i18n/dates';
import { formatPaisa } from '@/core/money';
import { addDays } from '@/core/time';
import { StaffShell } from '../staff/shell';
import { Bars, Columns, Heat, Panel, SplitBar, TableToggle, Tile } from './charts';

type Report = Json<StaffOutput<'reports.range'>>;

/** Averages are shown in whole rupees. */
const whole = (p: number) => Math.round(p / 100) * 100;

export function ReportsScreen() {
  return (
    <StaffShell screen="reports" need="analytics.view">
      <div className="mx-auto w-full max-w-7xl p-4 pb-16">
        <Today />
        <Range />
      </div>
    </StaffShell>
  );
}

function useDuration() {
  const t = useTranslations('analytics');
  return (s: number | null) => {
    if (s === null) return null;
    if (s < 60) return t('seconds', { s });
    if (s < 600 && s % 60) return t('minSec', { m: Math.floor(s / 60), s: s % 60 });
    return t('minutes', { m: Math.round(s / 60) });
  };
}

function Today() {
  const t = useTranslations('analytics');
  const locale = useLocale();
  const duration = useDuration();
  const errText = useErrorText();
  const q = useStaffQuery('reports.today', undefined, { refetchInterval: 20_000 });
  if (q.isPending) return <SkeletonList rows={1} />;
  if (!q.data) return <ErrorNote message={errText(q.error)} onRetry={() => void q.refetch()} />;
  const d = q.data;
  const few = t('notEnough');
  return (
    <section className="mb-8" aria-label={t('today')}>
      <PageHeader title={t('today')} hint={t('todayHint', { date: formatDay(d.date, locale) })} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Tile label={t('orders')} value={d.orders} def={t('def.orders')} />
        <Tile label={t('sales')} value={formatPaisa(d.grossPaisa, locale)} def={t('def.sales')} />
        <Tile label={t('aov')} value={d.aovPaisa === null ? few : formatPaisa(whole(d.aovPaisa), locale)} def={t('def.aov')} />
        <Tile label={t('openTables')} value={d.openTables} def={t('def.openTables')} />
        <Tile label={t('openBills')} value={d.openBills} def={t('def.openBills')} />
        <Tile label={t('prep')} value={duration(d.medianPrepSeconds) ?? few} def={t('def.prep')} />
        <Tile label={t('response')} value={duration(d.medianResponseSeconds) ?? few} def={t('def.response')} />
        <Tile label={t('overdue')} value={d.overdueTickets} def={t('def.overdue')} />
      </div>
    </section>
  );
}

type Preset = '7' | '30' | '90' | 'custom';

function Range() {
  const t = useTranslations('analytics');
  const errText = useErrorText();
  const api = useStaffApi();
  const me = useStaffQuery('me.branch', undefined, { staleTime: 60_000 });
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: me.data?.branch.timezone ?? 'Asia/Karachi' }).format(new Date());
  const [preset, setPreset] = useState<Preset>('30');
  const [custom, setCustom] = useState({ from: addDays(today, -13), to: today });
  const range = preset === 'custom' ? custom : { from: addDays(today, 1 - Number(preset)), to: today };
  const q = useStaffQuery('reports.range', range, { enabled: range.from <= range.to, staleTime: 60_000 });
  const exportable = me.data?.permissions.includes('analytics.export');

  async function csv(kind: 'days' | 'items') {
    try {
      const r = await callApi<{ csv: string }>(api.transport, 'reports.export', 'query', { kind, ...range });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([r.csv], { type: 'text/csv;charset=utf-8' }));
      a.download = `${kind}-${range.from}-${range.to}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    } catch (e) {
      toast(errText(e), 'error');
    }
  }

  return (
    <section aria-label={t('title')}>
      <PageHeader title={t('title')}>
        {exportable ? (
          <>
            <Button variant="secondary" icon={Download} onClick={() => void csv('days')}>
              {t('exportDays')}
            </Button>
            <Button variant="secondary" icon={Download} onClick={() => void csv('items')}>
              {t('exportItems')}
            </Button>
          </>
        ) : null}
      </PageHeader>
      <div className="mb-5 flex flex-wrap items-end gap-3">
        <Segmented
          label={t('range')}
          value={preset}
          onChange={setPreset}
          className="w-full max-w-md"
          options={[
            { value: '7', label: t('last7') },
            { value: '30', label: t('last30') },
            { value: '90', label: t('last90') },
            { value: 'custom', label: t('custom') },
          ]}
        />
        {preset === 'custom' ? (
          <>
            <TextField label={t('from')} type="date" max={custom.to} value={custom.from} onChange={(e) => e.target.value && setCustom({ ...custom, from: e.target.value })} />
            <TextField label={t('to')} type="date" min={custom.from} max={today} value={custom.to} onChange={(e) => e.target.value && setCustom({ ...custom, to: e.target.value })} />
          </>
        ) : null}
      </div>
      {q.isPending ? <SkeletonList rows={3} className="h-40" /> : null}
      {q.isError && !q.data ? <ErrorNote message={errText(q.error)} onRetry={() => void q.refetch()} /> : null}
      {q.data ? q.data.totals.orders === 0 ? <EmptyState icon={BarChart3} title={t('none')} hint={t('noneHint')} /> : <Body r={q.data} /> : null}
      {q.data && q.data.totals.orders > 0 ? <InsightsBlock range={range} r={q.data} /> : null}
    </section>
  );
}

function Body({ r }: { r: Report }) {
  const t = useTranslations('analytics');
  const tc = useTranslations('common');
  const locale = useLocale();
  const duration = useDuration();
  const money = (p: number) => formatPaisa(p, locale);
  const compact = (p: number) => {
    const rs = p / 100;
    return rs >= 1_000_000 ? `${+(rs / 1_000_000).toFixed(1)}M` : rs >= 1000 ? `${+(rs / 1000).toFixed(1)}K` : String(Math.round(rs));
  };
  const few = t('notEnough');
  const minHint = t('minSample', { n: r.minSample });
  const day = (d: string) => new Intl.DateTimeFormat(locale === 'ur' ? 'ur-PK-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${d}T00:00:00Z`));
  const hour = (h: number) => `${String(h).padStart(2, '0')}:00`;
  const catTotal = r.categories.reduce((s, c) => s + c.revenuePaisa, 0) || 1;
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label={t('sales')} value={money(r.totals.grossPaisa)} def={t('def.sales')} />
        <Tile label={t('net')} value={money(r.totals.netPaisa)} def={t('def.net')} hint={`${t('discounts')}: ${money(r.totals.discountPaisa)}`} />
        <Tile label={t('orders')} value={r.totals.orders.toLocaleString('en')} def={t('def.orders')} hint={`${t('cancelled')}: ${r.totals.cancellations}`} />
        <Tile label={t('aov')} value={r.totals.aovPaisa === null ? few : money(whole(r.totals.aovPaisa))} def={t('def.aov')} />
      </div>

      <Panel title={t('salesByDay')}>
        <Columns label={t('salesByDay')} format={compact} data={r.days.map((d) => ({ key: d.date, value: d.grossPaisa, tick: day(d.date), tip: t('dayTip', { date: day(d.date), sales: money(d.grossPaisa), n: d.orders }) }))} />
        <TableToggle head={[t('date'), t('orders'), t('sales')]} rows={r.days.map((d) => [formatDay(d.date, locale), d.orders, money(d.grossPaisa)])} />
      </Panel>

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title={t('qrShare')} def={t('def.qrShare')}>
          <SplitBar
            parts={[
              { label: t('qr'), value: r.totals.qrOrders, cls: 'bg-viz-1' },
              { label: t('staff'), value: r.totals.staffOrders, cls: 'bg-viz-2' },
            ]}
          />
          <div className="mt-5 grid grid-cols-2 gap-3">
            <div>
              <p className="text-sm text-muted">{t('qrAov')}</p>
              <p className="text-xl font-semibold">{r.totals.aovQrPaisa === null ? few : money(whole(r.totals.aovQrPaisa))}</p>
            </div>
            <div>
              <p className="text-sm text-muted">{t('staffAov')}</p>
              <p className="text-xl font-semibold">{r.totals.aovStaffPaisa === null ? few : money(whole(r.totals.aovStaffPaisa))}</p>
            </div>
          </div>
          {r.totals.aovQrPaisa === null || r.totals.aovStaffPaisa === null ? <p className="mt-2 text-sm text-muted">{minHint}</p> : null}
        </Panel>
        <Panel title={t('busyHours')} hint={t('busyHoursHint')}>
          <Heat cells={r.heat} dayLabel={(d) => t(`weekday.${d}` as never)} tip={(d, h, n) => t('cell', { day: t(`weekday.${d}` as never), hour: hour(h), n })} />
        </Panel>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title={t('topItems')}>
          <Bars format={money} data={r.items.slice(0, 8).map((i) => ({ key: i.id, label: pick(locale, i.name, i.nameUr), value: i.revenuePaisa, note: `${i.quantity}×` }))} />
          <TableToggle head={[t('item'), t('category'), t('quantity'), t('revenue')]} rows={r.items.map((i) => [pick(locale, i.name, i.nameUr), pick(locale, i.category, i.categoryUr), i.quantity, money(i.revenuePaisa)])} />
        </Panel>
        <div className="min-w-0 space-y-5">
          <Panel title={t('categories')}>
            <Bars format={money} data={r.categories.map((c) => ({ key: c.name, label: pick(locale, c.name, c.nameUr), value: c.revenuePaisa, note: `${Math.round((c.revenuePaisa / catTotal) * 100)}%` }))} />
          </Panel>
          <Panel title={t('bottomItems')}>
            <Bars format={money} data={r.items.slice(-5).reverse().map((i) => ({ key: i.id, label: pick(locale, i.name, i.nameUr), value: i.revenuePaisa, note: `${i.quantity}×` }))} />
          </Panel>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title={t('timings')} def={t('def.timings')}>
          <Table head={['', t('median'), t('p90'), t('count')]}>
            {Object.entries(r.timings).map(([k, v]) => (
              <tr key={k}>
                <Td className="font-medium">{t(`timing.${k}` as never)}</Td>
                <Td className="tnum">{duration(v.median) ?? few}</Td>
                <Td className="tnum">{duration(v.p90) ?? '—'}</Td>
                <Td className="text-muted tnum">{v.n}</Td>
              </tr>
            ))}
          </Table>
          <p className="mt-2 text-sm text-muted">{minHint}</p>
        </Panel>
        <div className="min-w-0 space-y-5">
          <Panel title={t('methods')}>
            <Bars format={money} data={[...r.methods].sort((a, b) => b.paisa - a.paisa).map((m) => ({ key: m.method, label: tc(`method.${m.method}` as never), value: m.paisa, note: `${m.count}×` }))} />
          </Panel>
          {r.cancellations.length ? (
            <Panel title={t('cancellations')}>
              <ul className="divide-y divide-line">
                {r.cancellations.map((c) => (
                  <li key={c.reason} className="flex justify-between gap-3 py-1.5">
                    <span>{c.reason || t('noReason')}</span>
                    <span className="tnum">{c.n}</span>
                  </li>
                ))}
              </ul>
            </Panel>
          ) : null}
          <Panel title={t('feedback')}>
            <p>{r.feedback.average === null ? few : t('feedbackLine', { average: r.feedback.average, n: r.feedback.n })}</p>
            {r.feedback.comments.length ? (
              <ul className="mt-3 divide-y divide-line">
                {r.feedback.comments.map((c) => (
                  <li key={c.at} className="py-2">
                    <p className="flex flex-wrap items-center gap-x-2 text-sm text-muted">
                      <span className={c.rating <= 2 ? 'font-bold text-s-alert' : 'font-bold text-ink'}>{t('stars', { n: c.rating })}</span>
                      {c.table ? <span>{tc('table', { label: c.table })}</span> : null}
                      <span className="tnum">{formatDateTime(c.at, locale)}</span>
                    </p>
                    <p>{c.comment}</p>
                  </li>
                ))}
              </ul>
            ) : null}
          </Panel>
        </div>
      </div>

      {r.staff.length ? (
        <Panel title={t('staffTable')} hint={t('staffHint')}>
          <Table head={[tc('name'), t('tasks'), t('responseTime')]}>
            {r.staff.map((s) => (
              <tr key={s.name}>
                <Td className="font-medium">{s.name}</Td>
                <Td className="tnum">{s.tasks}</Td>
                <Td className="tnum">{duration(s.medianSeconds) ?? few}</Td>
              </tr>
            ))}
          </Table>
        </Panel>
      ) : null}
    </div>
  );
}

type InsightData = Json<StaffOutput<'reports.insights'>>;
const CLASSES = ['star', 'plowhorse', 'puzzle', 'dog'] as const;

/** Owner insights (D-63): what to do about each dish, and what the growth features did, with a summary to share. */
function InsightsBlock({ range, r }: { range: { from: string; to: string }; r: Report }) {
  const t = useTranslations('analytics.insights');
  const locale = useLocale();
  const q = useStaffQuery('reports.insights', range, { staleTime: 60_000 });
  if (!q.data) return null;
  const d = q.data;
  const money = (p: number) => formatPaisa(p, locale);
  const name = (x: { name: string; nameUr: string | null }) => pick(locale, x.name, x.nameUr);
  return (
    <section className="mt-8 space-y-4" aria-label={t('title')}>
      <PageHeader title={t('title')} hint={d.recipesKnown ? t('hint') : t('hintNoRecipes')} />
      <div className="grid gap-3 md:grid-cols-2">
        {CLASSES.map((c) => {
          const list = d.dishes.filter((x) => x.class === c);
          return (
            <Panel key={c} title={t(`class.${c}`)} hint={t(`do.${c}`)}>
              {list.length ? <p>{list.slice(0, 6).map(name).join(', ')}</p> : <p className="text-muted">{t('nothing')}</p>}
            </Panel>
          );
        })}
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Tile label={t('deals')} value={d.deals.lines ? t('dealsValue', { n: d.deals.lines }) : '—'} def={d.deals.savedPaisa ? t('dealsSaved', { amount: money(d.deals.savedPaisa) }) : t('dealsNone')} />
        <Tile label={t('loyalty')} value={String(d.loyalty.members)} def={t('loyaltyDef', { joined: d.loyalty.joined, regulars: d.loyalty.regulars, rewards: d.loyalty.rewards })} />
        <Tile label={t('takeaway')} value={d.takeaway.total ? `${Math.round((d.takeaway.orders * 100) / d.takeaway.total)}%` : '—'} def={t('takeawayDef', { n: d.takeaway.orders })} />
        <Tile label={t('foodCost')} value={d.stock.foodCostBps === null ? '—' : `${(d.stock.foodCostBps / 100).toFixed(1)}%`} def={d.stock.lowItems ? t('lowItems', { n: d.stock.lowItems }) : t('foodCostDef')} />
      </div>
      <Summary r={r} d={d} range={range} />
    </section>
  );
}

function Summary({ r, d, range }: { r: Report; d: InsightData; range: { from: string; to: string } }) {
  const t = useTranslations('analytics.insights');
  const locale = useLocale();
  const money = (p: number) => formatPaisa(p, locale);
  const best = [...r.items].sort((a, b) => b.quantity - a.quantity)[0];
  const lines = [
    t('sum.head', { from: formatDay(range.from, locale), to: formatDay(range.to, locale) }),
    t('sum.sales', { amount: money(r.totals.grossPaisa), orders: r.totals.orders }),
    best ? t('sum.best', { dish: pick(locale, best.name, best.nameUr), n: best.quantity }) : null,
    r.feedback.average !== null ? t('sum.rating', { average: r.feedback.average, n: r.feedback.n }) : null,
    d.deals.savedPaisa ? t('sum.deals', { amount: money(d.deals.savedPaisa) }) : null,
    d.loyalty.joined ? t('sum.loyalty', { n: d.loyalty.joined }) : null,
    d.takeaway.orders ? t('sum.takeaway', { n: d.takeaway.orders }) : null,
    d.stock.foodCostBps !== null ? t('sum.foodCost', { pct: (d.stock.foodCostBps / 100).toFixed(1) }) : null,
    d.dishes.some((x) => x.class === 'dog') ? t('sum.dogs', { dishes: d.dishes.filter((x) => x.class === 'dog').slice(0, 3).map((x) => pick(locale, x.name, x.nameUr)).join(', ') }) : null,
  ].filter(Boolean);
  const text = lines.join('\n');
  return (
    <Panel title={t('summary')} hint={t('summaryHint')}>
      <pre className="rounded-xl bg-sunk p-3 font-sans text-sm whitespace-pre-wrap" dir={locale === 'ur' ? 'rtl' : 'ltr'}>
        {text}
      </pre>
      <Button
        variant="secondary"
        icon={Copy}
        className="mt-3"
        onClick={() =>
          void navigator.clipboard
            ?.writeText(text)
            .then(() => toast(t('copied')))
            .catch(() => {})
        }
      >
        {t('copy')}
      </Button>
    </Panel>
  );
}
