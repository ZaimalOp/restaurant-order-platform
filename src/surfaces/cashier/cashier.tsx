'use client';

import { Banknote, Copy, CreditCard, Gift, HandCoins, Hourglass, Percent, Plus, Printer, ReceiptText, Search, ShoppingBag, Stamp, Wallet, X } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useMemo, useState } from 'react';

import { Roll, useFlip } from '@/components/motion';

import { BILL_TONE, Button, Card, Chit, cn, ConfirmDialog, EmptyState, ErrorNote, Field, IconButton, Input, Modal, MoneyField, ORDER_TONE, Pill, Segmented, Select, SkeletonList, Table, Td, TextField, VISIT_TONE } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useErrorText, useStaffCommand, useStaffQuery, type Json } from '@/core/client/api';
import type { StaffOpName, StaffOutput } from '@/core/client/types';
import { pick } from '@/core/i18n';
import { CURRENCIES, moneyText } from '@/core/money';
import { COUNTRIES } from '@/core/region';
import { useBriefMoney, useMoney, useRegion } from '@/core/region/client';
import { clockText, playAlert, StartShift, useNewIds, useNow, useShift } from '../staff/alerts';
import { OrderPad } from '../staff/order-pad';
import { usePlace } from '../staff/place';
import { StaffShell } from '../staff/shell';

type Board = Json<StaffOutput<'cashier.board'>>;
type Detail = Json<StaffOutput<'visit.detail'>>;
type Bill = NonNullable<Detail['bill']>;
const REFRESH: StaffOpName[] = ['cashier.board', 'visit.detail'];
const newKey = () => `pay-${Date.now().toString(36)}-${crypto.getRandomValues(new Uint32Array(2)).join('-')}`;

export function CashierScreen() {
  return (
    <StaffShell screen="cashier" need="payment.record">
      <Cashier />
    </StaffShell>
  );
}

function Cashier() {
  const t = useTranslations('cashier');
  const errText = useErrorText();
  const board = useStaffQuery('cashier.board');
  const shift = useShift();
  const now = useNow(board.data?.now, 5000);
  const [tab, setTab] = useState<'tables' | 'day'>('tables');
  const [visitId, setVisit] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const ids = useMemo(() => (board.data ? [...board.data.claims.map((c) => c.id), ...board.data.tables.filter((x) => x.status === 'BILL_REQUESTED').map((x) => x.visitId!)] : undefined), [board.data]);
  useNewIds(ids, () => playAlert('task'));

  if (board.isPending) return <SkeletonList className="m-4" />;
  if (!board.data) return <ErrorNote className="m-4" message={errText(board.error)} onRetry={() => void board.refetch()} />;
  const d = board.data;
  return (
    <div className="flex min-h-0 flex-1 flex-col lg:grid lg:h-[calc(100dvh-61px)] lg:grid-cols-[minmax(22rem,30rem)_1fr]">
      <section className={cn('flex min-h-0 flex-col border-line lg:border-e', visitId && 'max-lg:hidden')} aria-label={t('tables')}>
        <div className="space-y-2 border-b border-line bg-card p-3">
          <div className="flex items-center gap-2">
            <Segmented
              label={t('title')}
              className="flex-1"
              value={tab}
              onChange={setTab}
              options={[
                { value: 'tables', label: t('tables') },
                { value: 'day', label: t('dayEnd') },
              ]}
            />
            <StartShift shift={shift} compact />
          </div>
          {tab === 'tables' ? (
            <div className="relative">
              <Search className="pointer-events-none absolute start-3 top-1/2 size-5 -translate-y-1/2 text-muted" aria-hidden />
              <input aria-label={t('searchPlaceholder')} value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('searchPlaceholder')} className="min-h-11 w-full rounded-xl border border-line-strong bg-card ps-10 pe-3" />
            </div>
          ) : null}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          {tab === 'tables' ? (
            <>
              <Claims d={d} now={now} onOpen={setVisit} />
              <TableList d={d} q={q} now={now} selected={visitId} onOpen={setVisit} />
            </>
          ) : (
            <DayEnd />
          )}
        </div>
      </section>
      <section className="min-h-0 overflow-y-auto" aria-live="polite">
        {visitId ? <Visit key={visitId} visitId={visitId} now={now} onBack={() => setVisit(null)} /> : <div className="hidden h-full place-items-center lg:grid"><EmptyState icon={Wallet} title={t('pickTable')} hint={t('pickTableHint')} /></div>}
      </section>
    </div>
  );
}

function Claims({ d, now, onOpen }: { d: Board; now: number; onOpen: (id: string) => void }) {
  const money = useMoney();
  const t = useTranslations('cashier');
  const errText = useErrorText();
  const verify = useStaffCommand('payment.verify', { invalidate: REFRESH });
  const reject = useStaffCommand('payment.reject', { invalidate: REFRESH });
  const [ask, setAsk] = useState<Board['claims'][number] | null>(null);
  if (!d.claims.length) return null;
  return (
    <div className="mb-4">
      <h2 className="mb-2 flex items-center gap-2 font-bold">
        <Hourglass className="hourglass size-5 text-s-hold" aria-hidden />
        {t('claims')}
        <span className="rounded-full bg-s-hold px-2 text-sm text-white tnum">{d.claims.length}</span>
      </h2>
      <div className="space-y-2">
        {d.claims.map((c) => (
          <Card key={c.id} className="enter-drop border-2 border-s-hold p-3 shadow-lift-2">
            <button type="button" className="block w-full text-start font-semibold" onClick={() => c.visitId && onOpen(c.visitId)}>
              {t('claimLine', { table: c.table, amount: money(c.amountPaisa) })}
            </button>
            <p className="mt-0.5 text-sm text-muted">
              {c.claimedAt ? t('claimSince', { time: clockText((now - Date.parse(c.claimedAt)) / 1000) }) : ''}
              {c.reference ? <> · {t('claimRef', { ref: c.reference })}</> : null}
            </p>
            <div className="mt-2 flex gap-2">
              <Button variant="ready" className="flex-1" onClick={() => setAsk(c)}>
                {t('verify')}
              </Button>
              <Button variant="quietDanger" busy={reject.isPending} onClick={() => reject.mutate({ attemptId: c.id, reason: 'Not received' }, { onSuccess: () => toast(t('rejected'), 'info'), onError: (e) => toast(errText(e), 'error') })}>
                {t('notReceived')}
              </Button>
            </div>
          </Card>
        ))}
      </div>
      <ConfirmDialog
        open={ask !== null}
        onOpenChange={(o) => !o && setAsk(null)}
        title={ask ? t('verifyAsk', { amount: money(ask.amountPaisa) }) : ''}
        body={t('verifyBody')}
        confirmLabel={t('verify')}
        busy={verify.isPending}
        onConfirm={async () => {
          try {
            await verify.mutateAsync({ attemptId: ask!.id });
            toast(t('verified'));
          } catch (e) {
            toast(errText(e), 'error');
          }
          setAsk(null);
        }}
      />
    </div>
  );
}

