'use client';

import { AlertTriangle, ArrowDownRight, ArrowUpRight, Boxes, Truck } from 'lucide-react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useState, type CSSProperties } from 'react';

import { Card, cn, ErrorNote, PageHeader, SkeletonList } from '@/components/ui';
import { useErrorText, useStaffApi, useStaffQuery, type Json } from '@/core/client/api';
import type { StaffOutput } from '@/core/client/types';
import { pick } from '@/core/i18n';
import { formatDay } from '@/core/i18n/dates';
import { formatPaisa } from '@/core/money';
import { budgetUsedBps } from '@/modules/expenses/client';
import { Bars, Def, Panel, TableToggle } from '../reports/charts';
import { AlertList } from './alerts';
import { usePeriod } from './shared';

type Data = Json<StaffOutput<'office.summary'>>;

const pct = (bps: number | null) => (bps === null ? '—' : `${(bps / 100).toFixed(1)}%`);
const share = (part: number, whole: number) => (whole > 0 ? Math.round((part * 10_000) / whole) : null);

/** The owner's page (D-68): what came in, what went out, and what is left. */
export function Overview() {
  const t = useTranslations('office');
  const errText = useErrorText();
  // A whole 30 days by default: early in a month, rent and salaries would make any café look like a loss.
  const { range, valid, picker } = usePeriod('30');
  const q = useStaffQuery('office.summary', range, { enabled: valid, staleTime: 30_000 });
  const alerts = useStaffQuery('office.alerts', range, { enabled: valid, staleTime: 30_000 });
  // Only what needs a look (D-71): routine items stay on the Daily summary page.
  const serious = (alerts.data?.alerts ?? []).filter((a) => a.severity !== 'info');
  return (
    <>
      <PageHeader title={t('overview.title')} hint={t('overview.hint')} />
      {picker}
      {serious.length ? (
        <section aria-label={t('alerts.title')} className="mb-5">
          <h2 className="mb-2 text-lg font-bold">{t('alerts.title')}</h2>
          <AlertList alerts={serious} />
        </section>
      ) : null}
      {q.isPending ? (
        <SkeletonList rows={3} />
      ) : !q.data ? (
        <ErrorNote message={errText(q.error)} onRetry={() => void q.refetch()} />
      ) : (
        <Body d={q.data} />
      )}
    </>
  );
}

