'use client';

import { Ban, BookText, HandCoins, MessageCircle, Pencil, Phone, Plus, Truck } from 'lucide-react';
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
  Table,
  Td,
  TextField,
} from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useErrorText, useStaffCommand, useStaffQuery, type Json } from '@/core/client/api';
import type { StaffOutput } from '@/core/client/types';
import { formatDay } from '@/core/i18n/dates';
import { mobileNumber, type CountryCode } from '@/core/region';
import { useMoney, useRegion, useToday } from '@/core/region/client';
import { PAY_WAY_KEYS, type PayWay } from '@/modules/expenses/client';
import { freshKey, OFFICE_QUERIES, usePayWay } from './shared';

type Supplier = Json<StaffOutput<'suppliers.list'>>['suppliers'][number];

/** A phone number as WhatsApp wants it: 0300… in Pakistan → 92300…, 07700… in the UK → 447700…, else the digits as typed. */
export function waNumber(phone: string | null, country: CountryCode): string | null {
  const mobile = mobileNumber(phone, country);
  if (mobile) return mobile.slice(1);
  const d = (phone ?? '').replace(/\D/g, '');
  return d.length >= 10 ? d : null;
}

/** Suppliers (D-68): who the branch buys from, what it owes each one, and every bill and payment. */
export function Suppliers() {
  const money = useMoney();
  const t = useTranslations('office');
  const locale = useLocale();
  const errText = useErrorText();
  const { country } = useRegion();
  const q = useStaffQuery('suppliers.list', undefined, { staleTime: 15_000 });
  const [edit, setEdit] = useState<Partial<Supplier> | null>(null);
  const [pay, setPay] = useState<Supplier | null>(null);
  const [statement, setStatement] = useState<Supplier | null>(null);
  const [showOld, setShowOld] = useState(false);
  if (q.isPending) return <SkeletonList />;
  if (!q.data) return <ErrorNote message={errText(q.error)} onRetry={() => void q.refetch()} />;
  const list = q.data.suppliers.filter((s) => showOld || !s.archivedAt || s.owedPaisa > 0);
  const owed = q.data.suppliers.reduce((s, x) => s + Math.max(0, x.owedPaisa), 0);
  return (
    <>
      <PageHeader title={t('suppliers.title')} hint={t('suppliers.hint')}>
        <Button icon={Plus} onClick={() => setEdit({})}>
          {t('suppliers.add')}
        </Button>
      </PageHeader>
      <Card className="mb-5 flex flex-wrap items-center gap-x-8 gap-y-2 p-4">
        <div>
          <p className="text-sm text-muted">{t('suppliers.owedTotal')}</p>
          <p className={cn('font-display text-3xl font-extrabold tnum', owed > 0 && 'text-s-alert')}>
            {money(owed)}
          </p>
        </div>
        <p className="max-w-md text-sm text-muted">{t('suppliers.owedHint')}</p>
      </Card>
      {!list.length ? (
        <EmptyState icon={Truck} title={t('suppliers.empty')} hint={t('suppliers.emptyHint')}>
          <Button icon={Plus} onClick={() => setEdit({})}>
            {t('suppliers.add')}
          </Button>
        </EmptyState>
      ) : (
        <Table head={[t('suppliers.name'), t('suppliers.phone'), t('suppliers.lastBill'), t('suppliers.owed'), '']}>
          {list.map((s) => {
            const wa = waNumber(s.phone, country);
            return (
              <tr key={s.id} className={cn(s.archivedAt && 'text-muted')}>
                <Td>
                  <span className="font-medium">{s.name}</span>
                  {s.archivedAt ? (
                    <Pill tone="done" className="ms-2">
                      {t('hidden')}
                    </Pill>
                  ) : null}
                  <span className="block text-sm text-muted">{t('suppliers.itemsN', { n: s.items.length })}</span>
                </Td>
                <Td>
                  {s.phone ? (
                    <span className="flex items-center gap-1">
                      <a
                        href={`tel:${s.phone}`}
                        className="press inline-flex min-h-11 items-center gap-1 rounded-lg px-1 font-medium tnum hover:underline"
                        dir="ltr"
                      >
                        <Phone className="size-4" aria-hidden />
                        {s.phone}
                      </a>
                      {wa ? (
                        <a
                          href={`https://wa.me/${wa}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={t('suppliers.whatsapp', { name: s.name })}
                          className="press grid size-11 place-items-center rounded-lg text-s-ready hover:bg-sunk"
                        >
                          <MessageCircle className="size-5" aria-hidden />
                        </a>
                      ) : null}
                    </span>
                  ) : (
                    '—'
                  )}
                </Td>
                <Td className="tnum">{s.lastBoughtOn ? formatDay(s.lastBoughtOn, locale) : '—'}</Td>
                <Td className={cn('text-end font-bold tnum', s.owedPaisa > 0 ? 'text-s-alert' : 'text-muted')}>
                  {money(s.owedPaisa)}
                </Td>
                <Td>
                  <span className="flex justify-end gap-1">
                    <Button
                      size="sm"
                      icon={HandCoins}
                      disabled={Boolean(s.archivedAt) && s.owedPaisa <= 0}
                      onClick={() => setPay(s)}
                    >
                      {t('suppliers.pay')}
                    </Button>
                    <IconButton
                      label={`${t('suppliers.statement')}: ${s.name}`}
                      icon={BookText}
                      onClick={() => setStatement(s)}
                    />
                    <IconButton label={`${t('edit')}: ${s.name}`} icon={Pencil} onClick={() => setEdit(s)} />
                  </span>
                </Td>
              </tr>
            );
          })}
        </Table>
      )}
      {q.data.suppliers.some((s) => s.archivedAt) ? (
        <Button variant="ghost" className="mt-3" onClick={() => setShowOld(!showOld)}>
          {showOld ? t('suppliers.hideOld') : t('suppliers.showOld')}
        </Button>
      ) : null}
      {edit ? <SupplierDialog supplier={edit} onClose={() => setEdit(null)} /> : null}
      {pay ? <PayDialog supplier={pay} onClose={() => setPay(null)} /> : null}
      {statement ? <Statement supplier={statement} onClose={() => setStatement(null)} /> : null}
    </>
  );
}

function SupplierDialog({ supplier, onClose }: { supplier: Partial<Supplier>; onClose: () => void }) {
  const t = useTranslations('office');
  const tc = useTranslations('common');
  const errText = useErrorText();
  const save = useStaffCommand('suppliers.save', { invalidate: OFFICE_QUERIES });
  const archive = useStaffCommand('suppliers.archive', { invalidate: OFFICE_QUERIES });
  const [f, setF] = useState({ name: supplier.name ?? '', phone: supplier.phone ?? '', note: supplier.note ?? '' });
  const fail = (e: unknown) => toast(errText(e), 'error');
  return (
    <Modal
      open
      onOpenChange={(x) => !x && onClose()}
      title={supplier.id ? t('suppliers.editTitle') : t('suppliers.add')}
      footer={
        <>
          {supplier.id ? (
            <Button
              variant="quietDanger"
              className="me-auto"
              onClick={() =>
                archive.mutate(
                  { id: supplier.id!, archived: !supplier.archivedAt },
                  { onSuccess: onClose, onError: fail },
                )
              }
            >
              {supplier.archivedAt ? t('restore') : t('hide')}
            </Button>
          ) : null}
          <Button
            busy={save.isPending}
            disabled={!f.name.trim()}
            onClick={() =>
              save.mutate(
                { id: supplier.id, name: f.name.trim(), phone: f.phone.trim() || null, note: f.note.trim() || null },
                { onSuccess: onClose, onError: fail },
              )
            }
          >
            {tc('save')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <TextField
          label={t('suppliers.name')}
          hint={t('suppliers.nameHint')}
          value={f.name}
          maxLength={120}
          onChange={(e) => setF({ ...f, name: e.target.value })}
        />
        <TextField
          label={t('suppliers.phone')}
          hint={t('suppliers.phoneHint')}
          type="tel"
          inputMode="tel"
          dir="ltr"
          value={f.phone}
          maxLength={30}
          onChange={(e) => setF({ ...f, phone: e.target.value })}
        />
        <TextField
          label={t('note')}
          hint={t('optional')}
          value={f.note}
          maxLength={300}
          onChange={(e) => setF({ ...f, note: e.target.value })}
        />
      </div>
    </Modal>
  );
}

function PayDialog({ supplier, onClose }: { supplier: Supplier; onClose: () => void }) {
  const payWay = usePayWay();
  const money = useMoney();
  const t = useTranslations('office');
  const tc = useTranslations('common');
  const errText = useErrorText();
  const today = useToday();
  const pay = useStaffCommand('suppliers.pay', { invalidate: OFFICE_QUERIES });
  const [key] = useState(freshKey);
  const [f, setF] = useState({
    amount: supplier.owedPaisa > 0 ? supplier.owedPaisa : (null as number | null),
    paidOn: today,
    payWay: 'cash' as PayWay,
    note: '',
  });
  return (
    <Modal
      open
      onOpenChange={(x) => !x && onClose()}
      title={t('suppliers.payTitle', { name: supplier.name })}
      hint={t('suppliers.owesNow', { amount: money(supplier.owedPaisa) })}
      footer={
        <Button
          busy={pay.isPending}
          disabled={!f.amount || f.amount <= 0 || f.paidOn > today}
          onClick={() =>
            pay.mutate(
              {
                supplierId: supplier.id,
                amountPaisa: f.amount ?? 0,
                paidOn: f.paidOn,
                payWay: f.payWay,
                note: f.note.trim() || null,
                idempotencyKey: key,
              },
              { onSuccess: () => (toast(tc('saved')), onClose()), onError: (e) => toast(errText(e), 'error') },
            )
          }
        >
          {t('suppliers.recordPayment')}
        </Button>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <MoneyField label={t('amount')} value={f.amount} onValue={(amount) => setF({ ...f, amount })} />
        <TextField
          label={t('date')}
          type="date"
          max={today}
          value={f.paidOn}
          onChange={(e) => setF({ ...f, paidOn: e.target.value })}
        />
        <Field label={t('expenses.paidBy')}>
          {(p) => (
            <Select {...p} value={f.payWay} onChange={(e) => setF({ ...f, payWay: e.target.value as PayWay })}>
              {PAY_WAY_KEYS.map((w) => (
                <option key={w} value={w}>
                  {payWay(w)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <TextField
          label={t('note')}
          hint={t('optional')}
          value={f.note}
          maxLength={300}
          onChange={(e) => setF({ ...f, note: e.target.value })}
        />
      </div>
    </Modal>
  );
}

/** Every bill and payment with this supplier, with the balance after each (D-68). */
function Statement({ supplier, onClose }: { supplier: Supplier; onClose: () => void }) {
  const payWay = usePayWay();
  const money = useMoney();
  const t = useTranslations('office');
  const locale = useLocale();
  const errText = useErrorText();
  const q = useStaffQuery('suppliers.statement', { supplierId: supplier.id });
  const cancel = useStaffCommand('suppliers.voidPayment', { invalidate: OFFICE_QUERIES });
  const [voiding, setVoiding] = useState<string | null>(null);
  return (
    <Modal
      open
      onOpenChange={(x) => !x && onClose()}
      title={t('suppliers.statementTitle', { name: supplier.name })}
      className="max-w-3xl"
    >
      {q.isPending ? (
        <SkeletonList rows={3} />
      ) : !q.data ? (
        <ErrorNote message={errText(q.error)} onRetry={() => void q.refetch()} />
      ) : !q.data.length ? (
        <p className="text-muted">{t('suppliers.noHistory')}</p>
      ) : (
        <Table
          head={[
            t('date'),
            t('suppliers.entry'),
            t('suppliers.billed'),
            t('suppliers.paid'),
            t('suppliers.balance'),
            '',
          ]}
        >
          {q.data.map((e) => (
            <tr key={`${e.kind}:${e.id}`} className={cn(e.voided && 'text-muted line-through')}>
              <Td className="whitespace-nowrap tnum">{formatDay(e.on, locale)}</Td>
              <Td>
                {e.kind === 'bill' ? t('suppliers.billNo', { no: e.ref ?? '—' }) : t('suppliers.payment')}
                {e.payWay ? <span className="block text-sm text-muted">{payWay(e.payWay)}</span> : null}
                {e.note ? <span className="block text-sm text-muted">{e.note}</span> : null}
              </Td>
              <Td className="text-end tnum">{e.totalPaisa ? money(e.totalPaisa) : '—'}</Td>
              <Td className="text-end tnum">{e.paidPaisa ? money(e.paidPaisa) : '—'}</Td>
              <Td className={cn('text-end font-semibold tnum', e.balancePaisa > 0 && 'text-s-alert')}>
                {money(e.balancePaisa)}
              </Td>
              <Td>
                {e.kind === 'payment' && !e.voided ? (
                  <IconButton label={t('void')} icon={Ban} onClick={() => setVoiding(e.id)} />
                ) : null}
              </Td>
            </tr>
          ))}
        </Table>
      )}
      <ConfirmDialog
        open={Boolean(voiding)}
        onOpenChange={(x) => !x && setVoiding(null)}
        title={t('suppliers.voidPayment')}
        body={t('voidBody')}
        reason={{ label: t('reason'), required: true }}
        confirmLabel={t('void')}
        danger
        busy={cancel.isPending}
        onConfirm={(reason) =>
          cancel.mutateAsync({ id: voiding!, reason: reason.trim() }).then(
            () => setVoiding(null),
            (e) => toast(errText(e), 'error'),
          )
        }
      />
    </Modal>
  );
}
