'use client';

import { Ban, CalendarClock, Download, Paperclip, Pencil, Plus, Repeat, Tags, WalletCards } from 'lucide-react';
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
  Toggle,
} from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useErrorText, useStaffCommand, useStaffQuery, type Json } from '@/core/client/api';
import type { StaffOutput } from '@/core/client/types';
import { pick } from '@/core/i18n';
import { formatDay } from '@/core/i18n/dates';
import { useMoney, useToday } from '@/core/region/client';
import { addDays } from '@/core/time';
import { budgetUsedBps, PAY_WAY_KEYS, type PayWay } from '@/modules/expenses/client';
import { ReceiptField, type Reading } from './receipt';
import { freshKey, OFFICE_QUERIES, useCsv, useOpenReceipt, usePayWay, usePeriod } from './shared';

type Data = Json<StaffOutput<'expenses.list'>>;
type Expense = Data['expenses'][number];
type Category = Data['categories'][number];
type Recurring = Data['recurring'][number];

/** Expenses (D-68): every bill the branch pays, monthly bills that post themselves, and budgets. */
export function Expenses() {
  const payWay = usePayWay();
  const money = useMoney();
  const t = useTranslations('office');
  const locale = useLocale();
  const errText = useErrorText();
  const csv = useCsv();
  const openReceipt = useOpenReceipt();
  const { range, valid, picker, isMonth } = usePeriod('month');
  const q = useStaffQuery('expenses.list', range, { enabled: valid, staleTime: 15_000 });
  const [edit, setEdit] = useState<Partial<Expense> | null>(null);
  const [voiding, setVoiding] = useState<Expense | null>(null);
  const [monthly, setMonthly] = useState<Partial<Recurring> | null>(null);
  const [cats, setCats] = useState(false);
  const [filter, setFilter] = useState('');
  const d = q.data;
  const live = d?.expenses.filter((e) => !e.voidedAt) ?? [];
  const shown = d?.expenses.filter((e) => !filter || e.categoryId === filter) ?? [];
  const total = live.reduce((s, e) => s + e.amountPaisa, 0);
  const byCat = new Map<string, number>();
  for (const e of live) byCat.set(e.categoryId, (byCat.get(e.categoryId) ?? 0) + e.amountPaisa);
  const catName = (id: string) => {
    const c = d?.categories.find((x) => x.id === id);
    return c ? pick(locale, c.nameEn, c.nameUr) : '—';
  };
  return (
    <>
      <PageHeader title={t('expenses.title')} hint={t('expenses.hint')}>
        <Button variant="secondary" icon={Tags} onClick={() => setCats(true)} disabled={!d}>
          {t('expenses.categories')}
        </Button>
        <Button
          variant="secondary"
          icon={Download}
          onClick={() => void csv('expenses.export', range, `expenses-${range.from}-${range.to}.csv`)}
        >
          {t('exportCsv')}
        </Button>
        <Button icon={Plus} onClick={() => setEdit({})} disabled={!d}>
          {t('expenses.add')}
        </Button>
      </PageHeader>
      {picker}
      {q.isPending ? (
        <SkeletonList />
      ) : !d ? (
        <ErrorNote message={errText(q.error)} onRetry={() => void q.refetch()} />
      ) : (
        <div className="space-y-6">
          <div className="grid gap-3 sm:grid-cols-3">
            <Card className="p-4">
              <p className="text-sm text-muted">{t('expenses.total')}</p>
              <p className="font-display text-3xl font-extrabold tnum">{money(total)}</p>
              <p className="text-sm text-muted">{t('expenses.count', { n: live.length })}</p>
            </Card>
            <Budgets categories={d.categories} spent={byCat} isMonth={isMonth} className="sm:col-span-2" />
          </div>

          <section aria-label={t('expenses.listTitle')}>
            <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
              <h2 className="text-lg font-bold">{t('expenses.listTitle')}</h2>
              <Field label={t('expenses.category')} className="w-60">
                {(p) => (
                  <Select {...p} value={filter} onChange={(e) => setFilter(e.target.value)}>
                    <option value="">{t('allCategories')}</option>
                    {d.categories
                      .filter((c) => !c.archivedAt || byCat.has(c.id))
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {pick(locale, c.nameEn, c.nameUr)}
                        </option>
                      ))}
                  </Select>
                )}
              </Field>
            </div>
            {shown.length ? (
              <Table
                head={[t('date'), t('expenses.category'), t('expenses.paidTo'), t('expenses.paidBy'), t('amount'), '']}
              >
                {shown.map((e) => (
                  <tr key={e.id} className={cn(e.voidedAt && 'text-muted')}>
                    <Td className="whitespace-nowrap tnum">{formatDay(e.spentOn, locale)}</Td>
                    <Td>
                      <span className={cn('font-medium', e.voidedAt && 'line-through')}>{catName(e.categoryId)}</span>
                      {e.recurringId ? (
                        <Pill tone="new" icon={Repeat} className="ms-2">
                          {t('expenses.monthlyTag')}
                        </Pill>
                      ) : null}
                      {e.note ? <span className="block text-sm text-muted">{e.note}</span> : null}
                      {e.voidedAt ? (
                        <span className="block text-sm">{t('voidedBecause', { reason: e.voidReason ?? '' })}</span>
                      ) : null}
                    </Td>
                    <Td>{e.payee ?? '—'}</Td>
                    <Td>{payWay(e.payWay)}</Td>
                    <Td className={cn('text-end font-semibold tnum', e.voidedAt && 'line-through')}>
                      {money(e.amountPaisa)}
                    </Td>
                    <Td>
                      {e.voidedAt ? (
                        e.receiptPath ? (
                          <span className="flex justify-end">
                            <IconButton
                              label={`${t('receipt.view')}: ${catName(e.categoryId)}`}
                              icon={Paperclip}
                              onClick={() => void openReceipt('expenses.receipt', e.id)}
                            />
                          </span>
                        ) : null
                      ) : (
                        <span className="flex justify-end gap-1">
                          {e.receiptPath ? (
                            <IconButton
                              label={`${t('receipt.view')}: ${catName(e.categoryId)}`}
                              icon={Paperclip}
                              className="text-brand-strong"
                              onClick={() => void openReceipt('expenses.receipt', e.id)}
                            />
                          ) : null}
                          <IconButton
                            label={`${t('edit')}: ${catName(e.categoryId)}`}
                            icon={Pencil}
                            onClick={() => setEdit(e)}
                          />
                          <IconButton
                            label={`${t('void')}: ${catName(e.categoryId)}`}
                            icon={Ban}
                            onClick={() => setVoiding(e)}
                          />
                        </span>
                      )}
                    </Td>
                  </tr>
                ))}
              </Table>
            ) : (
              <EmptyState icon={WalletCards} title={t('expenses.empty')} hint={t('expenses.emptyHint')}>
                <Button icon={Plus} onClick={() => setEdit({})}>
                  {t('expenses.add')}
                </Button>
              </EmptyState>
            )}
          </section>

          <section aria-label={t('expenses.monthlyTitle')}>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold">{t('expenses.monthlyTitle')}</h2>
                <p className="text-sm text-muted">{t('expenses.monthlyHint')}</p>
              </div>
              <Button
                variant="secondary"
                icon={CalendarClock}
                onClick={() => setMonthly({ active: true, dayOfMonth: 1 })}
              >
                {t('expenses.addMonthly')}
              </Button>
            </div>
            {d.recurring.length ? (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {d.recurring.map((r) => (
                  <button key={r.id} type="button" onClick={() => setMonthly(r)} className="press text-start">
                    <Card className={cn('hover-lift p-4', !r.active && 'opacity-60')}>
                      <p className="flex items-center justify-between gap-2">
                        <span className="font-semibold">{catName(r.categoryId)}</span>
                        <span className="font-display text-lg font-extrabold tnum">
                          {money(r.amountPaisa)}
                        </span>
                      </p>
                      <p className="text-sm text-muted">
                        {[t('expenses.everyMonthOn', { day: r.dayOfMonth }), r.payee, payWay(r.payWay)]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                      {!r.active ? <Pill tone="done">{t('paused')}</Pill> : null}
                    </Card>
                  </button>
                ))}
              </div>
            ) : (
              <p className="rounded-xl border border-dashed border-line-strong px-4 py-5 text-muted">
                {t('expenses.noMonthly')}
              </p>
            )}
          </section>
        </div>
      )}
      {edit && d ? <ExpenseDialog expense={edit} categories={d.categories} onClose={() => setEdit(null)} /> : null}
      {voiding ? <VoidExpense expense={voiding} onClose={() => setVoiding(null)} /> : null}
      {monthly && d ? (
        <MonthlyDialog bill={monthly} categories={d.categories} onClose={() => setMonthly(null)} />
      ) : null}
      {cats && d ? <CategoriesDialog categories={d.categories} onClose={() => setCats(false)} /> : null}
    </>
  );
}

