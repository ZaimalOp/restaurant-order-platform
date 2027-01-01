'use client';

import { CheckCircle2, FileScan } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useState } from 'react';

import { Button, Card, cn, EmptyState, ErrorNote, Input, MoneyField, PageHeader, Pill, Section, Select, SkeletonList, type Tone } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useErrorText, useStaffApi, useStaffCommand, useStaffQuery, type Json } from '@/core/client/api';
import type { StaffOutput } from '@/core/client/types';
import { useCurrencyLabel, useDates } from '@/core/region/client';
import { UploadButton } from './upload';

type Job = Json<StaffOutput<'import.get'>>;
type RowT = Job['rows'][number];
const TONE: Record<string, Tone> = { uploaded: 'hold', extracting: 'prep', review: 'new', applied: 'ready', failed: 'alert' };

/** Photos of a printed menu become a draft menu. A person checks every line first (§13.9). */
export function ImportAdmin({ onApplied }: { onApplied?: () => void }) {
  const dates = useDates();
  const t = useTranslations('admin.import');
  const errText = useErrorText();
  const [jobId, setJob] = useState<string | null>(null);
  const start = useStaffCommand('import.start', { invalidate: ['import.list'] });
  const list = useStaffQuery('import.list');
  return (
    <>
      <PageHeader title={t('title')} hint={t('hint')} />
      {jobId ? (
        <Review jobId={jobId} onDone={() => (onApplied ? onApplied() : setJob(null))} onBack={() => setJob(null)} />
      ) : (
        <div className="space-y-5">
          <Card className="flex flex-col items-center gap-4 p-8 text-center">
            <FileScan className="size-12 text-brand" aria-hidden />
            <UploadButton
              purpose="import"
              multiple
              accept="image/jpeg,image/png,image/webp,application/pdf"
              label={t('choose')}
              onUploaded={async (paths) => {
                try {
                  setJob((await start.mutateAsync({ paths })).jobId);
                } catch (e) {
                  toast(errText(e), 'error');
                }
              }}
            />
            <p className="text-sm text-muted">{t('limits')}</p>
          </Card>
          {list.data?.length ? (
            <Section title={t('previous')}>
              <ul className="divide-y divide-line">
                {list.data.map((j) => (
                  <li key={j.id}>
                    <button type="button" onClick={() => setJob(j.id)} className="press flex min-h-12 w-full items-center justify-between gap-3 text-start">
                      <span className="tnum">{dates.dateTime(j.createdAt)}</span>
                      <Pill tone={TONE[j.status] ?? 'done'}>{t(`status.${j.status}`)}</Pill>
                    </button>
                  </li>
                ))}
              </ul>
            </Section>
          ) : null}
        </div>
      )}
    </>
  );
}

function Review({ jobId, onDone, onBack }: { jobId: string; onDone: () => void; onBack: () => void }) {
  const t = useTranslations('admin.import');
  const tc = useTranslations('common');
  const errText = useErrorText();
  const api = useStaffApi();
  const q = useStaffQuery('import.get', { jobId }, { refetchInterval: (x) => (x.state.data && ['uploaded', 'extracting'].includes(x.state.data.status) ? 2000 : false) });
  if (q.isPending) return <SkeletonList />;
  if (!q.data) return <ErrorNote message={errText(q.error)} onRetry={() => void q.refetch()} />;
  const j = q.data;
  if (j.status === 'uploaded' || j.status === 'extracting') {
    return (
      <div role="status" className="space-y-4">
        <p className="text-lg font-semibold">{t('reading')}</p>
        <SkeletonList rows={6} className="h-12" />
      </div>
    );
  }
  if (j.status === 'failed') {
    return (
      <EmptyState icon={FileScan} title={t('failed')}>
        <Button onClick={onBack}>{tc('back')}</Button>
      </EmptyState>
    );
  }
  if (j.status === 'applied') {
    return (
      <EmptyState icon={CheckCircle2} title={t('applied')}>
        <Link href={`/app/${api.org}/${api.branch}/admin/menu`} className="press inline-flex min-h-11 items-center rounded-xl bg-brand px-4 font-semibold text-on-brand">
          {t('toMenu')}
        </Link>
      </EmptyState>
    );
  }
  return <Grid key={jobId} job={j} onDone={onDone} />;
}