function Body({ d }: { d: Data }) {
  const t = useTranslations('office');
  const locale = useLocale();
  const api = useStaffApi();
  // Whole rupees: an owner reads Rs 3,430,563, not paisa.
  const money = (v: number) => formatPaisa(Math.round(v / 100) * 100, locale);
  const x = d.totals;
  const p = d.previous.comparable ? d.previous.totals : null;
  const margin = share(x.netProfitPaisa, x.salesPaisa);
  const food = share(x.stockUsedPaisa, x.salesPaisa);
  const base = `/app/${api.org}/${api.branch}/office`;
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Money
          label={t('overview.sales')}
          value={x.salesPaisa}
          before={p?.salesPaisa ?? null}
          def={t('overview.def.sales')}
          good="up"
        />
        <Money
          label={t('overview.stockUsed')}
          value={x.stockUsedPaisa}
          before={p?.stockUsedPaisa ?? null}
          def={t('overview.def.stockUsed')}
          good="down"
          note={food === null ? undefined : t('overview.ofSales', { pct: pct(food) })}
        />
        <Money
          label={t('overview.expenses')}
          value={x.expensesPaisa}
          before={p?.expensesPaisa ?? null}
          def={t('overview.def.expenses')}
          good="down"
        />
        <Money
          label={t('overview.net')}
          value={x.netProfitPaisa}
          before={p?.netProfitPaisa ?? null}
          def={t('overview.def.net')}
          good="up"
          strong
          note={margin === null ? undefined : t('overview.margin', { pct: pct(margin) })}
        />
      </div>

      {x.salesPaisa > 0 && x.stockUsedPaisa === 0 ? (
        <p className="flex items-start gap-2 rounded-xl bg-s-hold-soft px-4 py-3 text-sm font-medium text-s-hold">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          {t('overview.noFoodCost')}
        </p>
      ) : null}

      <div className="grid items-start gap-5 lg:grid-cols-[3fr_2fr]">
        <Panel title={t('overview.byDay')} hint={t('overview.byDayHint')}>
          <InOut days={d.days} />
          <TableToggle
            head={[t('date'), t('overview.sales'), t('overview.stockUsed'), t('overview.expenses'), t('overview.net')]}
            rows={d.days.map((r) => [
              formatDay(r.date, locale),
              money(r.salesPaisa),
              money(r.stockUsedPaisa),
              money(r.expensesPaisa),
              money(r.salesPaisa - r.stockUsedPaisa - r.expensesPaisa),
            ])}
          />
        </Panel>
        <Panel
          title={t('overview.statement')}
          hint={t('rangeIs', { from: formatDay(d.from, locale), to: formatDay(d.to, locale) })}
        >
          <dl className="divide-y divide-line text-[0.95rem]">
            <Line k={t('overview.sales')} v={money(x.salesPaisa)} sub={t('overview.billsN', { n: x.bills })} />
            <Line k={t('overview.usedInSales')} v={money(-x.saleUsePaisa)} indent />
            <Line k={t('overview.waste')} v={money(-x.wastePaisa)} indent />
            <Line
              k={x.countLossPaisa >= 0 ? t('overview.missing') : t('overview.found')}
              v={money(-x.countLossPaisa)}
              indent
              def={t('overview.def.missing')}
            />
            <Line
              k={t('overview.gross')}
              v={money(x.grossProfitPaisa)}
              strong
              sub={food === null ? undefined : t('overview.foodCost', { pct: pct(food) })}
            />
            {d.categories
              .filter((c) => c.totalPaisa > 0)
              .map((c) => (
                <Line key={c.id} k={pick(locale, c.nameEn, c.nameUr)} v={money(-c.totalPaisa)} indent />
              ))}
            <Line
              k={t('overview.net')}
              v={money(x.netProfitPaisa)}
              strong
              tone={x.netProfitPaisa < 0 ? 'bad' : 'good'}
            />
          </dl>
          <p className="mt-3 text-sm text-muted">{t('overview.taxNote', { tax: money(x.taxPaisa) })}</p>
        </Panel>
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <Panel title={t('overview.byCategory')} hint={t('overview.byCategoryHint')} className="lg:col-span-2">
          {d.categories.some((c) => c.totalPaisa > 0) ? (
            <Bars
              format={money}
              data={d.categories
                .filter((c) => c.totalPaisa > 0)
                .map((c) => {
                  const used = budgetUsedBps(c.totalPaisa, c.budgetPaisa);
                  return {
                    key: c.id,
                    label: pick(locale, c.nameEn, c.nameUr),
                    value: c.totalPaisa,
                    note: used === null ? undefined : t('overview.ofBudget', { pct: Math.round(used / 100) }),
                  };
                })}
            />
          ) : (
            <p className="text-muted">{t('overview.noExpenses')}</p>
          )}
          <Link
            href={`${base}/expenses`}
            className="mt-4 inline-flex min-h-11 items-center font-semibold text-brand-strong underline-offset-4 hover:underline"
          >
            {t('overview.toExpenses')}
          </Link>
        </Panel>
        <div className="grid content-start gap-3">
          <Fact
            icon={Boxes}
            label={t('overview.stockValue')}
            value={money(x.stockValuePaisa)}
            hint={x.lowItems ? t('overview.lowItems', { n: x.lowItems }) : t('overview.noneLow')}
            href={`${base}/stock`}
            alert={x.lowItems > 0}
          />
          <Fact
            icon={Truck}
            label={t('overview.owed')}
            value={money(x.owedSuppliersPaisa)}
            hint={t('overview.paidSuppliers', { paid: money(x.paidSuppliersPaisa) })}
            href={`${base}/suppliers`}
            alert={x.owedSuppliersPaisa > 0}
          />
          <Fact
            icon={Boxes}
            label={t('overview.bought')}
            value={money(x.boughtPaisa)}
            hint={t('overview.boughtHint')}
            href={`${base}/bills`}
          />
        </div>
      </div>

      {d.waste.length ? (
        <Panel title={t('overview.wasteTitle')} hint={t('overview.wasteHint')}>
          <Bars
            format={money}
            data={d.waste.map((w) => ({ key: w.reason, label: t(`wasteReason.${w.reason}`), value: w.costPaisa }))}
          />
        </Panel>
      ) : null}
    </div>
  );
}

