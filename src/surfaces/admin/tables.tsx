'use client';

import { Copy, Pencil, Plus, Printer, QrCode, RefreshCw, ShoppingBag, Trash2 } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import Link from 'next/link';
import { useEffect, useState } from 'react';

import { Button, cn, ConfirmDialog, EmptyState, ErrorNote, Field, IconButton, Modal, PageHeader, Select, SkeletonList, TextField, Toggle } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useErrorText, useStaffApi, useStaffCommand, useStaffQuery, type Json } from '@/core/client/api';
import type { StaffOutput } from '@/core/client/types';
import { pick } from '@/core/i18n';

type List = Json<StaffOutput<'tables.list'>>;
type TableRow = List['tables'][number];
type Area = List['areas'][number];
const CHANGED = ['tables.list' as const];

export const guestUrl = (token: string) => `${window.location.origin}/t/${token}`;

/** Error correction M keeps the code readable on a worn table tent. */
async function qrSvg(text: string): Promise<string> {
  const QR = (await import('qrcode')).default;
  return QR.toString(text, { type: 'svg', errorCorrectionLevel: 'M', margin: 1 });
}
function save(name: string, href: string) {
  const a = document.createElement('a');
  a.href = href;
  a.download = name;
  a.click();
}

export function QrImage({ text, className, alt }: { text: string; className?: string; alt: string }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    let live = true;
    void qrSvg(text).then((s) => live && setSrc(`data:image/svg+xml;utf8,${encodeURIComponent(s)}`));
    return () => {
      live = false;
    };
  }, [text]);
  return src ? <img src={src} alt={alt} className={className} /> : <span className={cn('block bg-sunk', className)} aria-hidden />;
}

export function TablesAdmin() {
  const t = useTranslations('admin.tables');
  const locale = useLocale();
  const api = useStaffApi();
  const errText = useErrorText();
  const q = useStaffQuery('tables.list');
  const [area, setArea] = useState<Partial<Area> | null>(null);
  const [adding, setAdding] = useState(false);
  const [table, setTable] = useState<TableRow | null>(null);
  if (q.isPending) return <SkeletonList />;
  if (!q.data) return <ErrorNote message={errText(q.error)} onRetry={() => void q.refetch()} />;
  const { areas, tables } = q.data;
  return (
    <>
      <PageHeader title={t('title')} hint={t('hint')}>
        <Button variant="secondary" icon={Plus} onClick={() => setArea({})}>
          {t('addArea')}
        </Button>
        {areas.length ? (
          <Button variant="secondary" icon={Plus} onClick={() => setAdding(true)}>
            {t('addTables')}
          </Button>
        ) : null}
        {tables.length ? (
          <Link href={`/app/${api.org}/${api.branch}/qr-sheet`} className="press inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand px-4 font-semibold text-on-brand">
            <Printer className="size-5" aria-hidden />
            {t('printSheet')}
          </Link>
        ) : null}
      </PageHeader>
      <TakeawayPoint tables={tables} />
      {areas.length === 0 ? <EmptyState icon={QrCode} title={t('empty')} hint={t('emptyHint')} /> : null}
      <div className="space-y-6">
        {areas.map((a) => (
          <section key={a.id}>
            <div className="mb-2 flex items-center gap-2">
              <h2 className="text-lg font-bold">{pick(locale, a.nameEn, a.nameUr)}</h2>
              <IconButton label={t('areaEdit')} icon={Pencil} className="size-9" onClick={() => setArea(a)} />
            </div>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-2.5">
              {tables
                .filter((x) => x.areaId === a.id)
                .map((x) => (
                  <button key={x.id} type="button" onClick={() => setTable(x)} className={cn('press rounded-2xl border border-line bg-card p-3 text-start', !x.isActive && 'opacity-50')}>
                    <span className="block text-xl font-extrabold">{x.label}</span>
                    <span className="text-sm text-muted">
                      {t('seats')}: {x.seats}
                    </span>
                    {x.token ? null : <span className="block text-sm font-semibold text-s-alert">{t('noQr')}</span>}
                  </button>
                ))}
            </div>
          </section>
        ))}
      </div>
      {area ? <AreaDialog area={area} onClose={() => setArea(null)} /> : null}
      {adding ? <AddTables areas={areas} onClose={() => setAdding(false)} /> : null}
      {table ? <TableDialog table={tables.find((x) => x.id === table.id) ?? table} areas={areas} onClose={() => setTable(null)} /> : null}
    </>
  );
}