function Grid({ job, onDone }: { job: Job; onDone: () => void }) {
  const currency = useCurrencyLabel();
  const t = useTranslations('admin.import');
  const errText = useErrorText();
  const [rows, setRows] = useState<RowT[]>(job.rows);
  const apply = useStaffCommand('import.apply', { invalidate: ['import.get', 'import.list', 'menu.catalogue', 'menu.preview'] });
  const set = (key: string, patch: Partial<RowT>) => setRows(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const chosen = rows.filter((r) => r.include);
  const missing = chosen.some((r) => (r.variants.length ? r.variants.some((v) => v.pricePaisa === null) : r.pricePaisa === null) || !r.nameEn.trim());
  const low = (r: RowT, k: string) => r.lowConfidence.includes(k);
  const mark = (r: RowT, k: string) => cn(low(r, k) && 'border-s-prep bg-s-prep-soft');
  return (
    <Section
      title={t('review')}
      hint={t('reviewHint')}
      action={
        <Button
          size="lg"
          disabled={!chosen.length || missing}
          busy={apply.isPending}
          onClick={() =>
            apply.mutate(
              { jobId: job.id, rows },
              {
                onSuccess: () => {
                  toast(t('applied'));
                  onDone();
                },
                onError: (e) => toast(errText(e), 'error'),
              },
            )
          }
        >
          {t('apply', { n: chosen.length })}
        </Button>
      }
    >
      {missing ? <p className="mb-3 font-semibold text-s-alert">{t('missingPrice')}</p> : null}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[58rem] text-start">
          <thead>
            <tr className="border-b border-line text-sm text-muted">
              {[t('include'), t('category'), t('nameEn'), t('nameUr'), t('price', { currency }), t('station')].map((h) => (
                <th key={h} scope="col" className="px-2 py-2 text-start font-semibold">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line align-top">
            {rows.map((r) => (
              <tr key={r.key} className={cn(!r.include && 'opacity-50')}>
                <td className="px-2 py-2">
                  <input type="checkbox" aria-label={`${t('include')}: ${r.nameEn}`} className="mt-2.5 size-6 accent-[var(--brand)]" checked={r.include} onChange={(e) => set(r.key, { include: e.target.checked })} />
                </td>
                <td className="px-2 py-2">
                  <Input aria-label={t('category')} value={r.category} onChange={(e) => set(r.key, { category: e.target.value })} className={mark(r, 'category')} />
                </td>
                <td className="px-2 py-2">
                  <Input aria-label={t('nameEn')} value={r.nameEn} onChange={(e) => set(r.key, { nameEn: e.target.value })} className={mark(r, 'nameEn')} />
                  {r.duplicateOf ? <p className="mt-1 text-sm text-s-prep">{t('duplicate', { name: r.duplicateOf })}</p> : null}
                  {r.lowConfidence.length ? <p className="mt-1 text-sm font-semibold text-s-prep">{t('unsure')}</p> : null}
                </td>
                <td className="px-2 py-2">
                  <Input aria-label={t('nameUr')} dir="rtl" lang="ur" value={r.nameUr ?? ''} onChange={(e) => set(r.key, { nameUr: e.target.value || null, urduIsDraft: false })} className={mark(r, 'nameUr')} />
                </td>
                <td className="px-2 py-2">
                  {r.variants.length ? (
                    <div className="space-y-2">
                      {r.variants.map((v, n) => (
                        <MoneyField key={n} label={v.nameEn} value={v.pricePaisa} onValue={(p) => set(r.key, { variants: r.variants.map((x, i) => (i === n ? { ...x, pricePaisa: p } : x)) })} className="w-28 [&>label]:text-sm" />
                      ))}
                    </div>
                  ) : (
                    <MoneyField label={t('price', { currency })} value={r.pricePaisa} onValue={(p) => set(r.key, { pricePaisa: p })} className={cn('w-28 [&>label]:sr-only', low(r, 'price') && '[&_input]:border-s-prep [&_input]:bg-s-prep-soft')} />
                  )}
                </td>
                <td className="px-2 py-2">
                  <Select aria-label={t('station')} value={r.stationId ?? ''} onChange={(e) => set(r.key, { stationId: e.target.value || null })}>
                    {job.stations.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </Select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  );
}