function TableList({ d, q, now, selected, onOpen }: { d: Board; q: string; now: number; selected: string | null; onOpen: (id: string) => void }) {
  const money = useMoney();
  const placeOf = usePlace();
  const t = useTranslations('cashier');
  const tc = useTranslations('common');
  const needle = q.trim().toLowerCase();
  const rank: Record<string, number> = { BILL_REQUESTED: 0, BILL_OPEN: 1, PAID: 2, OPEN: 3, PENDING_APPROVAL: 4 };
  const open = d.tables
    .filter((x) => x.visitId)
    .filter((x) => !needle || x.label.toLowerCase() === needle || x.label.toLowerCase().startsWith(needle) || x.orders.some((n) => String(n) === needle) || String(x.bill?.number ?? '') === needle)
    .sort((a, b) => (rank[a.status ?? ''] ?? 9) - (rank[b.status ?? ''] ?? 9) || Date.parse(a.since ?? '') - Date.parse(b.since ?? ''));
  const flip = useFlip<HTMLUListElement>();
  if (!open.length) return <EmptyState icon={ReceiptText} title={t('noOpen')} hint={t('noOpenHint')} />;
  return (
    <ul ref={flip} className="relative space-y-2">
      {open.map((x) => (
        <li key={x.id} data-flip={x.id}>
          <button
            type="button"
            onClick={() => onOpen(x.visitId!)}
            aria-current={selected === x.visitId}
            className={cn('hover-lift flex w-full items-center gap-3 rounded-2xl border-2 bg-card p-3 text-start shadow-lift-1', selected === x.visitId ? 'border-brand shadow-lift-2' : x.status === 'BILL_REQUESTED' ? 'border-s-alert' : 'border-transparent')}
          >
            <span className="grid h-12 min-w-12 place-items-center rounded-xl bg-sunk px-2 text-xl font-extrabold">{x.takeaway ? <ShoppingBag className="size-6" aria-label={placeOf(x.label, x.takeaway)} /> : x.label}</span>
            <span className="min-w-0 flex-1">
              {x.takeaway ? <span className="block font-bold">{placeOf(x.label, x.takeaway)}</span> : null}
              <Pill tone={VISIT_TONE[x.status ?? ''] ?? 'done'}>{tc(`visit.${x.status}`)}</Pill>
              <span className="mt-1 block text-sm text-muted">
                {x.since ? t('opened', { time: clockText((now - Date.parse(x.since)) / 1000) }) : ''}
                {x.activeOrders ? <> · {t('activeOrders', { n: x.activeOrders })}</> : null}
              </span>
            </span>
            <span className="text-end">
              <span className="block text-lg font-bold tnum">
                <Roll>{money(x.bill && x.bill.status !== 'DRAFT' ? x.bill.totalPaisa - x.bill.paidPaisa : x.runningPaisa)}</Roll>
              </span>
              {x.bill && x.bill.status !== 'DRAFT' ? <span className="text-sm text-muted">{tc('billNumber', { n: x.bill.number })}</span> : null}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function Visit({ visitId, now, onBack }: { visitId: string; now: number; onBack: () => void }) {
  const money = useMoney();
  const placeOf = usePlace();
  const t = useTranslations('cashier');
  const tc = useTranslations('common');
  const locale = useLocale();
  const errText = useErrorText();
  const q = useStaffQuery('visit.detail', { visitId });
  const me = useStaffQuery('me.branch', undefined, { staleTime: 60_000 });
  const [pad, setPad] = useState(false);
  const [cancel, setCancel] = useState<{ orderId: string; n: number; itemId?: string; name?: string } | null>(null);
  const cancelOrder = useStaffCommand('order.cancel', { invalidate: REFRESH });
  const cancelItem = useStaffCommand('order.cancelItem', { invalidate: REFRESH });
  const requestBill = useStaffCommand('visit.requestBill', { invalidate: REFRESH });
  if (q.isPending) return <SkeletonList className="m-4" />;
  if (!q.data) return <ErrorNote className="m-4" message={errText(q.error)} onRetry={() => void q.refetch()} />;
  const d = q.data;
  const perms = new Set(me.data?.permissions ?? []);
  const editable = d.visit.status === 'OPEN' || d.visit.status === 'BILL_REQUESTED';
  return (
    <div className="enter mx-auto max-w-5xl p-4">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <IconButton label={tc('back')} icon={X} onClick={onBack} className="lg:hidden" />
        <h1 className="font-display text-3xl font-extrabold tracking-tight">{placeOf(d.visit.table, d.visit.takeaway)}</h1>
        <Pill tone={VISIT_TONE[d.visit.status] ?? 'done'}>{tc(`visit.${d.visit.status}`)}</Pill>
        <span className="text-sm text-muted">
          {t('opened', { time: clockText((now - Date.parse(d.visit.createdAt)) / 1000) })}
          {d.visit.guestCount ? <> · {t('guests', { n: d.visit.guestCount })}</> : null}
        </span>
        {d.visit.code ? (
          <span className="rounded-lg bg-sunk px-2.5 py-1 text-sm text-muted">
            {t('tableCode')}{' '}
            <span className="font-mono text-base font-extrabold tracking-widest text-ink" dir="ltr">
              {d.visit.code}
            </span>
          </span>
        ) : null}
      </div>
      <div className="grid gap-5 xl:grid-cols-2">
        <section>
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 className="text-lg font-bold">{t('orders')}</h2>
            <div className="flex gap-2">
              {d.visit.status === 'OPEN' && d.billing.enabled && d.orders.length ? (
                <Button size="sm" variant="ghost" onClick={() => requestBill.mutate({ visitId })}>
                  {t('requestBill')}
                </Button>
              ) : null}
              {editable ? (
                <Button size="sm" variant="secondary" icon={Plus} onClick={() => setPad(true)}>
                  {t('addOrder')}
                </Button>
              ) : null}
            </div>
          </div>
          <div className="space-y-3">
            {d.orders.map((o) => (
              <Card key={o.id} className="p-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-bold">{tc('orderNumber', { n: o.orderNumber })}</p>
                  <Pill tone={ORDER_TONE[o.status] ?? 'new'}>{tc(`status.${o.status}`)}</Pill>
                </div>
                <ul className="mt-2 space-y-1">
                  {o.items.map((i) => (
                    <li key={i.id} className={cn('flex items-baseline gap-2', i.status === 'cancelled' && 'text-muted line-through')}>
                      <span className="w-7 font-bold tnum">{i.quantity}×</span>
                      <span className="min-w-0 flex-1">
                        {pick(locale, i.nameEn, i.nameUr)}
                        {i.variantEn ? <span className="text-muted"> · {pick(locale, i.variantEn, i.variantUr)}</span> : null}
                      </span>
                      <span className="tnum">{money(i.unitPaisa * i.quantity)}</span>
                      {editable && i.status === 'active' && perms.has('order.cancel') && !['CANCELLED', 'REJECTED'].includes(o.status) ? (
                        <button type="button" aria-label={`${t('cancelItem')}: ${pick(locale, i.nameEn, i.nameUr)}`} onClick={() => setCancel({ orderId: o.id, n: o.orderNumber, itemId: i.id, name: pick(locale, i.nameEn, i.nameUr) })} className="press grid size-8 place-items-center rounded-lg text-muted hover:bg-sunk">
                          <X className="size-4" aria-hidden />
                        </button>
                      ) : null}
                    </li>
                  ))}
                </ul>
                {o.rejectionReason || o.cancelReason ? <p className="mt-1 text-sm text-s-alert">{o.rejectionReason ?? o.cancelReason}</p> : null}
                {editable && perms.has('order.cancel') && !['SERVED', 'CANCELLED', 'REJECTED'].includes(o.status) ? (
                  <button type="button" className="press mt-1 min-h-9 rounded-lg text-sm font-semibold text-s-alert" onClick={() => setCancel({ orderId: o.id, n: o.orderNumber })}>
                    {t('cancelOrder')}
                  </button>
                ) : null}
              </Card>
            ))}
          </div>
        </section>
        <section>
          {d.billing.enabled ? <BillPanel d={d} perms={perms} onClosed={onBack} /> : <NoBilling d={d} perms={perms} onClosed={onBack} />}
        </section>
      </div>
      {pad ? <OrderPad tableId={d.visit.tableId} label={d.visit.table} onClose={() => setPad(false)} /> : null}
      <ConfirmDialog
        open={cancel !== null}
        onOpenChange={(o) => !o && setCancel(null)}
        title={cancel?.itemId ? `${t('cancelItem')}: ${cancel.name}` : t('cancelOrderTitle', { n: cancel?.n ?? 0 })}
        body={t('cancelBody')}
        confirmLabel={cancel?.itemId ? t('cancelItem') : t('cancelOrder')}
        danger
        busy={cancelOrder.isPending || cancelItem.isPending}
        reason={{ label: tc('reason'), required: true, suggestions: [t('cancelReasons.mind'), t('cancelReasons.wrong'), t('cancelReasons.long')] }}
        onConfirm={async (reason) => {
          try {
            if (cancel!.itemId) await cancelItem.mutateAsync({ orderId: cancel!.orderId, orderItemId: cancel!.itemId, reason });
            else await cancelOrder.mutateAsync({ orderId: cancel!.orderId, reason });
          } catch (e) {
            toast(errText(e), 'error');
          }
          setCancel(null);
        }}
      />
    </div>
  );
}

function NoBilling({ d, perms, onClosed }: { d: Detail; perms: Set<string>; onClosed: () => void }) {
  const t = useTranslations('cashier');
  return (
    <div className="space-y-3">
      <p className="rounded-xl bg-sunk p-4 text-muted">{t('billingOff')}</p>
      <CloseTable d={d} perms={perms} onClosed={onClosed} />
    </div>
  );
}

function CloseTable({ d, perms, onClosed }: { d: Detail; perms: Set<string>; onClosed: () => void }) {
  const t = useTranslations('cashier');
  const tc = useTranslations('common');
  const errText = useErrorText();
  const close = useStaffCommand('visit.close', { invalidate: REFRESH });
  const [force, setForce] = useState(false);
  const paid = d.bill?.status === 'PAID';
  return (
    <div className="flex flex-wrap gap-2">
      <Button
        size="lg"
        variant={paid ? 'primary' : 'secondary'}
        className="flex-1"
        busy={close.isPending}
        onClick={() =>
          close.mutate(
            { visitId: d.visit.id, override: false },
            {
              onSuccess: () => {
                toast(t('closed'));
                onClosed();
              },
              onError: (e) => toast(errText(e), 'error'),
            },
          )
        }
      >
        {t('close')}
      </Button>
      {!paid && perms.has('session.override') ? (
        <Button size="lg" variant="quietDanger" onClick={() => setForce(true)}>
          {t('forceClose')}
        </Button>
      ) : null}
      <ConfirmDialog
        open={force}
        onOpenChange={setForce}
        title={t('forceTitle')}
        body={t('forceBody')}
        confirmLabel={t('forceClose')}
        danger
        busy={close.isPending}
        reason={{ label: tc('reason'), required: true }}
        onConfirm={async (reason) => {
          try {
            await close.mutateAsync({ visitId: d.visit.id, override: true, reason });
            toast(t('closed'));
            onClosed();
          } catch (e) {
            toast(errText(e), 'error');
          }
          setForce(false);
        }}
      />
    </div>
  );
}

function BillPanel({ d, perms, onClosed }: { d: Detail; perms: Set<string>; onClosed: () => void }) {
  const money = useMoney();
  const t = useTranslations('cashier');
  const tc = useTranslations('common');
  const locale = useLocale();
  const errText = useErrorText();
  // The guest's own choice (D-67) is the starting point; the bill's method wins once there is a bill.
  const [picked, setMethod] = useState<string | null>(null);
  const method = d.bill?.taxBasisMethod ?? picked ?? d.visit.payMethod ?? d.billing.methods[0]?.type ?? 'cash';
  const prepare = useStaffCommand('bill.prepare', { invalidate: REFRESH });
  const issue = useStaffCommand('bill.issue', { invalidate: REFRESH });
  const choose = useStaffCommand('bill.chooseMethod', { invalidate: REFRESH });
  const undo = useStaffCommand('bill.undoDiscount', { invalidate: REFRESH });
  const reopen = useStaffCommand('bill.reopen', { invalidate: REFRESH });
  const voidBill = useStaffCommand('bill.void', { invalidate: REFRESH });
  const [discount, setDiscount] = useState(false);
  const [ask, setAsk] = useState<'reopen' | 'void' | null>(null);
  const fail = (e: unknown) => toast(errText(e), 'error');
  const bill = d.bill;
  const canIssue = perms.has('bill.issue');
  type M = 'cash' | 'card_counter' | 'static_qr' | 'provider';

  if (!bill) {
    return (
      <div className="space-y-4">
        <h2 className="text-lg font-bold">{t('bill')}</h2>
        {d.visit.payMethod ? <p className="rounded-xl bg-brand-soft px-4 py-3 font-semibold text-brand-strong">{t('guestWillPay', { method: tc(`method.${d.visit.payMethod}`) })}</p> : null}
        {d.orders.some((o) => !['CANCELLED', 'REJECTED', 'PENDING_APPROVAL'].includes(o.status)) && canIssue ? (
          <Button size="lg" icon={ReceiptText} className="w-full" busy={prepare.isPending} onClick={() => prepare.mutate({ visitId: d.visit.id, method: method as M }, { onError: fail })}>
            {t('makeBill')}
          </Button>
        ) : null}
        {/* The number can be added before the bill exists; the reward waits for the bill (D-59). */}
        {d.loyalty?.on ? <StampCardDesk d={d} perms={perms} /> : null}
        <CloseTable d={d} perms={perms} onClosed={onClosed} />
      </div>
    );
  }
  const draft = bill.status === 'DRAFT';
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-bold">{draft ? t('bill') : tc('billNumber', { n: bill.billNumber })}</h2>
        <Pill tone={BILL_TONE[bill.status] ?? 'new'}>{tc(`bill.${bill.status}`)}</Pill>
      </div>
      <Chit>
        <ul className="space-y-1">
          {bill.lines.map((l) => (
            <li key={l.id} className="flex gap-2">
              <span className="w-7 font-bold tnum">{l.quantity}×</span>
              <span className="min-w-0 flex-1">{pick(locale, l.descriptionEn, l.descriptionUr)}</span>
              <span className="tnum">{money(l.lineTotalPaisa)}</span>
            </li>
          ))}
        </ul>
        <dl className="perforation mt-3 space-y-1 pt-3 tnum">
          <Row k={t('day.gross')} v={money(bill.subtotalPaisa)} />
          {bill.adjustments.map((a) => (
            <Row
              key={a.id}
              k={
                <span className="inline-flex items-center gap-1.5">
                  {a.source === 'loyalty' ? t('loyaltyReward') : a.source === 'offer' ? t('offerReward') : a.type === 'comp' ? t('comp') : a.type === 'discount_percent' ? `${t('discount')} ${a.value / 100}%` : t('discount')}
                  {a.source === 'loyalty' || a.source === 'offer' ? null : <span className="text-sm text-muted">{a.reason}</span>}
                  {draft ? (
                    <button type="button" aria-label={`${tc('remove')}: ${a.reason}`} className="press grid size-7 place-items-center rounded-md hover:bg-sunk" onClick={() => undo.mutate({ billId: bill.id, adjustmentId: a.id }, { onError: fail })}>
                      <X className="size-4" aria-hidden />
                    </button>
                  ) : null}
                </span>
              }
              v={money(-a.amountPaisa)}
            />
          ))}
          {bill.serviceChargePaisa > 0 ? <Row k={pick(locale, d.billing.serviceChargeLabel.en, d.billing.serviceChargeLabel.ur)} v={money(bill.serviceChargePaisa)} /> : null}
          {bill.taxPaisa > 0 ? <Row k={bill.taxIsIncluded ? t('day.taxIncluded') : t('day.tax')} v={money(bill.taxPaisa)} /> : null}
          {bill.roundingPaisa !== 0 ? <Row k={t('day.rounding')} v={money(bill.roundingPaisa)} /> : null}
          <Row k={t('day.total')} v={money(bill.totalPaisa)} strong />
          {bill.paidPaisa > 0 ? <Row k={t('left')} v={money(bill.totalPaisa - bill.paidPaisa)} strong /> : null}
        </dl>
        <p className="mt-2 text-sm text-muted">{t('notTaxInvoice')}</p>
      </Chit>
      {d.loyalty?.on ? <StampCardDesk d={d} perms={perms} /> : null}
      {d.offers && draft && perms.has('bill.discount') && !bill.adjustments.some((a) => a.source === 'offer') ? <OfferCodeDesk billId={bill.id} /> : null}

      {(draft || bill.status === 'ISSUED') && d.billing.methods.length > 1 ? (
        <Field label={t('payBy')} hint={d.billing.taxVariesByMethod ? t('taxNote') : undefined}>
          {(p) => (
            <Select
              {...p}
              value={method}
              onChange={(e) => {
                setMethod(e.target.value);
                choose.mutate({ billId: bill.id, method: e.target.value as M }, { onSuccess: (r) => r.differencePaisa !== 0 && toast(t('taxChanged', { amount: money(r.differencePaisa) }), 'info'), onError: fail });
              }}
            >
              {d.billing.methods.map((m) => (
                <option key={`${m.type}${m.configId}`} value={m.type}>
                  {tc(`method.${m.type}`)}
                </option>
              ))}
            </Select>
          )}
        </Field>
      ) : null}

      {draft ? (
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => prepare.mutate({ visitId: d.visit.id, method: method as M }, { onError: fail })} busy={prepare.isPending}>
            {t('refresh')}
          </Button>
          {perms.has('bill.discount') ? (
            <Button variant="secondary" icon={Percent} onClick={() => setDiscount(true)}>
              {t('addDiscount')}
            </Button>
          ) : null}
          {canIssue ? (
            <Button size="lg" icon={ReceiptText} className="w-full" busy={issue.isPending} onClick={() => issue.mutate({ visitId: d.visit.id, method: method as M }, { onSuccess: () => toast(t('issued', { n: bill.billNumber })), onError: fail })}>
              {t('issue')}
            </Button>
          ) : null}
        </div>
      ) : null}

      {bill.status === 'ISSUED' || bill.status === 'PARTIALLY_PAID' ? d.billing.mode === 'companion' ? <Companion bill={bill} /> : <TakePayment key={`${bill.id}-${bill.paidPaisa}-${bill.totalPaisa}`} d={d} bill={bill} method={method} /> : null}

      {bill.attempts.length ? <Payments bill={bill} canRefund={perms.has('payment.refund')} /> : null}

      <div className="flex flex-wrap gap-2">
        {bill.status === 'ISSUED' && perms.has('bill.reopen') ? (
          <Button variant="secondary" onClick={() => setAsk('reopen')}>
            {t('reopen')}
          </Button>
        ) : null}
        {bill.status !== 'DRAFT' && bill.paidPaisa === 0 && perms.has('bill.void') ? (
          <Button variant="quietDanger" onClick={() => setAsk('void')}>
            {t('void')}
          </Button>
        ) : null}
        {!draft ? (
          <>
            <Button
              variant="secondary"
              icon={Copy}
              onClick={async () => {
                await navigator.clipboard?.writeText(`${window.location.origin}/r/${bill.receiptToken}`);
                toast(tc('copied'));
              }}
            >
              {t('receipt')}
            </Button>
            <Button variant="secondary" icon={Printer} onClick={() => window.open(`/r/${bill.receiptToken}`, '_blank', 'noopener')}>
              {t('printReceipt')}
            </Button>
          </>
        ) : null}
      </div>
      <CloseTable d={d} perms={perms} onClosed={onClosed} />

      {discount ? <DiscountDialog billId={bill.id} capBps={d.billing.capBps} canComp={perms.has('bill.reopen')} onClose={() => setDiscount(false)} /> : null}
      <ConfirmDialog
        open={ask !== null}
        onOpenChange={(o) => !o && setAsk(null)}
        title={ask === 'void' ? t('voidTitle') : t('reopenTitle')}
        body={ask === 'void' ? t('voidBody') : t('reopenBody')}
        confirmLabel={ask === 'void' ? t('void') : t('reopen')}
        danger={ask === 'void'}
        busy={reopen.isPending || voidBill.isPending}
        reason={{ label: tc('reason'), required: true }}
        onConfirm={async (reason) => {
          try {
            if (ask === 'void') await voidBill.mutateAsync({ billId: bill.id, reason });
            else await reopen.mutateAsync({ billId: bill.id, reason });
          } catch (e) {
            fail(e);
          }
          setAsk(null);
        }}
      />
    </div>
  );
}

function Row({ k, v, strong }: { k: React.ReactNode; v: string; strong?: boolean }) {
  return (
    <div className={cn('flex justify-between gap-3', strong && 'pt-1 text-lg font-bold')}>
      <dt>{k}</dt>
      <dd>{v}</dd>
    </div>
  );
}

function TakePayment({ d, bill, method }: { d: Detail; bill: Bill; method: string }) {
  const money = useMoney();
  const brief = useBriefMoney();
  const { currency } = useRegion();
  const t = useTranslations('cashier');
  const errText = useErrorText();
  const left = bill.totalPaisa - bill.paidPaisa;
  const [kind, setKind] = useState<'cash' | 'card_counter'>(method === 'card_counter' ? 'card_counter' : 'cash');
  const [amount, setAmount] = useState<number>(left);
  const [splitting, setSplitting] = useState(false);
  const [given, setGiven] = useState<number | null>(null);
  const [ref, setRef] = useState('');
  const [key, setKey] = useState(newKey);
  const record = useStaffCommand('payment.record', { invalidate: REFRESH });
  const pay = splitting ? Math.min(amount, left) : left;
  const tendered = given ?? pay;
  const change = Math.max(0, tendered - pay);
  const notes = [...new Set([pay, ...CURRENCIES[currency].notes.map((n) => Math.ceil(pay / n) * n)])].filter((n) => n >= pay).sort((a, b) => a - b).slice(0, 4);

  return (
    <Card className="space-y-4 p-4">
      <div className="flex items-baseline justify-between">
        <h3 className="font-bold">{t('payment')}</h3>
        <p className="text-2xl font-extrabold tnum">{money(pay)}</p>
      </div>
      <Segmented
        label={t('payment')}
        value={kind}
        onChange={setKind}
        options={[
          { value: 'cash', label: t('takeCash') },
          { value: 'card_counter', label: t('takeCard') },
        ]}
      />
      {d.billing.split ? (
        splitting ? (
          <MoneyField label={t('split')} hint={t('splitHint')} value={amount} onValue={(v) => setAmount(Math.min(left, v ?? 0))} />
        ) : (
          <Button variant="ghost" size="sm" icon={HandCoins} onClick={() => setSplitting(true)}>
            {t('split')}
          </Button>
        )
      ) : null}
      {kind === 'cash' ? (
        <>
          <MoneyField label={t('tendered')} value={given} onValue={setGiven} placeholder={moneyText(pay)} />
          <div className="flex flex-wrap gap-2">
            {notes.map((n) => (
              <button key={n} type="button" onClick={() => setGiven(n)} className={cn('press min-h-11 rounded-xl border px-4 font-semibold tnum', tendered === n ? 'border-brand bg-brand-soft' : 'border-line-strong')}>
                {n === pay ? t('exact') : brief(n)}
              </button>
            ))}
          </div>
          <p className="flex items-baseline justify-between rounded-xl bg-s-ready-soft px-4 py-3 text-s-ready">
            <span className="font-semibold">{t('change')}</span>
            <span className="text-2xl font-extrabold tnum">{money(change)}</span>
          </p>
        </>
      ) : (
        <TextField label={t('cardRef')} value={ref} maxLength={30} onChange={(e) => setRef(e.target.value)} dir="ltr" />
      )}
      <Button
        size="lg"
        variant="ready"
        icon={kind === 'cash' ? Banknote : CreditCard}
        className="w-full"
        disabled={pay <= 0 || (kind === 'cash' && tendered < pay)}
        busy={record.isPending}
        onClick={() =>
          record.mutate(
            { billId: bill.id, method: kind, amountPaisa: pay, cashTenderedPaisa: kind === 'cash' ? tendered : null, reference: ref || null, idempotencyKey: key },
            {
              onSuccess: () => {
                toast(t('recorded'));
                setKey(newKey());
              },
              onError: (e) => toast(errText(e), 'error'),
            },
          )
        }
      >
        {t('record')}
      </Button>
    </Card>
  );
}

function Payments({ bill, canRefund }: { bill: Bill; canRefund: boolean }) {
  const money = useMoney();
  const t = useTranslations('cashier');
  const tc = useTranslations('common');
  const errText = useErrorText();
  const refund = useStaffCommand('payment.refund', { invalidate: REFRESH });
  const [ask, setAsk] = useState<Bill['attempts'][number] | null>(null);
  return (
    <div>
      <h3 className="mb-1 font-bold">{t('payments')}</h3>
      <ul className="divide-y divide-line">
        {bill.attempts.map((a) => (
          <li key={a.id} className="flex items-center gap-3 py-2">
            <span className="min-w-0 flex-1">
              {tc(`method.${a.methodType}`)}
              {a.reference ? <span className="text-sm text-muted"> · {a.reference}</span> : null}
            </span>
            <span className="text-sm text-muted">{tc(`payment.${a.status}`)}</span>
            <span className="font-semibold tnum">{money(a.amountPaisa)}</span>
            {canRefund && a.status === 'SUCCEEDED' && !bill.refunds.some((r) => r.paymentAttemptId === a.id) ? (
              <Button size="sm" variant="ghost" onClick={() => setAsk(a)}>
                {t('refund')}
              </Button>
            ) : null}
          </li>
        ))}
        {bill.refunds.map((r) => (
          <li key={r.id} className="flex items-center gap-3 py-2 text-s-alert">
            <span className="flex-1">
              {t('refund')} <span className="text-sm">{r.reason}</span>
            </span>
            <span className="tnum">{money(-r.amountPaisa)}</span>
          </li>
        ))}
      </ul>
      <ConfirmDialog
        open={ask !== null}
        onOpenChange={(o) => !o && setAsk(null)}
        title={`${t('refundTitle')}: ${ask ? money(ask.amountPaisa) : ''}`}
        body={t('refundBody')}
        confirmLabel={t('refund')}
        danger
        busy={refund.isPending}
        reason={{ label: tc('reason'), required: true }}
        onConfirm={async (reason) => {
          try {
            await refund.mutateAsync({ attemptId: ask!.id, amountPaisa: ask!.amountPaisa, reason });
          } catch (e) {
            toast(errText(e), 'error');
          }
          setAsk(null);
        }}
      />
    </div>
  );
}

function DiscountDialog({ billId, capBps, canComp, onClose }: { billId: string; capBps: number | null; canComp: boolean; onClose: () => void }) {
  const t = useTranslations('cashier');
  const tc = useTranslations('common');
  const errText = useErrorText();
  const add = useStaffCommand('bill.discount', { invalidate: REFRESH });
  const [type, setType] = useState<'discount_percent' | 'discount_amount' | 'comp'>('discount_percent');
  const [percent, setPercent] = useState('10');
  const [amount, setAmount] = useState<number | null>(null);
  const [reason, setReason] = useState('');
  const value = type === 'discount_percent' ? Math.round(Number(percent || 0) * 100) : (amount ?? 0);
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={t('addDiscount')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {tc('cancel')}
          </Button>
          <Button
            busy={add.isPending}
            disabled={value <= 0 || reason.trim().length < 3}
            onClick={() => add.mutate({ billId, type, value, reason: reason.trim() }, { onSuccess: onClose, onError: (e) => toast(errText(e), 'error') })}
          >
            {t('addDiscount')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Segmented
          label={t('discount')}
          value={type}
          onChange={setType}
          options={[
            { value: 'discount_percent', label: t('percent') },
            { value: 'discount_amount', label: t('amount') },
            ...(canComp ? [{ value: 'comp' as const, label: t('comp') }] : []),
          ]}
        />
        {type === 'discount_percent' ? (
          <Field label={t('percent')} hint={capBps !== null ? t('capHint', { p: capBps / 100 }) : undefined}>
            {(p) => <Input {...p} inputMode="decimal" value={percent} onChange={(e) => setPercent(e.target.value.replace(/[^\d.]/g, ''))} />}
          </Field>
        ) : (
          <MoneyField label={t('amount')} hint={capBps !== null ? t('capHint', { p: capBps / 100 }) : undefined} value={amount} onValue={setAmount} />
        )}
        <TextField label={tc('reason')} hint={tc('reasonRequired')} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} />
      </div>
    </Modal>
  );
}

/** The restaurant's own till makes the official invoice (§11.4). */
function Companion({ bill }: { bill: Bill }) {
  const money = useMoney();
  const t = useTranslations('cashier');
  const locale = useLocale();
  const errText = useErrorText();
  const settle = useStaffCommand('payment.external', { invalidate: REFRESH });
  const [ref, setRef] = useState('');
  const [kind, setKind] = useState<'cash' | 'card_counter'>('cash');
  const [key] = useState(newKey);
  const grouped = useMemo(() => {
    const m = new Map<string, { name: string; qty: number; unit: number }>();
    for (const l of bill.lines) {
      const k = `${l.descriptionEn}|${l.unitPricePaisa}`;
      const g = m.get(k) ?? { name: pick(locale, l.descriptionEn, l.descriptionUr), qty: 0, unit: l.unitPricePaisa };
      g.qty += l.quantity;
      m.set(k, g);
    }
    return [...m.values()];
  }, [bill.lines, locale]);
  return (
    <Card className="space-y-4 p-4">
      <div>
        <h3 className="text-lg font-bold">{t('companion')}</h3>
        <p className="text-sm text-muted">{t('companionHint')}</p>
      </div>
      <ul className="space-y-2">
        {grouped.map((g) => (
          <li key={g.name + g.unit} className="flex items-baseline gap-3 text-xl">
            <span className="w-12 text-2xl font-extrabold tnum">{g.qty}×</span>
            <span className="flex-1">{g.name}</span>
            <span className="font-bold tnum">{money(g.unit)}</span>
          </li>
        ))}
      </ul>
      <p className="text-end text-3xl font-extrabold tnum">{money(bill.totalPaisa)}</p>
      <Segmented
        label={t('payment')}
        value={kind}
        onChange={setKind}
        options={[
          { value: 'cash', label: t('takeCash') },
          { value: 'card_counter', label: t('takeCard') },
        ]}
      />
      <TextField label={t('invoiceRef')} value={ref} onChange={(e) => setRef(e.target.value)} maxLength={60} dir="ltr" />
      <Button size="lg" variant="ready" className="w-full" disabled={!ref.trim()} busy={settle.isPending} onClick={() => settle.mutate({ billId: bill.id, invoiceRef: ref.trim(), method: kind, idempotencyKey: key }, { onSuccess: () => toast(t('recorded')), onError: (e) => toast(errText(e), 'error') })}>
        {t('settle')}
      </Button>
    </Card>
  );
}

function DayEnd() {
  const money = useMoney();
  const t = useTranslations('cashier');
  const tc = useTranslations('common');
  const errText = useErrorText();
  const [date, setDate] = useState('');
  const q = useStaffQuery('cashier.dayEnd', date ? { date } : undefined);
  if (q.isPending) return <SkeletonList />;
  if (!q.data) return <ErrorNote message={errText(q.error)} onRetry={() => void q.refetch()} />;
  const { totals, methods, bills } = q.data;
  return (
    <div className="space-y-5">
      <TextField label={t('day.date')} type="date" value={date || q.data.date} onChange={(e) => setDate(e.target.value)} />
      <Card className="p-4">
        <dl className="space-y-1.5 tnum">
          <Row k={t('day.bills')} v={String(totals.bills)} />
          <Row k={t('day.gross')} v={money(totals.grossPaisa)} />
          <Row k={t('day.discounts')} v={money(-totals.discountPaisa)} />
          <Row k={t('day.service')} v={money(totals.serviceChargePaisa)} />
          <Row k={t('day.tax')} v={money(totals.taxPaisa)} />
          <Row k={t('day.total')} v={money(totals.totalPaisa)} strong />
          <Row k={t('day.unpaid')} v={money(totals.unpaidPaisa)} />
          <Row k={`${t('day.voids')} (${totals.voids})`} v={money(totals.voidedPaisa)} />
        </dl>
      </Card>
      <Card className="p-4">
        <h3 className="mb-2 font-bold">{t('day.byMethod')}</h3>
        <dl className="space-y-1.5 tnum">
          {methods.map((m) => (
            <Row key={m.method} k={`${tc(`method.${m.method}`)} (${m.count})`} v={money(m.paisa)} />
          ))}
          <Row
            k={t('day.received')}
            v={money(methods.reduce((s, m) => s + m.paisa, 0))}
            strong
          />
        </dl>
      </Card>
      {bills.length === 0 ? (
        <EmptyState icon={ReceiptText} title={t('day.none')} />
      ) : (
        <Table head={[t('bill'), '', t('day.total'), '']}>
          {bills.map((b) => (
            <tr key={b.id}>
              <Td className="font-semibold tnum">{b.number}</Td>
              <Td>
                <Pill tone={BILL_TONE[b.status] ?? 'new'}>{tc(`bill.${b.status}`)}</Pill>
              </Td>
              <Td className="tnum">{money(b.totalPaisa)}</Td>
              <Td>
                <a className="font-semibold text-brand-strong underline" href={`/r/${b.receiptToken}`} target="_blank" rel="noopener">
                  {tc('open')}
                </a>
              </Td>
            </tr>
          ))}
        </Table>
      )}
    </div>
  );
}

/** A guest's sign-up code (D-79): typed as the guest shows it, checked and taken off the bill on the server. */
function OfferCodeDesk({ billId }: { billId: string }) {
  const t = useTranslations('cashier');
  const locale = useLocale();
  const errText = useErrorText();
  const redeem = useStaffCommand('offers.redeem', { invalidate: REFRESH });
  const [code, setCode] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <Card className="p-4">
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          setProblem(null);
          redeem.mutate(
            { billId, code },
            {
              onSuccess: (r) => (toast(t('offerUsed', { name: r.name, offer: pick(locale, r.titleEn, r.titleUr) })), setCode('')),
              onError: (err) => {
                const reason = (err as { details?: { reason?: string } }).details?.reason;
                setProblem(reason && t.has(`offerProblem.${reason}`) ? t(`offerProblem.${reason}`) : errText(err));
              },
            },
          );
        }}
      >
        <TextField
          label={t('offerCode')}
          hint={t('offerCodeHint')}
          value={code}
          dir="ltr"
          autoCapitalize="characters"
          autoComplete="off"
          maxLength={12}
          className="min-w-40 flex-1"
          onChange={(e) => setCode(e.target.value.toUpperCase())}
        />
        <Button type="submit" icon={Gift} busy={redeem.isPending} disabled={code.replace(/[^A-Za-z0-9]/g, '').length !== 8}>
          {t('offerApply')}
        </Button>
      </form>
      {problem ? (
        <p role="alert" className="mt-2 text-sm font-semibold text-s-alert">
          {problem}
        </p>
      ) : null}
    </Card>
  );
}

