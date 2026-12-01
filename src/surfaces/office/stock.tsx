'use client';

import { Boxes, ClipboardCheck, MessageCircle, PackagePlus, Settings2, Trash2 } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';

import {
  Button,
  Card,
  cn,
  EmptyState,
  ErrorNote,
  Field,
  IconButton,
  Modal,
  PageHeader,
  Pill,
  Segmented,
  Select,
  SkeletonList,
  Table,
  Td,
  TextField,
} from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useErrorText, useStaffCommand, useStaffQuery, type Json } from '@/core/client/api';
import type { StaffOutput } from '@/core/client/types';
import { pick } from '@/core/i18n';
import { formatDateTime } from '@/core/i18n/dates';
import { formatPaisa } from '@/core/money';
import { costOf, toReorder, WASTE_REASON_KEYS, type WasteReason } from '@/modules/inventory/client';
import { PurchaseDialog, type Draft } from './purchases';
import { OFFICE_QUERIES, QtyField, usePeriod, useQty } from './shared';
import { waNumber } from './suppliers';

type Data = Json<StaffOutput<'stock.overview'>>;
type Item = Data['items'][number];
type Supplier = Json<StaffOutput<'suppliers.list'>>['suppliers'][number];
type View = 'levels' | 'reorder' | 'count' | 'history';

/** Stock for the owner (D-68): what is on the shelf and what it is worth, what to buy, a full count, and history. */
export function StockOffice() {
  const t = useTranslations('office');
  const locale = useLocale();
  const errText = useErrorText();
  const q = useStaffQuery('stock.overview');
  const sup = useStaffQuery('suppliers.list');
  const [view, setView] = useState<View>('levels');
  const [draft, setDraft] = useState<Draft | null>(null);
  if (q.isPending || sup.isPending) return <SkeletonList />;
  if (!q.data || !sup.data)
    return <ErrorNote message={errText(q.error ?? sup.error)} onRetry={() => void (q.refetch(), sup.refetch())} />;
  const d = q.data;
  const value = d.items.reduce((s, i) => s + i.valuePaisa, 0);
  const reorder = d.items.filter((i) => toReorder(i.onHand, i.parLevel, i.lowAt) > 0);
  return (
    <>
      <PageHeader title={t('stock.title')} hint={t('stock.hint')}>
        <Button icon={PackagePlus} onClick={() => setDraft({})} disabled={!d.items.length}>
          {t('stock.delivery')}
        </Button>
      </PageHeader>
      <div className="mb-5 grid gap-3 sm:grid-cols-3">
        <Card className="p-4">
          <p className="text-sm text-muted">{t('stock.value')}</p>
          <p className="font-display text-3xl font-extrabold tnum">{formatPaisa(value, locale)}</p>
        </Card>
        <Card className="p-4">
          <p className="text-sm text-muted">{t('stock.lowNow')}</p>
          <p className={cn('font-display text-3xl font-extrabold tnum', d.items.some((i) => i.low) && 'text-s-alert')}>
            {d.items.filter((i) => i.low).length}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-sm text-muted">{t('stock.toBuy')}</p>
          <p className="font-display text-3xl font-extrabold tnum">{reorder.length}</p>
        </Card>
      </div>
      <Segmented
        className="mb-4 w-full max-w-xl"
        label={t('stock.title')}
        value={view}
        onChange={setView}
        options={[
          { value: 'levels', label: t('stock.levels') },
          { value: 'reorder', label: t('stock.reorder'), count: reorder.length || undefined },
          { value: 'count', label: t('stock.count') },
          { value: 'history', label: t('stock.history') },
        ]}
      />
      {!d.items.length ? (
        <EmptyState icon={Boxes} title={t('stock.empty')} hint={t('stock.emptyHint')} />
      ) : view === 'levels' ? (
        <Levels d={d} suppliers={sup.data.suppliers} />
      ) : view === 'reorder' ? (
        <Reorder items={reorder} suppliers={sup.data.suppliers} onDeliver={setDraft} />
      ) : view === 'count' ? (
        <CountSheet items={d.items} />
      ) : (
        <History items={d.items} />
      )}
      {draft ? (
        <PurchaseDialog draft={draft} stock={d.items} suppliers={sup.data.suppliers} onClose={() => setDraft(null)} />
      ) : null}
    </>
  );
}

