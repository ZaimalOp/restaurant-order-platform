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
import { useDates, useMoney, useRegion, useRoundMoney, useToday } from '@/core/region/client';
import { addDays } from '@/core/time';
import { costOf, toReorder, WASTE_REASON_KEYS, type WasteReason } from '@/modules/inventory/client';
import { PurchaseDialog, type Draft } from './purchases';
import { OFFICE_QUERIES, QtyField, usePeriod, useQty } from './shared';
import { waNumber } from './suppliers';

type Data = Json<StaffOutput<'stock.overview'>>;
type Item = Data['items'][number];
type Supplier = Json<StaffOutput<'suppliers.list'>>['suppliers'][number];
type View = 'levels' | 'reorder' | 'plan' | 'prices' | 'count' | 'history';

/** Stock for the owner (D-68): what is on the shelf and what it is worth, what to buy, a full count, and history. */
export function StockOffice() {
  const money = useMoney();
  const t = useTranslations('office');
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
          <p className="font-display text-3xl font-extrabold tnum">{money(value)}</p>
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
          { value: 'plan', label: t('plan.tab') },
          { value: 'prices', label: t('prices.tab') },
          { value: 'count', label: t('stock.count') },
          { value: 'history', label: t('stock.history') },
        ]}
      />
      {!d.items.length ? (
        <EmptyState icon={Boxes} title={t('stock.empty')} hint={t('stock.emptyHint')} />
      ) : view === 'levels' ? (
        <Levels d={d} suppliers={sup.data.suppliers} />
      ) : view === 'prices' ? (
        <Prices />
      ) : view === 'plan' ? (
        <PlanAhead items={d.items} suppliers={sup.data.suppliers} onDeliver={setDraft} />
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
  const money = useMoney();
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
            <Td className="text-end tnum">{money(i.valuePaisa)}</Td>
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
  const money = useMoney();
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
              ? t('stock.worthIs', { amount: money(costOf(amount, item.costPer1000Paisa)) })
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
  needs,
}: {
  items: Item[];
  suppliers: Supplier[];
  onDeliver: (d: Draft) => void;
  /** How much to buy of each, when it comes from a forecast (D-73) rather than the order-up-to level. */
  needs?: Map<string, number>;
}) {
  const money = useMoney();
  const t = useTranslations('office');
  const locale = useLocale();
  const qty = useQty();
  const { country } = useRegion();
  const me = useStaffQuery('me.branch', undefined, { staleTime: 60_000 });
  if (!items.length)
    return <EmptyState icon={ClipboardCheck} title={t('stock.nothingToBuy')} hint={t('stock.nothingToBuyHint')} />;
  const groups = new Map<string, Item[]>();
  for (const i of items) groups.set(i.supplierId ?? '', [...(groups.get(i.supplierId ?? '') ?? []), i]);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {[...groups].map(([supplierId, list]) => {
        const s = suppliers.find((x) => x.id === supplierId);
        const lines = list.map((i) => ({ i, need: needs?.get(i.id) ?? toReorder(i.onHand, i.parLevel, i.lowAt) }));
        const text = [
          t('stock.orderGreeting', { name: s?.name ?? '' }),
          t('stock.orderFrom', { restaurant: me.data?.org.name ?? '', branch: me.data?.branch.name ?? '' }),
          '',
          ...lines.map(({ i, need }) => `• ${i.nameEn}: ${qty(need, i.unit)}`),
          '',
          t('stock.orderThanks'),
        ].join('\n');
        const wa = waNumber(s?.phone ?? null, country);
        return (
          <Card key={supplierId || 'none'} className="p-4">
            <div className="mb-3 flex items-start justify-between gap-2">
              <div>
                <h3 className="font-display text-lg font-bold">{s?.name ?? t('stock.noSupplierYet')}</h3>
                {!s ? <p className="text-sm text-muted">{t('stock.noSupplierHint')}</p> : null}
              </div>
              {s?.owedPaisa ? (
                <Pill tone="alert">{t('bills.owes', { amount: money(s.owedPaisa) })}</Pill>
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
  const money = useMoney();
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
              missing: money(result.missing),
              found: money(result.found),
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
                {has && dq ? money(worth(i)) : '—'}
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
              {t('stock.missingWorth', { amount: money(missing) })}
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
  const dates = useDates();
  const money = useMoney();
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
                <Td className="whitespace-nowrap text-sm text-muted tnum">{dates.dateTime(m.at)}</Td>
                <Td className="font-medium">{it ? pick(locale, it.nameEn, it.nameUr) : '—'}</Td>
                <Td>
                  {t(`move.${m.kind}`)}
                  {m.reason ? <span className="text-muted"> · {t(`wasteReason.${m.reason}`)}</span> : null}
                  {m.note ? <span className="block text-sm text-muted">{m.note}</span> : null}
                </Td>
                <Td className={cn('tnum', m.quantity < 0 ? 'text-s-alert' : 'text-s-ready')}>
                  {it ? qty(m.quantity, it.unit) : m.quantity}
                </Td>
                <Td className="text-end tnum">{money(m.costPaisa)}</Td>
              </tr>
            );
          })}
        </Table>
      )}
    </div>
  );
}

