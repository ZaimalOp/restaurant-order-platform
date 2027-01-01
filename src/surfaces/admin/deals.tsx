'use client';

import { Pencil, Plus, Tag, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';

import { Button, Card, cn, ConfirmDialog, EmptyState, ErrorNote, IconButton, Modal, PageHeader, Pill, Select, SkeletonList, TextField, Toggle } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useErrorText, useStaffApi, useStaffCommand, useStaffQuery, type Json } from '@/core/client/api';
import type { StaffOutput } from '@/core/client/types';
import { pick } from '@/core/i18n';
import { useRegion } from '@/core/region/client';
import { WEEKDAYS } from '@/modules/config/client';
import { isDealOn } from '@/modules/menu/client';

type Catalogue = Json<StaffOutput<'menu.catalogue'>>;
type Deal = Catalogue['deals'][number];
type Weekday = (typeof WEEKDAYS)[number];
const CHANGED = ['menu.catalogue' as const, 'menu.preview' as const];

/** Timed deals such as a happy hour (D-58). They go live with the next menu publish. */
export function DealsAdmin() {
  const t = useTranslations('admin.deals');
  const errText = useErrorText();
  const api = useStaffApi();
  const q = useStaffQuery('menu.catalogue');
  const [edit, setEdit] = useState<Partial<Deal> | null>(null);
  if (q.isPending) return <SkeletonList />;
  if (!q.data) return <ErrorNote message={errText(q.error)} onRetry={() => void q.refetch()} />;
  const c = q.data;
  return (
    <>
      <PageHeader title={t('title')} hint={t('hint')}>
        <Button icon={Plus} onClick={() => setEdit({})}>
          {t('new')}
        </Button>
      </PageHeader>
      <p className="mb-4 rounded-xl bg-sunk px-4 py-3 text-sm">
        {t('publishNote')}{' '}
        <Link className="font-semibold text-brand-strong underline" href={`/app/${api.org}/${api.branch}/admin/menu`}>
          {t('publishLink')}
        </Link>
      </p>
      {c.deals.length === 0 ? (
        <EmptyState icon={Tag} title={t('empty')} hint={t('emptyHint')} />
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {c.deals.map((d) => (
            <DealCard key={d.id} d={d} c={c} onEdit={() => setEdit(d)} />
          ))}
        </div>
      )}
      {edit ? <DealDialog deal={edit} c={c} onClose={() => setEdit(null)} /> : null}
    </>
  );
}

function DealCard({ d, c, onEdit }: { d: Deal; c: Catalogue; onEdit: () => void }) {
  const { timeZone } = useRegion();
  const t = useTranslations('admin.deals');
  const locale = useLocale();
  const targets = c.dealTargets.filter((x) => x.dealId === d.id);
  const names = targets.map((x) => {
    if (x.categoryId) {
      const k = c.categories.find((k) => k.id === x.categoryId);
      return k ? pick(locale, k.nameEn, k.nameUr) : '';
    }
    const i = c.items.find((i) => i.id === x.itemId);
    return i ? pick(locale, i.nameEn, i.nameUr) : '';
  });
  const on = d.active && isDealOn({ days: d.days as Weekday[], from: d.fromTime, to: d.toTime }, new Date(), timeZone);
  const when = [d.days.length === 0 || d.days.length === 7 ? t('everyDay') : d.days.map((x) => t(`days.${x}`)).join(', '), d.fromTime ? `${d.fromTime}–${d.toTime}` : t('allDayShort')].join(' · ');
  return (
    <Card className="p-4">
      <div className="flex items-start gap-3">
        <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-s-ready-soft font-display text-lg font-extrabold text-s-ready tnum">{d.rateBps / 100}%</span>
        <div className="min-w-0 flex-1">
          <p className="font-bold">{pick(locale, d.nameEn, d.nameUr)}</p>
          <p className="text-sm text-muted">{when}</p>
          <p className="mt-1 line-clamp-2 text-sm">{names.filter(Boolean).join(', ')}</p>
        </div>
        <IconButton label={`${t('edit')}: ${d.nameEn}`} icon={Pencil} onClick={onEdit} />
      </div>
      <div className="mt-3">{!d.active ? <Pill tone="done">{t('paused')}</Pill> : on ? <Pill tone="ready">{t('onNow')}</Pill> : <Pill tone="hold">{t('scheduled')}</Pill>}</div>
    </Card>
  );
}

