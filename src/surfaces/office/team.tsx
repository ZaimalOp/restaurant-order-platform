'use client';

import { Banknote, Clock, ExternalLink, HandCoins, Pencil, Plus, Printer, Trash2, UserCheck, Users } from 'lucide-react';
import Link from 'next/link';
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
  Segmented,
  Select,
  SkeletonList,
  Table,
  Td,
  TextField,
} from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useErrorText, useStaffApi, useStaffCommand, useStaffQuery, type Json } from '@/core/client/api';
import type { StaffOutput } from '@/core/client/types';
import { formatDateTime, formatDay, formatTime } from '@/core/i18n/dates';
import { formatPaisa } from '@/core/money';
import { addDays } from '@/core/time';
import { hoursAndMinutes, LONG_SHIFT_MINUTES, minutesBetween, netPay, PAY_WAYS, type SalaryPayWay } from '@/modules/people/client';
import { useToday } from './shared';

type View = 'now' | 'shifts' | 'pay';
type Shift = Json<StaffOutput<'people.shifts'>>['shifts'][number];
type Line = Json<StaffOutput<'people.payroll'>>['lines'][number];
const REFRESH = ['people.shifts', 'people.payroll', 'clock.board', 'expenses.list', 'office.summary'] as const;

/** The wall-clock "2026-12-03T09:30" in a time zone, for a date-time input. */
function toLocalInput(iso: string | Date, timeZone: string): string {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date(iso))
      .map((x) => [x.type, x.value]),
  );
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
/** The instant a wall-clock time in a time zone stands for. */
function fromLocalInput(local: string, timeZone: string): string {
  const guess = Date.parse(`${local}:00Z`);
  const shown = Date.parse(`${toLocalInput(new Date(guess), timeZone)}:00Z`);
  return new Date(guess - (shown - guess)).toISOString();
}

/** Staff attendance and pay (D-77): who is in, every shift, and a month's salaries paid from here. */
export function Team() {
  const t = useTranslations('office.team');
  const [view, setView] = useState<View>('now');
  return (
    <>
      <PageHeader title={t('title')} hint={t('hint')} />
      <Segmented
        label={t('show')}
        value={view}
        onChange={setView}
        className="mb-5 max-w-lg"
        options={[
          { value: 'now', label: t('now') },
          { value: 'shifts', label: t('shifts') },
          { value: 'pay', label: t('pay') },
        ]}
      />
      {view === 'now' ? <WhoIsIn /> : view === 'shifts' ? <Shifts /> : <Pay />}
    </>
  );
}

function useTz() {
  const me = useStaffQuery('me.branch', undefined, { staleTime: 60_000 });
  return me.data?.branch.timezone ?? 'Asia/Karachi';
}