/** Buying in amounts a supplier sells: grams and millilitres up to the next half kilo or litre. */
const buyable = (n: number, unit: string) => (unit === 'pc' ? Math.ceil(n) : Math.ceil(n / 500) * 500);

/**
 * Plan ahead (D-73): what a coming day will probably sell, what that needs from the shelf, and what to order now,
 * grouped by supplier. Worked out from the same weekday in the last four weeks and the recent trend.
 */
function PlanAhead({
  items,
  suppliers,
  onDeliver,
}: {
  items: Item[];
  suppliers: Supplier[];
  onDeliver: (d: Draft) => void;
}) {
  const whole = useRoundMoney();
  const t = useTranslations('office.plan');
  const locale = useLocale();
  const errText = useErrorText();
  const qty = useQty();
  const today = useToday();
  const [date, setDate] = useState(addDays(today, 1));
  const [days, setDays] = useState(1);
  const q = useStaffQuery('office.forecast', { date, days }, { staleTime: 60_000 });
  const f = q.data;
  const short = f ? f.ingredients.filter((x) => x.short > 0) : [];
  const needs = new Map(short.map((x) => [x.id, buyable(x.short, x.unit)]));
  const byId = new Map(items.map((i) => [i.id, i]));
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end gap-3">
        <TextField
          label={t('day')}
          type="date"
          value={date}
          min={today}
          onChange={(e) => e.target.value && setDate(e.target.value)}
          className="w-48"
        />
        <Field label={t('days')} className="w-44">
          {(p) => (
            <Select {...p} value={days} onChange={(e) => setDays(Number(e.target.value))}>
              {[1, 2, 3, 7].map((n) => (
                <option key={n} value={n}>
                  {t('daysN', { n })}
                </option>
              ))}
            </Select>
          )}
        </Field>
        {f ? (
          <p className="pb-2 text-sm text-muted">{t('basis', { trend: Math.round((f.trendBps - 10_000) / 100) })}</p>
        ) : null}
      </div>
      {q.isPending ? (
        <SkeletonList rows={3} />
      ) : !f ? (
        <ErrorNote message={errText(q.error)} onRetry={() => void q.refetch()} />
      ) : !f.dishes.length ? (
        <EmptyState icon={ClipboardCheck} title={t('noHistory')} hint={t('noHistoryHint')} />
      ) : (
        <>
          <div className="grid gap-5 lg:grid-cols-[2fr_3fr]">
            <Card className="p-4">
              <h3 className="mb-1 font-display text-lg font-bold">{t('dishes')}</h3>
              <p className="mb-3 text-sm text-muted">{t('dishesHint')}</p>
              <ol className="divide-y divide-line text-sm">
                {f.dishes.slice(0, 15).map((x) => (
                  <li key={x.id} className="flex justify-between gap-3 py-1.5">
                    <span className="font-medium">{pick(locale, x.name, x.nameUr)}</span>
                    <span className="font-semibold tnum">{t('portions', { n: x.expected })}</span>
                  </li>
                ))}
              </ol>
            </Card>
            <Card className="p-4">
              <h3 className="mb-1 font-display text-lg font-bold">{t('ingredients')}</h3>
              <p className="mb-3 text-sm text-muted">{t('ingredientsHint')}</p>
              <Table head={[t('item'), t('needed'), t('leftBefore'), t('short')]}>
                {f.ingredients.slice(0, 20).map((x) => (
                  <tr key={x.id}>
                    <Td className="font-medium">{pick(locale, x.nameEn, x.nameUr)}</Td>
                    <Td className="tnum">{qty(x.needed, x.unit)}</Td>
                    <Td className={cn('tnum', x.leftBefore < 0 && 'text-s-alert')}>
                      {qty(Math.max(0, x.leftBefore), x.unit)}
                    </Td>
                    <Td className={cn('tnum', x.short > 0 ? 'font-bold text-s-alert' : 'text-s-ready')}>
                      {x.short > 0 ? qty(x.short, x.unit) : t('enough')}
                    </Td>
                  </tr>
                ))}
              </Table>
            </Card>
          </div>
          <section aria-label={t('order')}>
            <h3 className="mb-1 font-display text-lg font-bold">{t('order')}</h3>
            <p className="mb-3 text-sm text-muted">
              {short.length
                ? t('orderHint', {
                    cost: whole(short.reduce((n, x) => n + x.costPaisa, 0)),
                  })
                : t('orderNone')}
            </p>
            {short.length ? (
              <Reorder
                items={short.map((x) => byId.get(x.id)).filter((x): x is Item => Boolean(x))}
                suppliers={suppliers}
                onDeliver={onDeliver}
                needs={needs}
              />
            ) : null}
          </section>
        </>
      )}
    </div>
  );
}

