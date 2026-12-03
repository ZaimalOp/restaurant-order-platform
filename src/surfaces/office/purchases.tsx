'use client';

import { Ban, ChevronDown, Paperclip, Plus, ReceiptText, X } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';

import {
  Button,
  Card,
  cn,
  ConfirmDialog,
  EmptyState,
  ErrorNote,
  Field,
  IconButton,
  Modal,
  MoneyField,
  PageHeader,
  Pill,
  Select,
  SkeletonList,
  TextField,
} from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useErrorText, useStaffCommand, useStaffQuery, type Json } from '@/core/client/api';
import type { StaffOutput } from '@/core/client/types';
import { pick } from '@/core/i18n';
import { formatDay } from '@/core/i18n/dates';
import { formatPaisa } from '@/core/money';
import { PAY_WAY_KEYS, type PayWay } from '@/modules/expenses/client';
import { ReceiptField, type BillReading } from './receipt';
import { freshKey, OFFICE_QUERIES, QtyField, useOpenReceipt, usePeriod, useQty, useToday } from './shared';

type Purchase = Json<StaffOutput<'purchases.list'>>['purchases'][number];
type Stock = Json<StaffOutput<'stock.overview'>>['items'][number];
type Supplier = Json<StaffOutput<'suppliers.list'>>['suppliers'][number];

export interface Draft {
  supplierId?: string | null;
  lines?: { stockItemId: string; quantity: number | null }[];
}