function Levels({ d, suppliers }: { d: Data; suppliers: Supplier[] }) {
  const t = useTranslations('office');
  const locale = useLocale();
  const qty = useQty();
  const [settings, setSettings] = useState<Item | null>(null);
  const [waste, setWaste] = useState<Item | null>(null);
  const name = new Map(suppliers.map((s) => [s.id, s.name]));
  return (
    <>
      <Table
        head={[
          t('stock.item'),
          t('stock.onHand'),
          t('stock.warnAt'),
          t('stock.orderUpTo'),
          t('stock.usualSupplier'),
          t('stock.worth'),
          '',
        ]}
      >
        {d.items.map((i) => (
          <tr key={i.id}>
            <Td className="font-medium">{pick(locale, i.nameEn, i.nameUr)}</Td>
            <Td className={cn('whitespace-nowrap tnum', i.low && 'font-bold text-s-alert')}>
              {qty(i.onHand, i.unit)}
              {i.low ? (
                <Pill tone="alert" className="ms-2">
                  {t('stock.low')}
                </Pill>
              ) : null}
            </Td>
            <Td className="tnum text-muted">{i.lowAt ? qty(i.lowAt, i.unit) : '—'}</Td>
            <Td className="tnum text-muted">{i.parLevel ? qty(i.parLevel, i.unit) : '—'}</Td>
            <Td>{i.supplierId ? name.get(i.supplierId) : <span className="text-muted">—</span>}</Td>
            <Td className="text-end tnum">{formatPaisa(i.valuePaisa, locale)}</Td>
            <Td>
              <span className="flex justify-end gap-1">
                <IconButton label={`${t('stock.wasteTitle')}: ${i.nameEn}`} icon={Trash2} onClick={() => setWaste(i)} />
                <IconButton
                  label={`${t('stock.settings')}: ${i.nameEn}`}
                  icon={Settings2}
                  onClick={() => setSettings(i)}
                />
              </span>
            </Td>
          </tr>
        ))}
      </Table>
      <p className="mt-3 text-sm text-muted">{t('stock.recipesWhere')}</p>
      {settings ? <SettingsDialog item={settings} suppliers={suppliers} onClose={() => setSettings(null)} /> : null}
      {waste ? <WasteDialog item={waste} onClose={() => setWaste(null)} /> : null}
    </>
  );
}