/**
 * What each ingredient has cost on supplier bills (D-74): the latest price, the change on the delivery before,
 * the range, and who has been cheapest. Biggest rises first.
 */
function Prices() {
  const money = useMoney();
  const whole = useRoundMoney();
  const t = useTranslations('office.prices');
  const locale = useLocale();
  const errText = useErrorText();
  const [days, setDays] = useState(90);
  const q = useStaffQuery('office.prices', { days }, { staleTime: 60_000 });
  // Pieces read best one at a time (Rs 31 an egg); kilos and litres without small change.
  const priceOf = (p: number, unit: string) =>
    t(`per.${unit}`, {
      price: unit === 'pc' ? money(Math.round(p / 1000)) : whole(p),
    });
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <p className="max-w-2xl text-sm text-muted">{t('hint')}</p>
        <Field label={t('period')} className="w-44">
          {(p) => (
            <Select {...p} value={days} onChange={(e) => setDays(Number(e.target.value))}>
              {[30, 90, 180, 365].map((n) => (
                <option key={n} value={n}>
                  {t('lastDays', { n })}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>
      {q.isPending ? (
        <SkeletonList rows={3} />
      ) : !q.data ? (
        <ErrorNote message={errText(q.error)} onRetry={() => void q.refetch()} />
      ) : !q.data.items.length ? (
        <EmptyState icon={Boxes} title={t('empty')} hint={t('emptyHint')} />
      ) : (
        <Table head={[t('item'), t('last'), t('change'), t('range'), t('cheapest')]}>
          {q.data.items.map((x) => {
            const up = (x.changeBps ?? 0) > 0;
            const best = x.suppliers[0];
            return (
              <tr key={x.id}>
                <Td className="font-medium">{pick(locale, x.nameEn, x.nameUr)}</Td>
                <Td>
                  <span className="font-semibold tnum">{priceOf(x.last.per1000Paisa, x.unit)}</span>
                  <span className="block text-sm text-muted">
                    {[x.last.supplier, x.last.on].filter(Boolean).join(' · ')}
                  </span>
                </Td>
                <Td
                  className={cn(
                    'font-semibold tnum',
                    x.changeBps === null
                      ? 'text-muted'
                      : (x.changeBps ?? 0) >= 1000
                        ? 'text-s-alert'
                        : up
                          ? 'text-s-prep'
                          : 'text-s-ready',
                  )}
                >
                  {x.changeBps === null ? (
                    '—'
                  ) : (
                    <span dir="ltr">{`${up ? '+' : ''}${(x.changeBps / 100).toFixed(0)}%`}</span>
                  )}
                </Td>
                <Td className="text-sm tnum">
                  {x.lowPaisa === x.highPaisa
                    ? priceOf(x.lowPaisa, x.unit)
                    : `${priceOf(x.lowPaisa, x.unit)} – ${priceOf(x.highPaisa, x.unit)}`}
                </Td>
                <Td className="text-sm">
                  {best ? (
                    <>
                      <span className="font-medium">{best.supplier ?? t('noSupplier')}</span>
                      <span className="block text-muted tnum">
                        {t('average', { price: priceOf(best.averagePaisa, x.unit), n: best.bills })}
                      </span>
                    </>
                  ) : (
                    '—'
                  )}
                </Td>
              </tr>
            );
          })}
        </Table>
      )}
    </div>
  );
}