/** The guest's stamp card at the counter (D-59): add the number the guest says, spend a reward when it is ready. */
function StampCardDesk({ d, perms }: { d: Detail; perms: Set<string> }) {
  const money = useMoney();
  const { country } = useRegion();
  const t = useTranslations('cashier');
  const errText = useErrorText();
  const link = useStaffCommand('loyalty.link', { invalidate: REFRESH });
  const redeem = useStaffCommand('loyalty.redeem', { invalidate: REFRESH });
  const [open, setOpen] = useState(false);
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [agreed, setAgreed] = useState(false);
  const l = d.loyalty!;
  const card = l.card;
  const bill = d.bill;
  const fail = (e: unknown) => toast(errText(e), 'error');
  const rewardOn = bill?.adjustments.some((a) => a.source === 'loyalty');
  const reward = money(l.rewardPaisa);
  return (
    <Card className="p-4">
      <div className="flex items-center gap-3">
        <Stamp className="size-5 shrink-0 text-brand-strong" aria-hidden />
        <p className="min-w-0 flex-1 font-semibold">
          {card ? (
            <>
              {t('stampCardOf', { name: card.name ?? '', last4: card.last4 })}
              <span className="ms-2 font-normal text-muted tnum">{t('stampCount', { n: card.stamps, of: card.needed })}</span>
            </>
          ) : (
            t('stampNone')
          )}
        </p>
        {!card && !open ? (
          <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
            {t('stampAdd')}
          </Button>
        ) : null}
      </div>
      {card?.ready && bill?.status === 'DRAFT' && !rewardOn && perms.has('bill.discount') ? (
        <Button className="mt-3 w-full" variant="ready" icon={Gift} busy={redeem.isPending} onClick={() => redeem.mutate({ billId: bill.id }, { onSuccess: () => toast(t('rewardUsed', { reward })), onError: fail })}>
          {t('useReward', { reward })}
        </Button>
      ) : card?.ready && bill && bill.status !== 'DRAFT' && !rewardOn ? (
        <p className="mt-2 text-sm text-muted">{t('rewardReopen')}</p>
      ) : card?.ready && !bill ? (
        <p className="mt-2 text-sm font-semibold text-s-ready">{t('rewardAfterBill', { reward })}</p>
      ) : null}
      {!card && open ? (
        <form
          className="mt-3 grid gap-3 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            link.mutate({ visitId: d.visit.id, phone, name: name.trim() || null, consent: true }, { onSuccess: () => setOpen(false), onError: fail });
          }}
        >
          <TextField label={t('stampPhone')} type="tel" inputMode="tel" dir="ltr" placeholder={COUNTRIES[country].example} value={phone} maxLength={24} onChange={(e) => setPhone(e.target.value)} />
          <TextField label={t('stampName')} value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
          <label className="flex items-start gap-3 text-sm sm:col-span-2">
            <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-[var(--brand)]" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
            <span>{t('stampAgreed')}</span>
          </label>
          <Button type="submit" className="sm:col-span-2" busy={link.isPending} disabled={!agreed || phone.replace(/\D/g, '').length < 8}>
            {t('stampSave')}
          </Button>
        </form>
      ) : null}
    </Card>
  );
}