/** A money tile with the change against the period before. "Good" says which way is good news. */
function Money({
  label,
  value,
  before,
  def,
  good,
  note,
  strong,
}: {
  label: string;
  value: number;
  before: number | null;
  def: string;
  good: 'up' | 'down';
  note?: string;
  strong?: boolean;
}) {
  const t = useTranslations('office');
  const locale = useLocale();
  const change = before ? Math.round(((value - before) / Math.abs(before)) * 100) : null;
  const better = change !== null && change !== 0 && change > 0 === (good === 'up');
  return (
    <Card className={cn('enter min-w-0 p-4', strong && 'ring-2 ring-brand/30')}>
      <p className="flex items-center justify-between gap-2 text-sm font-medium text-muted">
        {label}
        <Def text={def} />
      </p>
      <p
        className={cn(
          'mt-1 font-display text-2xl font-extrabold tracking-tight tnum sm:text-3xl',
          strong && value < 0 && 'text-s-alert',
        )}
      >
        {formatPaisa(Math.round(value / 100) * 100, locale)}
      </p>
      <p className="mt-1 flex flex-wrap items-center gap-x-2 text-sm">
        {change !== null && change !== 0 ? (
          <span
            className={cn(
              'inline-flex items-center gap-0.5 font-semibold tnum',
              better ? 'text-s-ready' : 'text-s-alert',
            )}
          >
            {change > 0 ? (
              <ArrowUpRight className="size-4" aria-hidden />
            ) : (
              <ArrowDownRight className="size-4" aria-hidden />
            )}
            <span dir="ltr">{`${change > 0 ? '+' : ''}${change}%`}</span>
          </span>
        ) : null}
        <span className="text-muted">{change === null ? t('overview.noBefore') : t('overview.vsBefore')}</span>
      </p>
      {note ? <p className="mt-0.5 text-sm text-muted">{note}</p> : null}
    </Card>
  );
}

function Line({
  k,
  v,
  sub,
  indent,
  strong,
  def,
  tone,
}: {
  k: string;
  v: string;
  sub?: string;
  indent?: boolean;
  strong?: boolean;
  def?: string;
  tone?: 'good' | 'bad';
}) {
  return (
    <div
      className={cn(
        'flex items-baseline justify-between gap-3 py-2',
        indent && 'ps-4 text-muted',
        strong && 'font-bold',
      )}
    >
      <dt className="flex min-w-0 items-center gap-1">
        <span className="truncate">{k}</span>
        {def ? <Def text={def} /> : null}
        {sub ? <span className="ms-1 text-xs font-normal text-muted">{sub}</span> : null}
      </dt>
      <dd
        dir="ltr"
        className={cn('shrink-0 tnum', tone === 'bad' && 'text-s-alert', tone === 'good' && 'text-s-ready')}
      >
        {v}
      </dd>
    </div>
  );
}

function Fact({
  icon: Icon,
  label,
  value,
  hint,
  href,
  alert,
}: {
  icon: typeof Boxes;
  label: string;
  value: string;
  hint: string;
  href: string;
  alert?: boolean;
}) {
  return (
    <Link href={href} className="press block">
      <Card className="hover-lift flex items-center gap-3 p-4">
        <span
          className={cn(
            'grid size-11 shrink-0 place-items-center rounded-xl',
            alert ? 'bg-s-alert-soft text-s-alert' : 'bg-brand-soft text-brand-strong',
          )}
        >
          <Icon className="size-5" aria-hidden />
        </span>
        <span className="min-w-0">
          <span className="block text-sm text-muted">{label}</span>
          <span className="block font-display text-xl font-extrabold tnum">{value}</span>
          <span className="block text-sm text-muted">{hint}</span>
        </span>
      </Card>
    </Link>
  );
}