function DealDialog({ deal, c, onClose }: { deal: Partial<Deal>; c: Catalogue; onClose: () => void }) {
  const t = useTranslations('admin.deals');
  const tc = useTranslations('common');
  const locale = useLocale();
  const errText = useErrorText();
  const targets = c.dealTargets.filter((x) => x.dealId === deal.id);
  const [f, setF] = useState({
    nameEn: deal.nameEn ?? '',
    nameUr: deal.nameUr ?? '',
    percent: deal.rateBps ? String(deal.rateBps / 100) : '20',
    days: (deal.days ?? []) as Weekday[],
    allDay: deal.id ? deal.fromTime === null : false,
    from: deal.fromTime ?? '15:00',
    to: deal.toTime ?? '18:00',
    active: deal.active ?? true,
    branchOnly: Boolean(deal.branchId),
  });
  const [cats, setCats] = useState<string[]>(targets.map((x) => x.categoryId).filter((x): x is string => Boolean(x)));
  const [items, setItems] = useState<string[]>(targets.map((x) => x.itemId).filter((x): x is string => Boolean(x)));
  const save = useStaffCommand('menu.saveDeal', { invalidate: CHANGED });
  const archive = useStaffCommand('menu.archiveDeal', { invalidate: CHANGED });
  const [ask, setAsk] = useState(false);
  const rate = Math.round(Number(f.percent || 0) * 100);
  const valid = f.nameEn.trim() && rate >= 100 && rate <= 9000 && (cats.length || items.length) && (f.allDay || f.from !== f.to);
  const fail = (e: unknown) => toast(errText(e), 'error');

  function submit() {
    save.mutate(
      {
        id: deal.id,
        branchOnly: f.branchOnly,
        nameEn: f.nameEn.trim(),
        nameUr: f.nameUr.trim() || null,
        rateBps: rate,
        days: f.days.length === 7 ? [] : f.days,
        fromTime: f.allDay ? null : f.from,
        toTime: f.allDay ? null : f.to,
        active: f.active,
        itemIds: items,
        categoryIds: cats,
      },
      {
        onSuccess: () => {
          toast(tc('saved'));
          onClose();
        },
        onError: fail,
      },
    );
  }

  const chip = (on: boolean) => cn('press min-h-11 rounded-full border px-4 font-medium', on ? 'border-brand bg-brand-soft' : 'border-line-strong');
  return (
    <Modal
      open
      onOpenChange={(x) => !x && onClose()}
      title={deal.id ? t('edit') : t('new')}
      className="max-w-2xl"
      footer={
        <>
          {deal.id ? (
            <Button variant="quietDanger" icon={Trash2} className="me-auto" onClick={() => setAsk(true)}>
              {t('archive')}
            </Button>
          ) : null}
          <Button busy={save.isPending} disabled={!valid} onClick={submit}>
            {tc('save')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label={t('nameEn')} hint={t('nameHint')} value={f.nameEn} maxLength={120} onChange={(e) => setF({ ...f, nameEn: e.target.value })} />
        <TextField label={t('nameUr')} dir="rtl" lang="ur" value={f.nameUr} maxLength={120} onChange={(e) => setF({ ...f, nameUr: e.target.value })} />
        <TextField label={t('percent')} hint={t('percentHint')} inputMode="decimal" value={f.percent} onChange={(e) => setF({ ...f, percent: e.target.value.replace(/[^\d.]/g, '').slice(0, 4) })} />
        <div className="flex items-end">
          <Toggle label={t('active')} hint={t('activeHint')} checked={f.active} onChange={(active) => setF({ ...f, active })} />
        </div>

        <fieldset className="sm:col-span-2">
          <legend className="mb-1 font-semibold">{t('when')}</legend>
          <p className="mb-2 text-sm text-muted">{t('daysHint')}</p>
          <div className="flex flex-wrap gap-2">
            {WEEKDAYS.map((d) => {
              const on = f.days.includes(d);
              return (
                <button key={d} type="button" aria-pressed={on} onClick={() => setF({ ...f, days: on ? f.days.filter((x) => x !== d) : WEEKDAYS.filter((x) => f.days.includes(x) || x === d) })} className={chip(on)}>
                  {t(`days.${d}`)}
                </button>
              );
            })}
          </div>
          <div className="mt-3 flex flex-wrap items-end gap-3">
            <Toggle label={t('allDay')} checked={f.allDay} onChange={(allDay) => setF({ ...f, allDay })} />
            {f.allDay ? null : (
              <>
                <TextField label={t('from')} type="time" className="w-36" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} />
                <TextField label={t('to')} type="time" className="w-36" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} />
              </>
            )}
          </div>
        </fieldset>

        <fieldset className="sm:col-span-2">
          <legend className="mb-1 font-semibold">{t('categories')}</legend>
          <div className="flex flex-wrap gap-2">
            {c.categories.map((k) => {
              const on = cats.includes(k.id);
              return (
                <button key={k.id} type="button" aria-pressed={on} onClick={() => setCats(on ? cats.filter((x) => x !== k.id) : [...cats, k.id])} className={chip(on)}>
                  {pick(locale, k.nameEn, k.nameUr)}
                </button>
              );
            })}
          </div>
        </fieldset>

        <fieldset className="sm:col-span-2">
          <legend className="mb-1 font-semibold">{t('items')}</legend>
          <p className="mb-2 text-sm text-muted">{t('itemsHint')}</p>
          <div className="flex flex-wrap items-center gap-2">
            {items.map((id) => {
              const x = c.items.find((i) => i.id === id);
              return (
                <button key={id} type="button" aria-pressed onClick={() => setItems(items.filter((i) => i !== id))} className={chip(true)}>
                  {x ? pick(locale, x.nameEn, x.nameUr) : '…'} ×
                </button>
              );
            })}
            <Select aria-label={t('addItem')} className="max-w-64" value="" onChange={(e) => e.target.value && setItems([...items, e.target.value])}>
              <option value="">{t('addItem')}</option>
              {c.items
                .filter((i) => !items.includes(i.id))
                .map((i) => (
                  <option key={i.id} value={i.id}>
                    {pick(locale, i.nameEn, i.nameUr)}
                  </option>
                ))}
            </Select>
          </div>
        </fieldset>
        {deal.id ? null : <Toggle label={t('branchOnly')} hint={t('branchOnlyHint')} checked={f.branchOnly} onChange={(branchOnly) => setF({ ...f, branchOnly })} />}
      </div>
      <ConfirmDialog open={ask} onOpenChange={setAsk} title={t('archive')} body={t('archiveBody')} confirmLabel={t('archive')} danger busy={archive.isPending} onConfirm={() => archive.mutateAsync({ id: deal.id! }).then(onClose, fail)} />
    </Modal>
  );
}