/** Supplier bills (D-68): what came in, what it cost, what was paid on the spot and what is still owed. */
export function Purchases() {
  const t = useTranslations('office');
  const locale = useLocale();
  const errText = useErrorText();
  const qty = useQty();
  const { range, valid, picker } = usePeriod('30');
  const q = useStaffQuery('purchases.list', range, { enabled: valid, staleTime: 15_000 });
  const stock = useStaffQuery('stock.overview');
  const sup = useStaffQuery('suppliers.list');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [voiding, setVoiding] = useState<Purchase | null>(null);
  const cancel = useStaffCommand('purchases.void', { invalidate: OFFICE_QUERIES });
  const openReceipt = useOpenReceipt();
  const items = new Map((stock.data?.items ?? []).map((i) => [i.id, i]));
  const supName = (id: string | null) =>
    id ? (sup.data?.suppliers.find((s) => s.id === id)?.name ?? '—') : t('bills.noSupplier');
  const live = q.data?.purchases.filter((p) => !p.voidedAt) ?? [];
  return (
    <>
      <PageHeader title={t('bills.title')} hint={t('bills.hint')}>
        <Button icon={Plus} onClick={() => setDraft({})} disabled={!stock.data || !sup.data}>
          {t('bills.add')}
        </Button>
      </PageHeader>
      {picker}
      {q.isPending ? (
        <SkeletonList />
      ) : !q.data ? (
        <ErrorNote message={errText(q.error)} onRetry={() => void q.refetch()} />
      ) : (
        <>
          <div className="mb-5 grid gap-3 sm:grid-cols-3">
            <Sum
              label={t('bills.totalBought')}
              value={formatPaisa(
                live.reduce((s, p) => s + p.totalPaisa, 0),
                locale,
              )}
            />
            <Sum
              label={t('bills.paidOnSpot')}
              value={formatPaisa(
                live.reduce((s, p) => s + p.paidPaisa, 0),
                locale,
              )}
            />
            <Sum
              label={t('bills.onCredit')}
              value={formatPaisa(
                live.reduce((s, p) => s + p.totalPaisa - p.paidPaisa, 0),
                locale,
              )}
            />
          </div>
          {!q.data.purchases.length ? (
            <EmptyState icon={ReceiptText} title={t('bills.empty')} hint={t('bills.emptyHint')}>
              <Button icon={Plus} onClick={() => setDraft({})} disabled={!stock.data || !sup.data}>
                {t('bills.add')}
              </Button>
            </EmptyState>
          ) : (
            <ul className="space-y-2">
              {q.data.purchases.map((p) => {
                const owed = p.totalPaisa - p.paidPaisa;
                return (
                  <li key={p.id}>
                    <Card className={cn('p-0', p.voidedAt && 'opacity-60')}>
                      <button
                        type="button"
                        aria-expanded={open === p.id}
                        onClick={() => setOpen(open === p.id ? null : p.id)}
                        className="press flex min-h-16 w-full flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-start"
                      >
                        <span className="w-24 shrink-0 text-sm text-muted tnum">
                          {formatDay(p.purchasedOn, locale)}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className={cn('font-semibold', p.voidedAt && 'line-through')}>
                            {supName(p.supplierId)}
                          </span>
                          <span className="block text-sm text-muted">
                            {[
                              p.billNo ? t('bills.billNo', { no: p.billNo }) : null,
                              t('bills.itemsN', { n: p.lines.length }),
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </span>
                        </span>
                        {p.voidedAt ? (
                          <Pill tone="done">{t('voided')}</Pill>
                        ) : owed > 0 ? (
                          <Pill tone="alert">{t('bills.owes', { amount: formatPaisa(owed, locale) })}</Pill>
                        ) : (
                          <Pill tone="ready">{t('bills.paidFull')}</Pill>
                        )}
                        <span className="font-display text-lg font-extrabold tnum">
                          {formatPaisa(p.totalPaisa, locale)}
                        </span>
                        <ChevronDown
                          className={cn('size-5 text-muted transition-transform', open === p.id && 'rotate-180')}
                          aria-hidden
                        />
                      </button>
                      {open === p.id ? (
                        <div className="border-t border-line px-4 py-3">
                          <ul className="divide-y divide-line text-sm">
                            {p.lines.map((l) => {
                              const it = items.get(l.stockItemId);
                              return (
                                <li key={l.stockItemId} className="flex justify-between gap-3 py-1.5">
                                  <span>
                                    {it ? pick(locale, it.nameEn, it.nameUr) : '—'}{' '}
                                    <span className="text-muted">· {it ? qty(l.quantity, it.unit) : l.quantity}</span>
                                  </span>
                                  <span className="tnum">{formatPaisa(l.costPaisa, locale)}</span>
                                </li>
                              );
                            })}
                          </ul>
                          {p.voidedAt ? (
                            <p className="mt-2 text-sm">{t('voidedBecause', { reason: p.voidReason ?? '' })}</p>
                          ) : (
                            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                              <p className="text-sm text-muted">
                                {p.paidPaisa
                                  ? t('bills.paidWith', {
                                      amount: formatPaisa(p.paidPaisa, locale),
                                      way: p.payWay ? t(`payWay.${p.payWay}`) : '',
                                    })
                                  : t('bills.allOnCredit')}
                              </p>
                              <span className="flex flex-wrap gap-2">
                                {p.receiptPath ? (
                                  <Button
                                    size="sm"
                                    variant="secondary"
                                    icon={Paperclip}
                                    onClick={() => void openReceipt('purchases.receipt', p.id)}
                                  >
                                    {t('receipt.viewBill')}
                                  </Button>
                                ) : null}
                                <Button size="sm" variant="quietDanger" icon={Ban} onClick={() => setVoiding(p)}>
                                  {t('bills.void')}
                                </Button>
                              </span>
                            </div>
                          )}
                        </div>
                      ) : null}
                    </Card>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
      {draft && stock.data && sup.data ? (
        <PurchaseDialog
          draft={draft}
          stock={stock.data.items}
          suppliers={sup.data.suppliers}
          onClose={() => setDraft(null)}
        />
      ) : null}
      <ConfirmDialog
        open={Boolean(voiding)}
        onOpenChange={(x) => !x && setVoiding(null)}
        title={t('bills.void')}
        body={t('bills.voidBody')}
        reason={{ label: t('reason'), required: true }}
        confirmLabel={t('void')}
        danger
        busy={cancel.isPending}
        onConfirm={(reason) =>
          cancel.mutateAsync({ id: voiding!.id, reason: reason.trim() }).then(
            () => setVoiding(null),
            (e) => toast(errText(e), 'error'),
          )
        }
      />
    </>
  );
}

function Sum({ label, value }: { label: string; value: string }) {
  return (
    <Card className="p-4">
      <p className="text-sm text-muted">{label}</p>
      <p className="font-display text-2xl font-extrabold tnum">{value}</p>
    </Card>
  );
}

/** A supplier's bill, line by line. The total shown here is a preview; the server adds it up itself. */
export function PurchaseDialog({
  draft,
  stock,
  suppliers,
  onClose,
}: {
  draft: Draft;
  stock: Stock[];
  suppliers: Supplier[];
  onClose: () => void;
}) {
  const t = useTranslations('office');
  const tc = useTranslations('common');
  const locale = useLocale();
  const errText = useErrorText();
  const today = useToday();
  const add = useStaffCommand('purchases.add', { invalidate: OFFICE_QUERIES });
  const [key] = useState(freshKey);
  const [receipt, setReceipt] = useState<string | null>(null);
  const [f, setF] = useState({
    supplierId: draft.supplierId ?? '',
    billNo: '',
    purchasedOn: today,
    payWay: 'cash' as PayWay,
    note: '',
  });
  const [lines, setLines] = useState<
    { n: number; stockItemId: string; quantity: number | null; cost: number | null }[]
  >(
    (draft.lines?.length ? draft.lines : [{ stockItemId: '', quantity: null }]).map((l, n) => ({
      n,
      stockItemId: l.stockItemId,
      quantity: l.quantity,
      cost: null,
    })),
  );
  const total = lines.reduce((s, l) => s + (l.cost ?? 0), 0);
  /** The AI's reading of the bill photo fills the form (D-74); lines it could not match stay for the person. */
  const fillBill = (r: BillReading) => {
    const said = (r.supplier ?? '').toLowerCase();
    const match = said
      ? suppliers.find(
          (x) => !x.archivedAt && (said.includes(x.name.toLowerCase()) || x.name.toLowerCase().includes(said)),
        )
      : undefined;
    setF((x) => ({
      ...x,
      supplierId: x.supplierId || match?.id || '',
      billNo: x.billNo || r.billNo || '',
      purchasedOn: r.date && r.date <= today ? r.date : x.purchasedOn,
    }));
    const merged = new Map<string, { quantity: number | null; cost: number | null }>();
    for (const l of r.lines) {
      if (!l.stockItemId) continue;
      const m = merged.get(l.stockItemId) ?? { quantity: 0, cost: 0 };
      merged.set(l.stockItemId, {
        quantity: l.quantity === null || m.quantity === null ? null : m.quantity + l.quantity,
        cost: l.costPaisa === null || m.cost === null ? null : m.cost + l.costPaisa,
      });
    }
    if (!merged.size) return;
    const base = Math.max(...lines.map((x) => x.n)) + 1;
    setLines(
      [...merged].map(([stockItemId, v], k) => ({ n: base + k, stockItemId, quantity: v.quantity, cost: v.cost })),
    );
  };
  const [paid, setPaid] = useState<number | null>(null);
  const paidNow = f.supplierId ? (paid ?? total) : total;
  const unit = (id: string) => stock.find((i) => i.id === id)?.unit ?? 'g';
  const ids = lines.map((l) => l.stockItemId).filter(Boolean);
  const ok =
    lines.length > 0 &&
    lines.every((l) => l.stockItemId && l.quantity && l.quantity > 0 && l.cost !== null) &&
    new Set(ids).size === ids.length &&
    paidNow <= total &&
    f.purchasedOn <= today;
  const set = (n: number, patch: Partial<(typeof lines)[number]>) =>
    setLines(lines.map((l) => (l.n === n ? { ...l, ...patch } : l)));
  return (
    <Modal
      open
      onOpenChange={(x) => !x && onClose()}
      title={t('bills.add')}
      hint={t('bills.addHint')}
      className="max-w-3xl"
      footer={
        <Button
          busy={add.isPending}
          disabled={!ok}
          onClick={() =>
            add.mutate(
              {
                supplierId: f.supplierId || null,
                billNo: f.billNo.trim() || null,
                purchasedOn: f.purchasedOn,
                lines: lines.map((l) => ({
                  stockItemId: l.stockItemId,
                  quantity: l.quantity ?? 0,
                  costPaisa: l.cost ?? 0,
                })),
                paidPaisa: paidNow,
                payWay: paidNow > 0 ? f.payWay : null,
                note: f.note.trim() || null,
                idempotencyKey: key,
                receiptUpload: receipt,
              },
              { onSuccess: () => (toast(t('bills.saved')), onClose()), onError: (e) => toast(errText(e), 'error') },
            )
          }
        >
          {t('bills.save', { total: formatPaisa(total, locale) })}
        </Button>
      }
    >
      <div className="mb-4">
        <ReceiptField upload={receipt} onUpload={setReceipt} onReadBill={fillBill} />
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label={t('bills.supplier')}>
          {(p) => (
            <Select {...p} value={f.supplierId} onChange={(e) => setF({ ...f, supplierId: e.target.value })}>
              <option value="">{t('bills.noSupplier')}</option>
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
        <TextField
          label={t('bills.billNoLabel')}
          hint={t('optional')}
          value={f.billNo}
          maxLength={40}
          onChange={(e) => setF({ ...f, billNo: e.target.value })}
        />
        <TextField
          label={t('date')}
          type="date"
          max={today}
          value={f.purchasedOn}
          onChange={(e) => setF({ ...f, purchasedOn: e.target.value })}
        />
      </div>

      <div className="mt-4 space-y-2">
        {lines.map((l) => (
          <Card key={l.n} className="flex flex-wrap items-end gap-2 p-3">
            <Field label={t('bills.item')} className="min-w-44 flex-1">
              {(p) => (
                <Select {...p} value={l.stockItemId} onChange={(e) => set(l.n, { stockItemId: e.target.value })}>
                  <option value="">—</option>
                  {stock.map((i) => (
                    <option key={i.id} value={i.id} disabled={ids.includes(i.id) && i.id !== l.stockItemId}>
                      {pick(locale, i.nameEn, i.nameUr)}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <QtyField
              key={`${l.n}:${unit(l.stockItemId)}`}
              label={t('bills.qty')}
              unit={unit(l.stockItemId)}
              value={l.quantity}
              onValue={(quantity) => set(l.n, { quantity })}
              className="w-36"
            />
            <MoneyField
              label={t('bills.lineCost')}
              value={l.cost}
              onValue={(cost) => set(l.n, { cost })}
              className="w-40"
            />
            <IconButton
              label={tc('remove')}
              icon={X}
              disabled={lines.length === 1}
              onClick={() => setLines(lines.filter((x) => x.n !== l.n))}
            />
          </Card>
        ))}
        <Button
          size="sm"
          variant="secondary"
          icon={Plus}
          className="min-h-11"
          disabled={!stock.length}
          onClick={() =>
            setLines([
              ...lines,
              { n: Math.max(...lines.map((x) => x.n)) + 1, stockItemId: '', quantity: null, cost: null },
            ])
          }
        >
          {t('bills.addLine')}
        </Button>
        {!stock.length ? <p className="text-sm text-muted">{t('bills.needItems')}</p> : null}
      </div>

      <div className="mt-5 grid gap-4 rounded-xl bg-sunk p-4 sm:grid-cols-3">
        <div>
          <p className="text-sm text-muted">{t('bills.total')}</p>
          <p className="font-display text-2xl font-extrabold tnum">{formatPaisa(total, locale)}</p>
        </div>
        {f.supplierId ? (
          <MoneyField
            label={t('bills.paidNow')}
            hint={t('bills.paidNowHint', { owed: formatPaisa(Math.max(0, total - paidNow), locale) })}
            value={paidNow}
            onValue={setPaid}
          />
        ) : (
          <p className="text-sm text-muted sm:col-span-1">{t('bills.cashOnly')}</p>
        )}
        {paidNow > 0 ? (
          <Field label={t('expenses.paidBy')}>
            {(p) => (
              <Select {...p} value={f.payWay} onChange={(e) => setF({ ...f, payWay: e.target.value as PayWay })}>
                {PAY_WAY_KEYS.map((w) => (
                  <option key={w} value={w}>
                    {t(`payWay.${w}`)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        ) : null}
      </div>
      {paidNow > total ? <p className="mt-2 text-sm font-semibold text-s-alert">{t('bills.paidTooMuch')}</p> : null}
    </Modal>
  );
}