function WhoIsIn() {
  const t = useTranslations('office.team');
  const locale = useLocale();
  const api = useStaffApi();
  const errText = useErrorText();
  const tz = useTz();
  const q = useStaffQuery('clock.board', undefined, { refetchInterval: 30_000 });
  if (q.isPending) return <SkeletonList />;
  if (!q.data) return <ErrorNote message={errText(q.error)} onRetry={() => void q.refetch()} />;
  const inNow = q.data.people.filter((p) => p.inSince);
  return (
    <>
      <Card className="mb-5 flex flex-wrap items-center justify-between gap-4 p-4">
        <div>
          <p className="text-sm text-muted">{t('inNow')}</p>
          <p className="font-display text-3xl font-extrabold tnum">
            {inNow.length} <span className="text-lg font-semibold text-muted">/ {q.data.people.length}</span>
          </p>
        </div>
        <Link href={`/app/${api.org}/${api.branch}/clock`} target="_blank" className="press inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand px-4 font-semibold text-on-brand">
          <Clock className="size-5" aria-hidden />
          {t('openClock')}
          <ExternalLink className="size-4" aria-hidden />
        </Link>
        <p className="w-full text-sm text-muted">{t('clockHint')}</p>
      </Card>
      {!q.data.people.length ? (
        <EmptyState icon={Users} title={t('noStaff')} />
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {q.data.people.map((p) => (
            <li key={p.userId}>
              <Card className={cn('flex items-center gap-3 p-4', p.inSince && 'border-s-ready')}>
                <UserCheck className={cn('size-6 shrink-0', p.inSince ? 'text-s-ready' : 'text-line-strong')} aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{p.name}</p>
                  <p className="text-sm text-muted">
                    {p.inSince ? t('inSince', { time: formatTime(p.inSince, locale, tz) }) : t('out')}
                    {!p.hasPin ? ` · ${t('noPin')}` : ''}
                  </p>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function Shifts() {
  const t = useTranslations('office.team');
  const locale = useLocale();
  const errText = useErrorText();
  const tz = useTz();
  const today = useToday();
  const [from, setFrom] = useState(addDays(today, -6));
  const q = useStaffQuery('people.shifts', { from, to: today }, { staleTime: 15_000 });
  const remove = useStaffCommand('people.removeShift', { invalidate: [...REFRESH] });
  const [edit, setEdit] = useState<Partial<Shift> | null>(null);
  const [gone, setGone] = useState<Shift | null>(null);
  if (q.isPending) return <SkeletonList />;
  if (!q.data) return <ErrorNote message={errText(q.error)} onRetry={() => void q.refetch()} />;
  const names = new Map(q.data.staff.map((s) => [s.userId, s.name]));
  const total = q.data.shifts.reduce((n, s) => n + (s.clockOut ? minutesBetween(s.clockIn, s.clockOut) : 0), 0);
  const hm = (m: number) => t('hm', hoursAndMinutes(m));
  return (
    <>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <TextField label={t('from')} type="date" value={from} max={today} min={addDays(today, -62)} onChange={(e) => setFrom(e.target.value)} className="w-44" />
        <p className="pb-2 font-semibold">{t('totalHours', { time: hm(total) })}</p>
        <Button icon={Plus} onClick={() => setEdit({})}>
          {t('addShift')}
        </Button>
      </div>
      {!q.data.shifts.length ? (
        <EmptyState icon={Clock} title={t('noShifts')} hint={t('noShiftsHint')} />
      ) : (
        <Table head={[t('day'), t('person'), t('in'), t('outCol'), t('length'), '']}>
          {q.data.shifts.map((s) => {
            const m = s.clockOut ? minutesBetween(s.clockIn, s.clockOut) : null;
            return (
              <tr key={s.id}>
                <Td className="tnum">{formatDay(s.workDate, locale)}</Td>
                <Td className="font-medium">{names.get(s.userId) ?? t('formerStaff')}</Td>
                <Td className="tnum">{formatTime(s.clockIn, locale, tz)}</Td>
                <Td className="tnum">{s.clockOut ? formatTime(s.clockOut, locale, tz) : <Pill tone="prep">{t('stillIn')}</Pill>}</Td>
                <Td className="tnum">
                  {m === null ? '—' : hm(m)}
                  {m !== null && m > LONG_SHIFT_MINUTES ? (
                    <Pill tone="alert" className="ms-2">
                      {t('tooLong')}
                    </Pill>
                  ) : null}
                  {s.editedBy ? <span className="block text-xs text-muted">{t('edited')}</span> : null}
                </Td>
                <Td>
                  <span className="flex justify-end gap-1">
                    <IconButton label={t('fix')} icon={Pencil} onClick={() => setEdit(s)} />
                    <IconButton label={t('remove')} icon={Trash2} onClick={() => setGone(s)} />
                  </span>
                </Td>
              </tr>
            );
          })}
        </Table>
      )}
      {edit ? <ShiftForm shift={edit} staff={q.data.staff} tz={tz} onClose={() => setEdit(null)} /> : null}
      <ConfirmDialog
        open={gone !== null}
        onOpenChange={(v) => !v && setGone(null)}
        title={t('removeAsk')}
        body={gone ? `${names.get(gone.userId) ?? ''} · ${formatDateTime(gone.clockIn, locale, tz)}` : ''}
        confirmLabel={t('remove')}
        danger
        busy={remove.isPending}
        onConfirm={() => {
          if (gone) remove.mutate({ id: gone.id }, { onSuccess: () => setGone(null), onError: (e) => toast(errText(e), 'error') });
        }}
      />
    </>
  );
}

function ShiftForm({ shift, staff, tz, onClose }: { shift: Partial<Shift>; staff: { userId: string; name: string }[]; tz: string; onClose: () => void }) {
  const t = useTranslations('office.team');
  const tc = useTranslations('common');
  const errText = useErrorText();
  const save = useStaffCommand('people.saveShift', { invalidate: [...REFRESH] });
  const now = toLocalInput(new Date(), tz);
  const [userId, setUserId] = useState(shift.userId ?? staff[0]?.userId ?? '');
  const [inAt, setIn] = useState(shift.clockIn ? toLocalInput(shift.clockIn, tz) : `${now.slice(0, 10)}T09:00`);
  const [outAt, setOut] = useState(shift.clockOut ? toLocalInput(shift.clockOut, tz) : shift.id ? '' : `${now.slice(0, 10)}T17:00`);
  const [note, setNote] = useState(shift.note ?? '');
  return (
    <Modal
      open
      onOpenChange={(v) => !v && onClose()}
      title={shift.id ? t('fixShift') : t('addShift')}
      hint={t('shiftHint')}
      footer={
        <Button
          busy={save.isPending}
          disabled={!userId || !inAt}
          onClick={() =>
            save.mutate(
              { id: shift.id, userId, clockIn: fromLocalInput(inAt, tz), clockOut: outAt ? fromLocalInput(outAt, tz) : null, note: note.trim() || null },
              { onSuccess: () => (toast(tc('saved')), onClose()), onError: (e) => toast(errText(e), 'error') },
            )
          }
        >
          {tc('save')}
        </Button>
      }
    >
      <div className="grid gap-3">
        <Field label={t('person')}>
          {(p) => (
            <Select {...p} value={userId} disabled={Boolean(shift.id)} onChange={(e) => setUserId(e.target.value)}>
              {staff.map((s) => (
                <option key={s.userId} value={s.userId}>
                  {s.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <TextField label={t('in')} type="datetime-local" value={inAt} max={now} onChange={(e) => setIn(e.target.value)} />
        <TextField label={t('outCol')} hint={t('outHint')} type="datetime-local" value={outAt} max={now} onChange={(e) => setOut(e.target.value)} />
        <TextField label={t('note')} value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
      </div>
    </Modal>
  );
}

function Pay() {
  const t = useTranslations('office.team');
  const locale = useLocale();
  const errText = useErrorText();
  const today = useToday();
  const [month, setMonth] = useState(today.slice(0, 7));
  const q = useStaffQuery('people.payroll', { month }, { staleTime: 15_000 });
  const [rate, setRate] = useState<Line | null>(null);
  const [advance, setAdvance] = useState<Line | null>(null);
  const [pay, setPay] = useState<Line | null>(null);
  const [slip, setSlip] = useState<Line | null>(null);
  const money = (p: number) => formatPaisa(p, locale);
  if (q.isPending) return <SkeletonList />;
  if (!q.data) return <ErrorNote message={errText(q.error)} onRetry={() => void q.refetch()} />;
  const lines = q.data.lines;
  const paid = lines.reduce((n, l) => n + (l.payslip?.netPaisa ?? 0), 0);
  const owed = lines.reduce((n, l) => n + (l.payslip ? 0 : Math.max(0, netPay({ ...l, deductionPaisa: 0, bonusPaisa: 0 }))), 0);
  return (
    <>
      <div className="mb-4 flex flex-wrap items-end gap-6">
        <TextField label={t('month')} type="month" value={month} max={today.slice(0, 7)} onChange={(e) => e.target.value && setMonth(e.target.value)} className="w-48" />
        <div>
          <p className="text-sm text-muted">{t('paidTotal')}</p>
          <p className="text-xl font-extrabold tnum">{money(paid)}</p>
        </div>
        <div>
          <p className="text-sm text-muted">{t('toPay')}</p>
          <p className="text-xl font-extrabold tnum">{money(owed)}</p>
        </div>
      </div>
      <p className="mb-4 max-w-3xl text-sm text-muted">{t('payHint')}</p>
      {!lines.length ? (
        <EmptyState icon={Users} title={t('noStaff')} />
      ) : (
        <Table head={[t('person'), t('rate'), t('worked'), t('salary'), t('advances'), t('net'), '']}>
          {lines.map((l) => {
            const net = l.payslip ? l.payslip.netPaisa : netPay({ ...l, deductionPaisa: 0, bonusPaisa: 0 });
            return (
              <tr key={l.userId}>
                <Td>
                  <span className="font-medium">{l.name || t('formerStaff')}</span>
                  {l.openShifts ? (
                    <Pill tone="alert" className="ms-2">
                      {t('checkShifts', { n: l.openShifts })}
                    </Pill>
                  ) : null}
                </Td>
                <Td className="tnum">
                  {l.monthlyPaisa === null ? <span className="text-muted">{t('noRate')}</span> : money(l.monthlyPaisa)}
                  <span className="block text-xs text-muted">{t('workingDays', { n: l.workingDays })}</span>
                </Td>
                <Td className="tnum">
                  {t('days', { n: l.daysWorked })}
                  <span className="block text-xs text-muted">{t('hm', hoursAndMinutes(l.minutesWorked))}</span>
                </Td>
                <Td className="tnum">{money(l.salaryPaisa)}</Td>
                <Td className="tnum">{l.advancesPaisa ? `−${money(l.advancesPaisa)}` : '—'}</Td>
                <Td className={cn('font-bold tnum', l.payslip && 'text-s-ready')}>
                  {money(Math.max(0, net))}
                  {net < 0 ? <span className="block text-xs font-normal text-muted">{t('advanceAhead', { amount: money(-net) })}</span> : null}
                  {l.payslip ? <span className="block text-xs font-normal">{t('paidOn', { date: formatDay(l.payslip.createdAt.slice(0, 10), locale) })}</span> : null}
                </Td>
                <Td>
                  <span className="flex justify-end gap-1">
                    {l.payslip ? (
                      <Button size="sm" variant="secondary" icon={Printer} onClick={() => setSlip(l)}>
                        {t('payslip')}
                      </Button>
                    ) : (
                      <>
                        <IconButton label={t('setRate', { name: l.name })} icon={Pencil} onClick={() => setRate(l)} />
                        <IconButton label={t('giveAdvance', { name: l.name })} icon={HandCoins} onClick={() => setAdvance(l)} />
                        <Button size="sm" icon={Banknote} disabled={l.monthlyPaisa === null} onClick={() => setPay(l)}>
                          {t('payNow')}
                        </Button>
                      </>
                    )}
                  </span>
                </Td>
              </tr>
            );
          })}
        </Table>
      )}
      {rate ? <RateForm line={rate} onClose={() => setRate(null)} /> : null}
      {advance ? <AdvanceForm line={advance} onClose={() => setAdvance(null)} /> : null}
      {pay ? <PayForm line={pay} month={month} onClose={() => setPay(null)} /> : null}
      {slip ? <Payslip line={slip} month={month} onClose={() => setSlip(null)} /> : null}
    </>
  );
}

function RateForm({ line, onClose }: { line: Line; onClose: () => void }) {
  const t = useTranslations('office.team');
  const tc = useTranslations('common');
  const errText = useErrorText();
  const save = useStaffCommand('people.setRate', { invalidate: [...REFRESH] });
  const [amount, setAmount] = useState<number | null>(line.monthlyPaisa);
  const [days, setDays] = useState(String(line.workingDays));
  const d = Number(days);
  return (
    <Modal
      open
      onOpenChange={(v) => !v && onClose()}
      title={t('setRate', { name: line.name })}
      footer={
        <Button
          busy={save.isPending}
          disabled={amount === null || !(d >= 20 && d <= 31)}
          onClick={() => save.mutate({ userId: line.userId, monthlyPaisa: amount ?? 0, workingDays: d }, { onSuccess: () => (toast(tc('saved')), onClose()), onError: (e) => toast(errText(e), 'error') })}
        >
          {tc('save')}
        </Button>
      }
    >
      <div className="grid gap-3">
        <MoneyField label={t('monthly')} value={amount} onValue={setAmount} />
        <TextField label={t('workingDaysLabel')} hint={t('workingDaysHint')} type="number" min={20} max={31} inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} />
      </div>
    </Modal>
  );
}

function AdvanceForm({ line, onClose }: { line: Line; onClose: () => void }) {
  const t = useTranslations('office.team');
  const tc = useTranslations('common');
  const locale = useLocale();
  const errText = useErrorText();
  const today = useToday();
  const save = useStaffCommand('people.advance', { invalidate: [...REFRESH] });
  const remove = useStaffCommand('people.removeAdvance', { invalidate: [...REFRESH] });
  const [amount, setAmount] = useState<number | null>(null);
  const [on, setOn] = useState(today);
  const [note, setNote] = useState('');
  return (
    <Modal
      open
      onOpenChange={(v) => !v && onClose()}
      title={t('giveAdvance', { name: line.name })}
      hint={t('advanceHint')}
      footer={
        <Button
          busy={save.isPending}
          disabled={!amount}
          onClick={() => save.mutate({ userId: line.userId, amountPaisa: amount ?? 0, givenOn: on, note: note.trim() || null }, { onSuccess: () => (toast(tc('saved')), onClose()), onError: (e) => toast(errText(e), 'error') })}
        >
          {t('recordAdvance')}
        </Button>
      }
    >
      <div className="grid gap-3">
        <MoneyField label={t('amount')} value={amount} onValue={setAmount} />
        <TextField label={t('givenOn')} type="date" value={on} max={today} onChange={(e) => setOn(e.target.value)} />
        <TextField label={t('note')} value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
        {line.advances.length ? (
          <div>
            <p className="mb-1 text-sm font-semibold">{t('openAdvances')}</p>
            <ul className="space-y-1">
              {line.advances.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-2 text-sm">
                  <span className="tnum">
                    {formatDay(a.givenOn, locale)} · {formatPaisa(a.amountPaisa, locale)}
                    {a.note ? <span className="text-muted"> · {a.note}</span> : null}
                  </span>
                  <IconButton label={t('remove')} icon={Trash2} onClick={() => remove.mutate({ id: a.id }, { onError: (e) => toast(errText(e), 'error') })} />
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}

function PayForm({ line, month, onClose }: { line: Line; month: string; onClose: () => void }) {
  const t = useTranslations('office.team');
  const tx = useTranslations('office');
  const locale = useLocale();
  const errText = useErrorText();
  const pay = useStaffCommand('people.pay', { invalidate: [...REFRESH] });
  const [deduction, setDeduction] = useState<number | null>(0);
  const [bonus, setBonus] = useState<number | null>(0);
  const [way, setWay] = useState<SalaryPayWay>('cash');
  const [note, setNote] = useState('');
  const net = netPay({ ...line, deductionPaisa: deduction ?? 0, bonusPaisa: bonus ?? 0 });
  const money = (p: number) => formatPaisa(p, locale);
  return (
    <Modal
      open
      onOpenChange={(v) => !v && onClose()}
      title={t('payTitle', { name: line.name, month })}
      hint={t('payFormHint')}
      footer={
        <Button
          icon={Banknote}
          busy={pay.isPending}
          disabled={net < 0}
          onClick={() =>
            pay.mutate(
              { userId: line.userId, month, deductionPaisa: deduction ?? 0, bonusPaisa: bonus ?? 0, payWay: way, note: note.trim() || null },
              { onSuccess: () => (toast(t('paid', { name: line.name })), onClose()), onError: (e) => toast(errText(e), 'error') },
            )
          }
        >
          {t('payAmount', { amount: money(Math.max(0, net)) })}
        </Button>
      }
    >
      <dl className="mb-4 space-y-1 tnum">
        <div className="flex justify-between">
          <dt>{t('salaryFor', { n: line.daysWorked, of: line.workingDays })}</dt>
          <dd>{money(line.salaryPaisa)}</dd>
        </div>
        {line.advancesPaisa ? (
          <div className="flex justify-between">
            <dt>{t('advances')}</dt>
            <dd>−{money(line.advancesPaisa)}</dd>
          </div>
        ) : null}
      </dl>
      <div className="grid gap-3 sm:grid-cols-2">
        <MoneyField label={t('deduction')} value={deduction} onValue={setDeduction} />
        <MoneyField label={t('bonus')} value={bonus} onValue={setBonus} />
        <Field label={t('payWay')}>
          {(p) => (
            <Select {...p} value={way} onChange={(e) => setWay(e.target.value as SalaryPayWay)}>
              {PAY_WAYS.map((w) => (
                <option key={w} value={w}>
                  {tx(`payWay.${w}`)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <TextField label={t('note')} value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
      </div>
      {net < 0 ? <p className="mt-3 text-sm font-semibold text-s-alert">{t('negative')}</p> : null}
      <p className="mt-3 text-sm text-muted">{t('expenseNote')}</p>
    </Modal>
  );
}

/** A printable payslip, from what was saved on payday. */
function Payslip({ line, month, onClose }: { line: Line; month: string; onClose: () => void }) {
  const t = useTranslations('office.team');
  const tx = useTranslations('office');
  const locale = useLocale();
  const me = useStaffQuery('me.branch', undefined, { staleTime: 60_000 });
  const s = line.payslip!;
  const money = (p: number) => formatPaisa(p, locale);
  const row = (k: string, v: string, strong?: boolean) => (
    <div className={cn('flex justify-between gap-4 py-1', strong && 'border-t border-line pt-2 text-lg font-extrabold')}>
      <dt>{k}</dt>
      <dd className="tnum">{v}</dd>
    </div>
  );
  return (
    <Modal
      open
      onOpenChange={(v) => !v && onClose()}
      title={t('payslip')}
      footer={
        <Button icon={Printer} onClick={() => window.print()}>
          {t('print')}
        </Button>
      }
    >
      <div className="print-area">
        <p className="font-bold">{me.data?.org.name}</p>
        <p className="text-sm text-muted">{me.data?.branch.name}</p>
        <p className="mt-3 text-lg font-bold">
          {line.name} · {month}
        </p>
        <dl className="mt-3">
          {row(t('daysWorked'), t('days', { n: s.daysWorked }))}
          {row(t('hoursWorked'), t('hm', hoursAndMinutes(s.minutesWorked)))}
          {row(t('salary'), money(s.salaryPaisa))}
          {s.bonusPaisa ? row(t('bonus'), money(s.bonusPaisa)) : null}
          {s.deductionPaisa ? row(t('deduction'), `−${money(s.deductionPaisa)}`) : null}
          {s.advancesPaisa ? row(t('advances'), `−${money(s.advancesPaisa)}`) : null}
          {row(t('net'), money(s.netPaisa), true)}
        </dl>
        <p className="mt-2 text-sm text-muted">
          {t('paidBy', { way: tx(`payWay.${s.payWay}`), date: formatDay(s.createdAt.slice(0, 10), locale) })}
        </p>
        {s.note ? <p className="mt-1 text-sm">{s.note}</p> : null}
        <p className="mt-6 text-sm">{t('signature')}</p>
      </div>
    </Modal>
  );
}