function AreaDialog({ area, onClose }: { area: Partial<Area>; onClose: () => void }) {
  const t = useTranslations('admin.tables');
  const tm = useTranslations('admin.menu.category');
  const tc = useTranslations('common');
  const errText = useErrorText();
  const [f, setF] = useState({ nameEn: area.nameEn ?? '', nameUr: area.nameUr ?? '' });
  const save = useStaffCommand('area.save', { invalidate: CHANGED });
  const archive = useStaffCommand('area.archive', { invalidate: CHANGED });
  const fail = (e: unknown) => toast(errText(e), 'error');
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={area.id ? t('areaEdit') : t('areaNew')}
      footer={
        <>
          {area.id ? (
            <Button variant="quietDanger" icon={Trash2} className="me-auto" busy={archive.isPending} onClick={() => archive.mutate({ id: area.id! }, { onSuccess: onClose, onError: fail })}>
              {t('archiveArea')}
            </Button>
          ) : null}
          <Button busy={save.isPending} disabled={!f.nameEn.trim()} onClick={() => save.mutate({ id: area.id, nameEn: f.nameEn.trim(), nameUr: f.nameUr.trim() || null }, { onSuccess: onClose, onError: fail })}>
            {tc('save')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <TextField label={tm('nameEn')} value={f.nameEn} onChange={(e) => setF({ ...f, nameEn: e.target.value })} />
        <TextField label={tm('nameUr')} dir="rtl" lang="ur" value={f.nameUr} onChange={(e) => setF({ ...f, nameUr: e.target.value })} />
      </div>
    </Modal>
  );
}

function AddTables({ areas, onClose }: { areas: Area[]; onClose: () => void }) {
  const t = useTranslations('admin.tables');
  const tc = useTranslations('common');
  const locale = useLocale();
  const errText = useErrorText();
  const [f, setF] = useState({ areaId: areas[0]?.id ?? '', prefix: '', from: 1, count: 6, seats: 4 });
  const create = useStaffCommand('table.create', { invalidate: CHANGED });
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={t('addTables')}
      footer={
        <Button
          busy={create.isPending}
          onClick={() =>
            create.mutate(f, {
              onSuccess: (r) => {
                toast(t('created', { n: r.created }));
                onClose();
              },
              onError: (e) => toast(errText(e), 'error'),
            })
          }
        >
          {tc('add')}
        </Button>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={tc('name')} className="sm:col-span-2">
          {(p) => (
            <Select {...p} value={f.areaId} onChange={(e) => setF({ ...f, areaId: e.target.value })}>
              {areas.map((a) => (
                <option key={a.id} value={a.id}>
                  {pick(locale, a.nameEn, a.nameUr)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <TextField label={t('prefix')} hint={t('prefixHint')} value={f.prefix} maxLength={6} onChange={(e) => setF({ ...f, prefix: e.target.value })} />
        <TextField label={t('first')} type="number" min={0} value={f.from} onChange={(e) => setF({ ...f, from: Number(e.target.value) })} />
        <TextField label={t('count')} type="number" min={1} max={60} value={f.count} onChange={(e) => setF({ ...f, count: Number(e.target.value) })} />
        <TextField label={t('seats')} type="number" min={1} max={40} value={f.seats} onChange={(e) => setF({ ...f, seats: Number(e.target.value) })} />
      </div>
    </Modal>
  );
}

function TableDialog({ table, areas, onClose }: { table: TableRow; areas: Area[]; onClose: () => void }) {
  const t = useTranslations('admin.tables');
  const tc = useTranslations('common');
  const locale = useLocale();
  const errText = useErrorText();
  const [f, setF] = useState({ label: table.label, seats: table.seats, areaId: table.areaId, isActive: table.isActive });
  const [ask, setAsk] = useState(false);
  const update = useStaffCommand('table.update', { invalidate: CHANGED });
  const rotate = useStaffCommand('table.rotateQr', { invalidate: CHANGED });
  const revoke = useStaffCommand('table.revokeQr', { invalidate: CHANGED });
  const fail = (e: unknown) => toast(errText(e), 'error');
  const url = table.token ? guestUrl(table.token) : null;
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={tc('table', { label: table.label })}
      footer={
        <Button busy={update.isPending} disabled={!f.label.trim()} onClick={() => update.mutate({ id: table.id, ...f, label: f.label.trim() }, { onSuccess: onClose, onError: fail })}>
          {tc('save')}
        </Button>
      }
    >
      {url ? (
        <div className="mb-5 flex flex-col items-center gap-3 rounded-2xl bg-sunk p-4">
          <QrImage text={url} alt={`QR: ${tc('table', { label: table.label })}`} className="size-44 rounded-xl bg-white p-2" />
          <div className="flex flex-wrap justify-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              className="min-h-11"
              onClick={async () => {
                const QR = (await import('qrcode')).default;
                save(`table-${table.label}.png`, await QR.toDataURL(url, { width: 1024, margin: 2, errorCorrectionLevel: 'M' }));
              }}
            >
              {t('png')}
            </Button>
            <Button size="sm" variant="secondary" className="min-h-11" onClick={async () => save(`table-${table.label}.svg`, `data:image/svg+xml;utf8,${encodeURIComponent(await qrSvg(url))}`)}>
              {t('svg')}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              icon={Copy}
              className="min-h-11"
              onClick={async () => {
                await navigator.clipboard?.writeText(url);
                toast(tc('copied'));
              }}
            >
              {t('link')}
            </Button>
          </div>
        </div>
      ) : (
        <p className="mb-4 font-semibold text-s-alert">{t('noQr')}</p>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label={t('label')} value={f.label} maxLength={12} onChange={(e) => setF({ ...f, label: e.target.value })} />
        <TextField label={t('seats')} type="number" min={1} max={40} value={f.seats} onChange={(e) => setF({ ...f, seats: Number(e.target.value) })} />
        <Field label={tc('name')}>
          {(p) => (
            <Select {...p} value={f.areaId} onChange={(e) => setF({ ...f, areaId: e.target.value })}>
              {areas.map((a) => (
                <option key={a.id} value={a.id}>
                  {pick(locale, a.nameEn, a.nameUr)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Toggle label={t('active')} checked={f.isActive} onChange={(v) => setF({ ...f, isActive: v })} />
      </div>
      <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-4">
        <Button variant="secondary" icon={RefreshCw} onClick={() => setAsk(true)}>
          {t('rotate')}
        </Button>
        {url ? (
          <Button variant="quietDanger" busy={revoke.isPending} onClick={() => revoke.mutate({ tableId: table.id }, { onError: fail })}>
            {t('revoke')}
          </Button>
        ) : null}
      </div>
      <ConfirmDialog
        open={ask}
        onOpenChange={setAsk}
        title={t('rotateTitle', { label: table.label })}
        body={t('rotateBody')}
        confirmLabel={t('rotate')}
        danger
        busy={rotate.isPending}
        onConfirm={async () => {
          await rotate.mutateAsync({ tableId: table.id }).then(() => toast(t('rotated')), fail);
          setAsk(false);
        }}
      />
    </Modal>
  );
}

/** A4 page of table tents: logo, table, QR, short instructions (§11.6). Urdu lines only where the branch's menu speaks Urdu. */
export function QrSheet({ logo, restaurant, urdu }: { logo: string | null; restaurant: string; urdu: boolean }) {
  const t = useTranslations('admin.sheet');
  const tc = useTranslations('common');
  const errText = useErrorText();
  const q = useStaffQuery('tables.list');
  if (q.isPending) return <SkeletonList className="m-4" />;
  if (!q.data) return <ErrorNote className="m-4" message={errText(q.error)} onRetry={() => void q.refetch()} />;
  const list = q.data.tables.filter((x) => x.token && x.isActive);
  return (
    <div className="bg-white text-black">
      <div className="no-print flex flex-wrap items-center gap-4 border-b border-line bg-card p-4">
        <Button icon={Printer} onClick={() => window.print()}>
          {t('print')}
        </Button>
        <p className="text-muted">{t('hint')}</p>
      </div>
      <div className="qr-sheet" dir="ltr">
        {list.map((x) => (
          <article key={x.id} className="qr-tent">
            <header>
              {logo ? <img src={logo} alt="" /> : null}
              <p className="qr-name">{restaurant}</p>
            </header>
            <QrImage text={guestUrl(x.token!)} alt={tc('table', { label: x.label })} className="qr-code" />
            <p className="qr-table">
              {t('tableEn')} {x.label} {urdu ? <span lang="ur">{t('tableUr')}</span> : null}
            </p>
            <p className="qr-line">{t('scanEn')}</p>
            {urdu ? (
              <p className="qr-line" lang="ur" dir="rtl">
                {t('scanUr')}
              </p>
            ) : null}
            <p className="qr-help">
              {t('helpEn')}
              {urdu ? (
                <span lang="ur" dir="rtl">
                  {t('helpUr')}
                </span>
              ) : null}
            </p>
          </article>
        ))}
      </div>
    </div>
  );
}

/** The takeaway QR (D-60): print it at the counter, or put the link in the Instagram bio. */
function TakeawayPoint({ tables }: { tables: { kind: string; token: string | null }[] }) {
  const t = useTranslations('admin.tables');
  const errText = useErrorText();
  const make = useStaffCommand('floor.takeaway', { invalidate: ['tables.list'] });
  const point = tables.find((x) => x.kind === 'takeaway' && x.token);
  return (
    <div className="mb-6 flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-card p-4 shadow-lift-1">
      <ShoppingBag className="size-6 shrink-0 text-brand-strong" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="font-bold">{t('takeawayTitle')}</p>
        <p className="text-sm text-muted">{point ? t('takeawayHint') : t('takeawayNone')}</p>
        {point ? (
          <p className="mt-1 truncate text-sm font-medium" dir="ltr">
            {guestUrl(point.token!)}
          </p>
        ) : null}
      </div>
      {point ? (
        <Button
          variant="secondary"
          icon={Copy}
          onClick={() =>
            void navigator.clipboard
              ?.writeText(guestUrl(point.token!))
              .then(() => toast(t('takeawayCopied')))
              .catch(() => {})
          }
        >
          {t('takeawayCopy')}
        </Button>
      ) : (
        <Button icon={Plus} busy={make.isPending} onClick={() => make.mutate(undefined, { onError: (e) => toast(errText(e), 'error') })}>
          {t('takeawayMake')}
        </Button>
      )}
    </div>
  );
}