/** Monthly budgets, filled in by what was spent. Over budget is red, close to it amber. */
function Budgets({
  categories,
  spent,
  isMonth,
  className,
}: {
  categories: Category[];
  spent: Map<string, number>;
  isMonth: boolean;
  className?: string;
}) {
  const money = useMoney();
  const t = useTranslations('office');
  const locale = useLocale();
  const withBudget = categories.filter((c) => c.budgetPaisa > 0 && !c.archivedAt);
  return (
    <Card className={cn('p-4', className)}>
      <p className="mb-2 font-semibold">{t('expenses.budgets')}</p>
      {!withBudget.length ? (
        <p className="text-sm text-muted">{t('expenses.noBudgets')}</p>
      ) : !isMonth ? (
        <p className="text-sm text-muted">{t('expenses.budgetMonthOnly')}</p>
      ) : (
        <ul className="grid gap-2.5 sm:grid-cols-2">
          {withBudget.map((c) => {
            const used = budgetUsedBps(spent.get(c.id) ?? 0, c.budgetPaisa) ?? 0;
            return (
              <li key={c.id}>
                <p className="flex justify-between gap-2 text-sm">
                  <span className="truncate font-medium">{pick(locale, c.nameEn, c.nameUr)}</span>
                  <span className={cn('shrink-0 tnum', used > 10_000 ? 'font-bold text-s-alert' : 'text-muted')}>
                    {money(spent.get(c.id) ?? 0)} / {money(c.budgetPaisa)}
                  </span>
                </p>
                <div
                  className="mt-1 h-2 overflow-hidden rounded-full bg-sunk"
                  role="img"
                  aria-label={t('overview.ofBudget', { pct: Math.round(used / 100) })}
                >
                  <span
                    className={cn(
                      'block h-full rounded-full',
                      used > 10_000 ? 'bg-s-alert' : used > 8_500 ? 'bg-viz-2' : 'bg-viz-1',
                    )}
                    style={{ width: `${Math.min(100, used / 100)}%` }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function ExpenseDialog({
  expense,
  categories,
  onClose,
}: {
  expense: Partial<Expense>;
  categories: Category[];
  onClose: () => void;
}) {
  const t = useTranslations('office');
  const payWay = usePayWay();
  const tc = useTranslations('common');
  const locale = useLocale();
  const errText = useErrorText();
  const today = useToday();
  const add = useStaffCommand('expenses.add', { invalidate: OFFICE_QUERIES });
  const update = useStaffCommand('expenses.update', { invalidate: OFFICE_QUERIES });
  const [key] = useState(freshKey);
  const open = categories.filter((c) => !c.archivedAt);
  const [f, setF] = useState({
    categoryId: expense.categoryId ?? '',
    amount: expense.amountPaisa ?? (null as number | null),
    spentOn: expense.spentOn ?? today,
    payWay: (expense.payWay ?? 'cash') as PayWay,
    payee: expense.payee ?? '',
    note: expense.note ?? '',
  });
  const [receipt, setReceipt] = useState<string | null>(null);
  const [dropReceipt, setDropReceipt] = useState(false);
  const openReceipt = useOpenReceipt();
  const ok = Boolean(f.categoryId && f.amount && f.amount > 0 && f.spentOn && f.spentOn <= today);
  const body = {
    categoryId: f.categoryId,
    amountPaisa: f.amount ?? 0,
    spentOn: f.spentOn,
    payWay: f.payWay,
    payee: f.payee.trim() || null,
    note: f.note.trim() || null,
    receiptUpload: receipt,
  };
  /** What the AI read only fills empty or untouched fields' places; the person checks and saves (D-69). */
  const fill = (r: Reading) => {
    const cat = r.category === 'stock' ? undefined : open.find((c) => c.presetKey === r.category);
    setF((x) => ({
      ...x,
      amount: r.amountPaisa ?? x.amount,
      spentOn: r.date ?? x.spentOn,
      payee: r.payee ?? x.payee,
      categoryId: x.categoryId || cat?.id || '',
      note: x.note || (r.billNo ? t('receipt.billNo', { no: r.billNo }) : ''),
    }));
  };
  const done = () => (toast(tc('saved')), onClose());
  const fail = (e: unknown) => toast(errText(e), 'error');
  return (
    <Modal
      open
      onOpenChange={(x) => !x && onClose()}
      title={expense.id ? t('expenses.editTitle') : t('expenses.add')}
      footer={
        <Button
          busy={add.isPending || update.isPending}
          disabled={!ok}
          onClick={() =>
            expense.id
              ? update.mutate(
                  { id: expense.id, ...body, removeReceipt: dropReceipt },
                  { onSuccess: done, onError: fail },
                )
              : add.mutate({ ...body, idempotencyKey: key }, { onSuccess: done, onError: fail })
          }
        >
          {tc('save')}
        </Button>
      }
    >
      <ReceiptField
        upload={receipt}
        onUpload={setReceipt}
        saved={Boolean(expense.receiptPath)}
        onView={expense.id ? () => void openReceipt('expenses.receipt', expense.id!) : undefined}
        removed={dropReceipt}
        onRemove={setDropReceipt}
        onRead={fill}
      />
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <Field label={t('expenses.category')}>
          {(p) => (
            <Select {...p} value={f.categoryId} onChange={(e) => setF({ ...f, categoryId: e.target.value })}>
              <option value="">—</option>
              {open.map((c) => (
                <option key={c.id} value={c.id}>
                  {pick(locale, c.nameEn, c.nameUr)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <MoneyField label={t('amount')} value={f.amount} onValue={(amount) => setF({ ...f, amount })} />
        <TextField
          label={t('date')}
          type="date"
          value={f.spentOn}
          max={today}
          min={addDays(today, -400)}
          onChange={(e) => setF({ ...f, spentOn: e.target.value })}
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
          label={t('expenses.paidTo')}
          hint={t('optional')}
          value={f.payee}
          maxLength={120}
          onChange={(e) => setF({ ...f, payee: e.target.value })}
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

function VoidExpense({ expense, onClose }: { expense: Expense; onClose: () => void }) {
  const money = useMoney();
  const t = useTranslations('office');
  const errText = useErrorText();
  const cmd = useStaffCommand('expenses.void', { invalidate: OFFICE_QUERIES });
  return (
    <ConfirmDialog
      open
      onOpenChange={(x) => !x && onClose()}
      title={t('expenses.voidTitle', { amount: money(expense.amountPaisa) })}
      body={t('voidBody')}
      reason={{ label: t('reason'), required: true }}
      confirmLabel={t('void')}
      danger
      busy={cmd.isPending}
      onConfirm={(reason) =>
        cmd.mutateAsync({ id: expense.id, reason: reason.trim() }).then(onClose, (e) => toast(errText(e), 'error'))
      }
    />
  );
}

function MonthlyDialog({
  bill,
  categories,
  onClose,
}: {
  bill: Partial<Recurring>;
  categories: Category[];
  onClose: () => void;
}) {
  const t = useTranslations('office');
  const payWay = usePayWay();
  const tc = useTranslations('common');
  const locale = useLocale();
  const errText = useErrorText();
  const today = useToday();
  const save = useStaffCommand('expenses.saveRecurring', { invalidate: OFFICE_QUERIES });
  const [f, setF] = useState({
    categoryId: bill.categoryId ?? '',
    amount: bill.amountPaisa ?? (null as number | null),
    day: String(bill.dayOfMonth ?? 1),
    payWay: (bill.payWay ?? 'bank') as PayWay,
    payee: bill.payee ?? '',
    note: bill.note ?? '',
    startsOn: bill.startsOn ?? today,
    active: bill.active ?? true,
  });
  const day = Number(f.day);
  const ok = Boolean(f.categoryId && f.amount && f.amount > 0 && day >= 1 && day <= 28 && f.startsOn);
  return (
    <Modal
      open
      onOpenChange={(x) => !x && onClose()}
      title={bill.id ? t('expenses.editMonthly') : t('expenses.addMonthly')}
      hint={t('expenses.monthlyHint')}
      footer={
        <Button
          busy={save.isPending}
          disabled={!ok}
          onClick={() =>
            save.mutate(
              {
                id: bill.id,
                categoryId: f.categoryId,
                amountPaisa: f.amount ?? 0,
                dayOfMonth: day,
                payWay: f.payWay,
                payee: f.payee.trim() || null,
                note: f.note.trim() || null,
                startsOn: f.startsOn,
                active: f.active,
              },
              {
                onSuccess: (r) => (toast(r.posted ? t('expenses.postedNow', { n: r.posted }) : tc('saved')), onClose()),
                onError: (e) => toast(errText(e), 'error'),
              },
            )
          }
        >
          {tc('save')}
        </Button>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('expenses.category')}>
          {(p) => (
            <Select {...p} value={f.categoryId} onChange={(e) => setF({ ...f, categoryId: e.target.value })}>
              <option value="">—</option>
              {categories
                .filter((c) => !c.archivedAt)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {pick(locale, c.nameEn, c.nameUr)}
                  </option>
                ))}
            </Select>
          )}
        </Field>
        <MoneyField label={t('amount')} value={f.amount} onValue={(amount) => setF({ ...f, amount })} />
        <TextField
          label={t('expenses.dayOfMonth')}
          hint={t('expenses.dayHint')}
          inputMode="numeric"
          value={f.day}
          onChange={(e) => setF({ ...f, day: e.target.value.replace(/\D/g, '').slice(0, 2) })}
        />
        <TextField
          label={t('expenses.startsOn')}
          hint={t('expenses.startsHint')}
          type="date"
          value={f.startsOn}
          onChange={(e) => setF({ ...f, startsOn: e.target.value })}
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
          label={t('expenses.paidTo')}
          hint={t('optional')}
          value={f.payee}
          maxLength={120}
          onChange={(e) => setF({ ...f, payee: e.target.value })}
        />
        <TextField
          label={t('note')}
          hint={t('optional')}
          value={f.note}
          maxLength={300}
          onChange={(e) => setF({ ...f, note: e.target.value })}
          className="sm:col-span-2"
        />
        <div className="sm:col-span-2">
          <Toggle
            label={t('expenses.monthlyOn')}
            hint={t('expenses.monthlyOnHint')}
            checked={f.active}
            onChange={(active) => setF({ ...f, active })}
          />
        </div>
      </div>
    </Modal>
  );
}

function CategoriesDialog({ categories, onClose }: { categories: Category[]; onClose: () => void }) {
  const t = useTranslations('office');
  const tc = useTranslations('common');
  const errText = useErrorText();
  const save = useStaffCommand('expenses.saveCategory', { invalidate: OFFICE_QUERIES });
  const archive = useStaffCommand('expenses.archiveCategory', { invalidate: OFFICE_QUERIES });
  const [editing, setEditing] = useState<Partial<Category> | null>(null);
  const [f, setF] = useState({ nameEn: '', nameUr: '', budget: null as number | null });
  const fail = (e: unknown) => toast(errText(e), 'error');
  const start = (c: Partial<Category>) => {
    setEditing(c);
    setF({ nameEn: c.nameEn ?? '', nameUr: c.nameUr ?? '', budget: c.budgetPaisa ?? null });
  };
  return (
    <Modal
      open
      onOpenChange={(x) => !x && onClose()}
      title={t('expenses.categories')}
      hint={t('expenses.categoriesHint')}
      className="max-w-2xl"
    >
      {editing ? (
        <Card className="mb-4 grid gap-3 p-4 sm:grid-cols-3">
          <TextField
            label={t('nameEn')}
            value={f.nameEn}
            maxLength={80}
            onChange={(e) => setF({ ...f, nameEn: e.target.value })}
          />
          <TextField
            label={t('nameUr')}
            dir="rtl"
            lang="ur"
            value={f.nameUr}
            maxLength={80}
            onChange={(e) => setF({ ...f, nameUr: e.target.value })}
          />
          <MoneyField
            label={t('expenses.monthlyBudget')}
            hint={t('expenses.budgetHint')}
            value={f.budget}
            onValue={(budget) => setF({ ...f, budget })}
          />
          <div className="flex gap-2 sm:col-span-3">
            <Button
              busy={save.isPending}
              disabled={!f.nameEn.trim()}
              onClick={() =>
                save.mutate(
                  {
                    id: editing.id,
                    nameEn: f.nameEn.trim(),
                    nameUr: f.nameUr.trim() || null,
                    budgetPaisa: f.budget ?? 0,
                  },
                  { onSuccess: () => setEditing(null), onError: fail },
                )
              }
            >
              {tc('save')}
            </Button>
            <Button variant="secondary" onClick={() => setEditing(null)}>
              {tc('cancel')}
            </Button>
          </div>
        </Card>
      ) : (
        <Button variant="secondary" icon={Plus} className="mb-4" onClick={() => start({})}>
          {t('expenses.newCategory')}
        </Button>
      )}
      <ul className="divide-y divide-line">
        {categories.map((c) => (
          <CategoryRow
            key={c.id}
            c={c}
            onEdit={() => start(c)}
            onArchive={(archived) => archive.mutate({ id: c.id, archived }, { onError: fail })}
          />
        ))}
      </ul>
    </Modal>
  );
}

function CategoryRow({
  c,
  onEdit,
  onArchive,
}: {
  c: Category;
  onEdit: () => void;
  onArchive: (archived: boolean) => void;
}) {
  const money = useMoney();
  const t = useTranslations('office');
  const locale = useLocale();
  return (
    <li className={cn('flex flex-wrap items-center gap-2 py-2', c.archivedAt && 'text-muted')}>
      <span className="min-w-0 flex-1">
        <span className="font-medium">{pick(locale, c.nameEn, c.nameUr)}</span>
        <span className="block text-sm text-muted">
          {c.budgetPaisa
            ? t('expenses.budgetIs', { amount: money(c.budgetPaisa) })
            : t('expenses.noBudget')}
        </span>
      </span>
      {c.archivedAt ? null : <IconButton label={`${t('edit')}: ${c.nameEn}`} icon={Pencil} onClick={onEdit} />}
      <Button size="sm" variant="secondary" onClick={() => onArchive(!c.archivedAt)}>
        {c.archivedAt ? t('restore') : t('hide')}
      </Button>
    </li>
  );
}