const niceMax = (v: number): number => {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  return ([1, 2, 2.5, 5, 10].find((m) => m * p >= v) ?? 10) * p;
};

/** Money in (sales) next to money out (stock used + expenses), one pair per day, one axis. */
function InOut({ days }: { days: Data['days'] }) {
  const t = useTranslations('office');
  const locale = useLocale();
  const [at, setAt] = useState<number | null>(null);
  const out = (d: Data['days'][number]) => d.stockUsedPaisa + d.expensesPaisa;
  const max = niceMax(Math.max(...days.map((d) => Math.max(d.salesPaisa, out(d))), 0));
  const every = Math.ceil(days.length / 8);
  const short = (p: number) =>
    p >= 100_000_00
      ? `${Math.round(p / 100_000_00) / 10}m`
      : p >= 100_000
        ? `${Math.round(p / 100_000)}k`
        : String(Math.round(p / 100));
  const rs = (v: number) => formatPaisa(Math.round(v / 100) * 100, locale);
  const tip = (d: Data['days'][number]) =>
    t('overview.dayTip', { date: formatDay(d.date, locale), sales: rs(d.salesPaisa), out: rs(out(d)) });
  return (
    <div>
      <div dir="ltr" role="group" aria-label={t('overview.byDay')}>
        <div className="relative h-56 ps-12">
          {[0, 0.5, 1].map((f) => (
            <div key={f} className="absolute inset-x-0 flex h-0 items-center" style={{ bottom: `${f * 100}%` }}>
              <span className="w-10 pe-2 text-end text-xs text-muted tnum">{short(max * f)}</span>
              <span className={cn('h-px flex-1', f === 0 ? 'bg-line-strong' : 'bg-line')} />
            </div>
          ))}
          <div className="relative flex h-full items-end gap-[3px]">
            {days.map((d, i) => (
              <div
                key={d.date}
                tabIndex={0}
                role="img"
                aria-label={tip(d)}
                className="flex h-full min-w-0 flex-1 items-end justify-center gap-[2px]"
                onMouseEnter={() => setAt(i)}
                onMouseLeave={() => setAt(null)}
                onFocus={() => setAt(i)}
                onBlur={() => setAt(null)}
              >
                {[d.salesPaisa, out(d)].map((v, k) => (
                  <span
                    key={k}
                    className={cn(
                      'grow-y w-full max-w-3 rounded-t-[4px] transition-opacity duration-200',
                      k ? 'bg-viz-2' : 'bg-viz-1',
                    )}
                    style={
                      {
                        height: `${(v / max) * 100}%`,
                        opacity: at === null || at === i ? 1 : 0.4,
                        '--i': i,
                      } as CSSProperties
                    }
                  />
                ))}
              </div>
            ))}
            {at !== null ? (
              <div
                className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 rounded-lg border border-line bg-card px-2.5 py-1.5 text-sm font-medium whitespace-nowrap shadow"
                style={{ left: `clamp(7rem, ${((at + 0.5) / days.length) * 100}%, calc(100% - 7rem))` }}
              >
                {tip(days[at])}
              </div>
            ) : null}
          </div>
        </div>
        <div className="flex gap-[3px] ps-12 pt-1.5">
          {days.map((d, i) => (
            <span key={d.date} className="relative h-4 min-w-0 flex-1">
              {i % every === 0 ? (
                <span className="absolute start-1/2 -translate-x-1/2 text-xs whitespace-nowrap text-muted tnum">
                  {d.date.slice(8)}
                </span>
              ) : null}
            </span>
          ))}
        </div>
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm">
        <li className="flex items-center gap-2">
          <span className="size-3 rounded-sm bg-viz-1" aria-hidden />
          {t('overview.moneyIn')}
        </li>
        <li className="flex items-center gap-2">
          <span className="size-3 rounded-sm bg-viz-2" aria-hidden />
          {t('overview.moneyOut')}
        </li>
      </ul>
    </div>
  );
}