function SettingsDialog({ item, suppliers, onClose }: { item: Item; suppliers: Supplier[]; onClose: () => void }) {
  const t = useTranslations('office');
  const tc = useTranslations('common');
  const locale = useLocale();
  const errText = useErrorText();
  const save = useStaffCommand('stock.saveItem', { invalidate: OFFICE_QUERIES });
  const [f, setF] = useState({
    lowAt: item.lowAt as number | null,
    parLevel: item.parLevel as number | null,
    supplierId: item.supplierId ?? '',
  });
  return (
    <Modal
      open
      onOpenChange={(x) => !x && onClose()}
      title={pick(locale, item.nameEn, item.nameUr)}
      hint={t('stock.settingsHint')}
      footer={
        <Button
          busy={save.isPending}
          onClick={() =>
            save.mutate(
              {
                id: item.id,
                nameEn: item.nameEn,
                nameUr: item.nameUr,
                unit: item.unit,
                costPer1000Paisa: item.costPer1000Paisa,
                lowAt: f.lowAt ?? 0,
                parLevel: f.parLevel ?? 0,
                supplierId: f.supplierId || null,
              },
              { onSuccess: () => (toast(tc('saved')), onClose()), onError: (e) => toast(errText(e), 'error') },
            )
          }
        >
          {tc('save')}
        </Button>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <QtyField
          label={t('stock.warnAt')}
          hint={t('stock.warnAtHint')}
          unit={item.unit}
          value={f.lowAt}
          onValue={(lowAt) => setF({ ...f, lowAt })}
        />
        <QtyField
          label={t('stock.orderUpTo')}
          hint={t('stock.orderUpToHint')}
          unit={item.unit}
          value={f.parLevel}
          onValue={(parLevel) => setF({ ...f, parLevel })}
        />
        <Field label={t('stock.usualSupplier')} className="sm:col-span-2">
          {(p) => (
            <Select {...p} value={f.supplierId} onChange={(e) => setF({ ...f, supplierId: e.target.value })}>
              <option value="">—</option>
              {suppliers
                .filter((s) => !s.archivedAt)
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
            </Select>
          )}
        </Field>
      </div>
    </Modal>
  );
}

function WasteDialog({ item, onClose }: { item: Item; onClose: () => void }) {
  const t = useTranslations('office');
  const tc = useTranslations('common');
  const locale = useLocale();
  const errText = useErrorText();
  const qty = useQty();
  const move = useStaffCommand('stock.move', { invalidate: OFFICE_QUERIES });
  const [amount, setAmount] = useState<number | null>(null);
  const [reason, setReason] = useState<WasteReason>('expired');
  const [note, setNote] = useState('');
  return (
    <Modal
      open
      onOpenChange={(x) => !x && onClose()}
      title={t('stock.wasteFor', { item: pick(locale, item.nameEn, item.nameUr) })}
      hint={t('stock.onHandNow', { qty: qty(item.onHand, item.unit) })}
      footer={
        <Button
          busy={move.isPending}
          disabled={!amount || amount <= 0}
          onClick={() =>
            move.mutate(
              { stockItemId: item.id, kind: 'waste', quantity: amount ?? 0, reason, note: note.trim() || null },
              { onSuccess: () => (toast(tc('saved')), onClose()), onError: (e) => toast(errText(e), 'error') },
            )
          }
        >
          {t('stock.wasteSave')}
        </Button>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <QtyField
          label={t('stock.thrownAway')}
          unit={item.unit}
          value={amount}
          onValue={setAmount}
          hint={
            amount
              ? t('stock.worthIs', { amount: formatPaisa(costOf(amount, item.costPer1000Paisa), locale) })
              : undefined
          }
        />
        <Field label={t('stock.why')}>
          {(p) => (
            <Select {...p} value={reason} onChange={(e) => setReason(e.target.value as WasteReason)}>
              {WASTE_REASON_KEYS.map((r) => (
                <option key={r} value={r}>
                  {t(`wasteReason.${r}`)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <TextField
          label={t('note')}
          hint={t('optional')}
          value={note}
          maxLength={200}
          onChange={(e) => setNote(e.target.value)}
          className="sm:col-span-2"
        />
      </div>
    </Modal>
  );
}

/** What to buy, grouped by who sells it, ready to send on WhatsApp or to enter as a delivery when it comes. */
function Reorder({
  items,
  suppliers,
  onDeliver,
}: {
  items: Item[];
  suppliers: Supplier[];
  onDeliver: (d: Draft) => void;
}) {
  const t = useTranslations('office');
  const locale = useLocale();
  const qty = useQty();
  const me = useStaffQuery('me.branch', undefined, { staleTime: 60_000 });
  if (!items.length)
    return <EmptyState icon={ClipboardCheck} title={t('stock.nothingToBuy')} hint={t('stock.nothingToBuyHint')} />;
  const groups = new Map<string, Item[]>();
  for (const i of items) groups.set(i.supplierId ?? '', [...(groups.get(i.supplierId ?? '') ?? []), i]);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {[...groups].map(([supplierId, list]) => {
        const s = suppliers.find((x) => x.id === supplierId);
        const lines = list.map((i) => ({ i, need: toReorder(i.onHand, i.parLevel, i.lowAt) }));
        const text = [
          t('stock.orderGreeting', { name: s?.name ?? '' }),
          t('stock.orderFrom', { restaurant: me.data?.org.name ?? '', branch: me.data?.branch.name ?? '' }),
          '',
          ...lines.map(({ i, need }) => `• ${i.nameEn}: ${qty(need, i.unit)}`),
          '',
          t('stock.orderThanks'),
        ].join('\n');
        const wa = waNumber(s?.phone ?? null);
        return (
          <Card key={supplierId || 'none'} className="p-4">
            <div className="mb-3 flex items-start justify-between gap-2">
              <div>
                <h3 className="font-display text-lg font-bold">{s?.name ?? t('stock.noSupplierYet')}</h3>
                {!s ? <p className="text-sm text-muted">{t('stock.noSupplierHint')}</p> : null}
              </div>
              {s?.owedPaisa ? (
                <Pill tone="alert">{t('bills.owes', { amount: formatPaisa(s.owedPaisa, locale) })}</Pill>
              ) : null}
            </div>
            <ul className="mb-4 divide-y divide-line text-sm">
              {lines.map(({ i, need }) => (
                <li key={i.id} className="flex justify-between gap-3 py-1.5">
                  <span>
                    <span className="font-medium">{pick(locale, i.nameEn, i.nameUr)}</span>{' '}
                    <span className="text-muted">· {t('stock.have', { qty: qty(i.onHand, i.unit) })}</span>
                  </span>
                  <span className="font-semibold tnum">{qty(need, i.unit)}</span>
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap gap-2">
              {wa ? (
                <a
                  href={`https://wa.me/${wa}?text=${encodeURIComponent(text)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="press inline-flex min-h-11 items-center gap-2 rounded-xl bg-s-ready px-4 font-semibold text-white"
                >
                  <MessageCircle className="size-5" aria-hidden />
                  {t('stock.sendWhatsapp')}
                </a>
              ) : (
                <Button
                  variant="secondary"
                  onClick={() => void navigator.clipboard?.writeText(text).then(() => toast(t('stock.copied')))}
                >
                  {t('stock.copyOrder')}
                </Button>
              )}
              <Button
                variant="secondary"
                icon={PackagePlus}
                onClick={() =>
                  onDeliver({
                    supplierId: s?.id ?? null,
                    lines: lines.map(({ i, need }) => ({ stockItemId: i.id, quantity: need })),
                  })
                }
              >
                {t('stock.itCame')}
              </Button>
            </div>
          </Card>
        );
      })}
    </div>
  );
}

/** The whole shelf at once: type what is there, see what is missing and what it is worth, save in one go. */
function CountSheet({ items }: { items: Item[] }) {
  const t = useTranslations('office');
  const locale = useLocale();
  const errText = useErrorText();
  const qty = useQty();
  const save = useStaffCommand('stock.count', { invalidate: OFFICE_QUERIES });
  const [counted, setCounted] = useState<Record<string, number | null>>({});
  const [round, setRound] = useState(0);
  const [result, setResult] = useState<{ missing: number; found: number; n: number } | null>(null);
  const filled = items.filter((i) => counted[i.id] !== undefined && counted[i.id] !== null);
  const diff = (i: Item) => (counted[i.id] ?? i.onHand) - i.onHand;
  const worth = (i: Item) => costOf(Math.abs(diff(i)), i.costPer1000Paisa) * Math.sign(diff(i));
  const missing = filled.reduce((s, i) => s + Math.max(0, -worth(i)), 0);
  return (
    <div>
      {result ? (
        <Card className="mb-4 border-s-ready p-4">
          <p className="font-semibold">{t('stock.countSaved', { n: result.n })}</p>
          <p className="text-sm text-muted">
            {t('stock.countResult', {
              missing: formatPaisa(result.missing, locale),
              found: formatPaisa(result.found, locale),
            })}
          </p>
        </Card>
      ) : null}
      <p className="mb-3 text-sm text-muted">{t('stock.countHint')}</p>
      <Table head={[t('stock.item'), t('stock.expected'), t('stock.counted'), t('stock.difference'), t('stock.worth')]}>
        {items.map((i) => {
          const has = counted[i.id] !== undefined && counted[i.id] !== null;
          const dq = diff(i);
          return (
            <tr key={`${round}:${i.id}`}>
              <Td className="font-medium">{pick(locale, i.nameEn, i.nameUr)}</Td>
              <Td className="tnum text-muted">{qty(i.onHand, i.unit)}</Td>
              <Td className="w-44">
                <QtyField
                  label={t('stock.counted')}
                  unit={i.unit}
                  value={null}
                  onValue={(v) => setCounted({ ...counted, [i.id]: v })}
                  className="[&_label]:sr-only"
                />
              </Td>
              <Td
                className={cn('tnum', has && dq < 0 && 'font-semibold text-s-alert', has && dq > 0 && 'text-s-ready')}
              >
                {has ? (dq === 0 ? t('stock.exact') : qty(dq, i.unit)) : '—'}
              </Td>
              <Td className={cn('text-end tnum', has && dq < 0 && 'text-s-alert')}>
                {has && dq ? formatPaisa(worth(i), locale) : '—'}
              </Td>
            </tr>
          );
        })}
      </Table>
      <div className="sticky bottom-3 mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-card/95 p-3 shadow-lift-1 backdrop-blur">
        <p className="text-sm">
          {t('stock.countedN', { n: filled.length, total: items.length })}
          {missing ? (
            <span className="ms-2 font-semibold text-s-alert">
              {t('stock.missingWorth', { amount: formatPaisa(missing, locale) })}
            </span>
          ) : null}
        </p>
        <Button
          icon={ClipboardCheck}
          busy={save.isPending}
          disabled={!filled.length}
          onClick={() =>
            save.mutate(
              { counts: filled.map((i) => ({ stockItemId: i.id, counted: counted[i.id] ?? 0 })) },
              {
                onSuccess: (r) => {
                  setResult({
                    n: r.changes.length,
                    missing: r.changes.reduce((s, c) => s + Math.max(0, -c.valuePaisa), 0),
                    found: r.changes.reduce((s, c) => s + Math.max(0, c.valuePaisa), 0),
                  });
                  setCounted({});
                  setRound(round + 1);
                },
                onError: (e) => toast(errText(e), 'error'),
              },
            )
          }
        >
          {t('stock.saveCount')}
        </Button>
      </div>
    </div>
  );
}

const KINDS = ['all', 'sale', 'receive', 'waste', 'count'] as const;

function History({ items }: { items: Item[] }) {
  const t = useTranslations('office');
  const locale = useLocale();
  const errText = useErrorText();
  const qty = useQty();
  const { range, valid, picker } = usePeriod('30');
  const [item, setItem] = useState('');
  const [kind, setKind] = useState<(typeof KINDS)[number]>('all');
  const kinds =
    kind === 'all' ? null : kind === 'sale' ? (['sale', 'sale_undo', 'item_undo'] as const) : ([kind] as const);
  const q = useStaffQuery(
    'stock.ledger',
    { ...range, stockItemId: item || null, kinds: kinds ? [...kinds] : null },
    { enabled: valid },
  );
  const byId = new Map(items.map((i) => [i.id, i]));
  return (
    <div>
      {picker}
      <div className="mb-4 flex flex-wrap gap-3">
        <Field label={t('stock.item')} className="w-60">
          {(p) => (
            <Select {...p} value={item} onChange={(e) => setItem(e.target.value)}>
              <option value="">{t('stock.allItems')}</option>
              {items.map((i) => (
                <option key={i.id} value={i.id}>
                  {pick(locale, i.nameEn, i.nameUr)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={t('stock.kindLabel')} className="w-52">
          {(p) => (
            <Select {...p} value={kind} onChange={(e) => setKind(e.target.value as (typeof KINDS)[number])}>
              {KINDS.map((k) => (
                <option key={k} value={k}>
                  {t(`move.${k}`)}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>
      {q.isPending ? (
        <SkeletonList />
      ) : !q.data ? (
        <ErrorNote message={errText(q.error)} onRetry={() => void q.refetch()} />
      ) : !q.data.moves.length ? (
        <EmptyState icon={Boxes} title={t('stock.noMoves')} />
      ) : (
        <Table head={[t('stock.when'), t('stock.item'), t('stock.kindLabel'), t('stock.change'), t('stock.worth')]}>
          {q.data.moves.map((m) => {
            const it = byId.get(m.stockItemId);
            return (
              <tr key={m.id}>
                <Td className="whitespace-nowrap text-sm text-muted tnum">{formatDateTime(m.at, locale)}</Td>
                <Td className="font-medium">{it ? pick(locale, it.nameEn, it.nameUr) : '—'}</Td>
                <Td>
                  {t(`move.${m.kind}`)}
                  {m.reason ? <span className="text-muted"> · {t(`wasteReason.${m.reason}`)}</span> : null}
                  {m.note ? <span className="block text-sm text-muted">{m.note}</span> : null}
                </Td>
                <Td className={cn('tnum', m.quantity < 0 ? 'text-s-alert' : 'text-s-ready')}>
                  {it ? qty(m.quantity, it.unit) : m.quantity}
                </Td>
                <Td className="text-end tnum">{formatPaisa(m.costPaisa, locale)}</Td>
              </tr>
            );
          })}
        </Table>
      )}
    </div>
  );
}
