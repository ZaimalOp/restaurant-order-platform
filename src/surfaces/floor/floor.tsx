'use client';

import { ArrowRightLeft, Ban, BellRing, ClockAlert, Flame, Hourglass, Moon, PauseCircle, PlayCircle, Users, Wallet, type LucideIcon } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import Link from 'next/link';
import { useState, type CSSProperties } from 'react';

import { Roll } from '@/components/motion';

import { Button, Card, cn, ConfirmDialog, ErrorNote, Pill, Select, Sheet, SkeletonList, VISIT_TONE } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useErrorText, useStaffApi, useStaffCommand, useStaffQuery, type Json } from '@/core/client/api';
import type { StaffOutput } from '@/core/client/types';
import { pick } from '@/core/i18n';
import { useMoney } from '@/core/region/client';
import { clockText, useNow } from '../staff/alerts';
import { usePlace } from '../staff/place';
import { RejectDialog } from '../staff/reject-dialog';
import { StaffShell } from '../staff/shell';

type View = Json<StaffOutput<'floor.view'>>;
type TableCard = View['tables'][number];
const FLAG: { key: keyof TableCard['flags']; icon: LucideIcon; cls: string }[] = [
  { key: 'overdue', icon: Flame, cls: 'text-s-alert' },
  { key: 'request', icon: BellRing, cls: 'text-s-new' },
  { key: 'pending', icon: Hourglass, cls: 'text-s-hold' },
  { key: 'claim', icon: Wallet, cls: 'text-s-hold' },
  { key: 'idle', icon: Moon, cls: 'text-s-prep' },
];

export function FloorScreen() {
  return (
    <StaffShell screen="floor" need="task.assign">
      <Floor />
    </StaffShell>
  );
}

function Floor() {
  const t = useTranslations('floor');
  const errText = useErrorText();
  const q = useStaffQuery('floor.view');
  const now = useNow(q.data?.now);
  const pause = useStaffCommand('floor.pauseBranch', { invalidate: ['floor.view', 'me.branch'] });
  const [openId, setOpen] = useState<string | null>(null);
  const [ask, setAsk] = useState(false);
  if (q.isPending) return <SkeletonList className="m-4" />;
  if (!q.data) return <ErrorNote className="m-4" message={errText(q.error)} onRetry={() => void q.refetch()} />;
  const d = q.data;
  const selected = d.tables.find((x) => x.id === openId) ?? null;
  return (
    <div className="grid gap-4 p-4 xl:grid-cols-[1fr_22rem]">
      <div className="min-w-0 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="font-display text-3xl font-extrabold tracking-tight">{t('title')}</h1>
          {d.qrPaused ? (
            <Button icon={PlayCircle} busy={pause.isPending} onClick={() => pause.mutate({ paused: false }, { onError: (e) => toast(errText(e), 'error') })}>
              {t('resumeBranch')}
            </Button>
          ) : (
            <Button variant="secondary" icon={PauseCircle} onClick={() => setAsk(true)}>
              {t('pauseBranch')}
            </Button>
          )}
        </div>
        {d.qrPaused ? <p className="rounded-xl bg-s-prep-soft px-4 py-3 font-semibold text-s-prep">{t('pausedBanner')}</p> : null}
        {d.areas.map((a) => (
          <Area key={a.id} area={a} d={d} now={now} onOpen={setOpen} />
        ))}
      </div>
      <aside className="space-y-4">
        <Exceptions d={d} now={now} onOpen={setOpen} />
        <Tasks d={d} now={now} />
        <Blocked d={d} now={now} />
        <Staff d={d} />
      </aside>
      {selected ? <TableSheet table={selected} d={d} now={now} onClose={() => setOpen(null)} /> : null}
      <ConfirmDialog
        open={ask}
        onOpenChange={setAsk}
        title={t('pauseAsk')}
        body={t('pauseBody')}
        confirmLabel={t('pauseBranch')}
        busy={pause.isPending}
        onConfirm={async () => {
          await pause.mutateAsync({ paused: true }).catch((e) => toast(errText(e), 'error'));
          setAsk(false);
        }}
      />
    </div>
  );
}

function Area({ area, d, now, onOpen }: { area: View['areas'][number]; d: View; now: number; onOpen: (id: string) => void }) {
  const money = useMoney();
  const placeOf = usePlace();
  const t = useTranslations('floor');
  const tc = useTranslations('common');
  const locale = useLocale();
  const tables = d.tables.filter((x) => x.areaId === area.id);
  const tone: Record<string, string> = {
    PENDING_APPROVAL: 'border-s-hold bg-s-hold-soft',
    OPEN: 'border-s-new bg-s-new-soft',
    BILL_REQUESTED: 'border-s-alert bg-s-alert-soft',
    BILL_OPEN: 'border-s-prep bg-s-prep-soft',
    PAID: 'border-s-ready bg-s-ready-soft',
  };
  return (
    <section aria-label={pick(locale, area.nameEn, area.nameUr)}>
      <h2 className="mb-2 flex items-baseline gap-2 text-lg font-bold">
        {pick(locale, area.nameEn, area.nameUr)}
        <span className="text-sm font-normal text-muted">{t('open', { n: tables.filter((x) => x.visitId).length })}</span>
      </h2>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-2.5">
        {tables.map((x, n) => (
          <button key={x.id} type="button" onClick={() => onOpen(x.id)} style={{ '--i': n } as CSSProperties} className={cn('enter-pop hover-lift flex min-h-32 flex-col rounded-2xl border-2 p-3 text-start shadow-lift-1 transition-colors duration-500', x.status ? tone[x.status] : 'border-line bg-card')}>
            <span className="flex items-start justify-between gap-2">
              <span className={cn('leading-none font-extrabold', x.takeaway ? 'text-lg' : 'text-2xl')}>{x.takeaway ? placeOf(x.label, x.takeaway) : x.label}</span>
              <span className="flex gap-1">
                {FLAG.filter((f) => x.flags[f.key]).map((f) => (
                  <f.icon key={f.key} className={cn('ring-bell-loop size-5', f.cls)} aria-label={t(f.key)} role="img" />
                ))}
                {x.qrPaused ? <PauseCircle className="size-5 text-s-prep" aria-label={t('tablePaused')} role="img" /> : null}
              </span>
            </span>
            <span key={x.status ?? 'free'} className="swap mt-1 origin-left text-sm font-semibold">
              {x.status ? tc(`visit.${x.status}`) : t('free')}
            </span>
            <span className="mt-auto flex items-end justify-between gap-2 pt-2 text-sm">
              <span className="text-muted tnum">
                {x.since ? clockText((now - Date.parse(x.since)) / 1000) : ''}
                {x.guestCount ? (
                  <span className="ms-1.5 inline-flex items-center gap-0.5">
                    <Users className="size-3.5" aria-hidden />
                    {x.guestCount}
                  </span>
                ) : null}
              </span>
              {x.visitId ? (
                <span className="font-bold tnum">
                  <Roll>{money(x.openPaisa)}</Roll>
                </span>
              ) : null}
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

function Exceptions({ d, now, onOpen }: { d: View; now: number; onOpen: (id: string) => void }) {
  const money = useMoney();
  const t = useTranslations('floor');
  const tc = useTranslations('common');
  const label = (id: string | null) => d.tables.find((x) => x.id === id)?.label ?? '';
  const age = (at: string | null) => (at ? clockText((now - Date.parse(at)) / 1000) : '');
  const rows: { key: string; tableId: string | null; text: string; at: string | null; tone: 'alert' | 'hold' | 'prep' }[] = [
    ...d.exceptions.escalated.map((x) => ({ key: x.id, tableId: x.tableId, text: `${t('escalated')}: ${t(`taskType.${x.type}`)}`, at: x.createdAt, tone: 'alert' as const })),
    ...d.exceptions.overdue.map((x) => ({ key: x.ticketId, tableId: x.tableId, text: `${t('overdue')} #${x.orderNumber}`, at: x.since, tone: 'alert' as const })),
    ...d.exceptions.claims.map((x) => ({ key: x.id, tableId: x.tableId, text: `${t('claim')}: ${money(x.amountPaisa)}`, at: x.claimedAt, tone: 'hold' as const })),
    ...d.tables.filter((x) => x.flags.pending).map((x) => ({ key: `p-${x.id}`, tableId: x.id, text: t('pending'), at: x.since, tone: 'hold' as const })),
    ...d.exceptions.requests.map((x) => ({ key: x.id, tableId: x.tableId, text: tc(`request.${x.kind}`), at: x.createdAt, tone: 'prep' as const })),
    ...d.exceptions.idle.map((x) => ({ key: `i-${x.visitId}`, tableId: x.tableId, text: t('idle'), at: x.since, tone: 'prep' as const })),
  ];
  return (
    <Card className="p-4">
      <h2 className="mb-2 flex items-center gap-2 font-bold">
        <ClockAlert className="size-5" aria-hidden />
        {t('exceptions')}
        {rows.length ? <span className="rounded-full bg-s-alert px-2 text-sm text-white tnum">{rows.length}</span> : null}
      </h2>
      {rows.length === 0 ? <p className="text-s-ready">{t('allGood')}</p> : null}
      <ul className="divide-y divide-line">
        {rows.map((r) => (
          <li key={r.key}>
            <button type="button" disabled={!r.tableId} onClick={() => r.tableId && onOpen(r.tableId)} className="press flex min-h-12 w-full items-center gap-3 text-start">
              <span className="grid h-9 min-w-9 place-items-center rounded-lg bg-sunk px-1.5 font-extrabold">{label(r.tableId)}</span>
              <span className={cn('min-w-0 flex-1 font-medium', r.tone === 'alert' ? 'text-s-alert' : r.tone === 'hold' ? 'text-s-hold' : 'text-s-prep')}>{r.text}</span>
              <span className="text-sm text-muted tnum">{age(r.at)}</span>
            </button>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function Tasks({ d, now }: { d: View; now: number }) {
  const t = useTranslations('floor');
  const tc = useTranslations('common');
  const errText = useErrorText();
  const assign = useStaffCommand('task.assign', { invalidate: ['floor.view'] });
  const people = d.staff.filter((s) => s.roleKey === 'waiter' || s.roleKey === 'branch_manager');
  return (
    <Card className="p-4">
      <h2 className="mb-2 font-bold">{t('tasks')}</h2>
      {d.tasks.length === 0 ? <p className="text-muted">{t('noTasks')}</p> : null}
      <ul className="space-y-3">
        {d.tasks.map((x) => (
          <li key={x.id}>
            <p className="flex items-baseline justify-between gap-2">
              <span className="font-semibold">
                {tc('table', { label: d.tables.find((y) => y.id === x.tableId)?.label ?? '' })} · {t(`taskType.${x.type}`)}
              </span>
              <span className="text-sm text-muted tnum">{clockText((now - Date.parse(x.createdAt)) / 1000)}</span>
            </p>
            <Select aria-label={t('assign')} value={x.assignedTo ?? ''} onChange={(e) => e.target.value && assign.mutate({ taskId: x.id, userId: e.target.value }, { onError: (err) => toast(errText(err), 'error') })} className="mt-1 text-sm">
              <option value="">{t('unassigned')}</option>
              {people.map((p) => (
                <option key={p.userId} value={p.userId}>
                  {p.name}
                </option>
              ))}
            </Select>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** Phones that cannot order or call here right now. A mistake is one tap away from fixed (D-90). */
function Blocked({ d, now }: { d: View; now: number }) {
  const t = useTranslations('floor');
  const tc = useTranslations('common');
  const errText = useErrorText();
  const block = useStaffCommand('floor.blockGuest', { invalidate: ['floor.view', 'visit.detail'] });
  if (d.blocked.length === 0) return null;
  return (
    <Card className="p-4">
      <h2 className="font-bold">{t('blockedPhones')}</h2>
      <p className="mb-2 text-sm text-muted">{t('blockedHint')}</p>
      <ul className="divide-y divide-line">
        {d.blocked.map((g) => (
          <li key={g.guestId} className="flex items-center gap-3 py-2">
            <span className="min-w-0 flex-1">
              {tc('table', { label: d.tables.find((x) => x.tableId === g.tableId)?.label ?? '' })}
              <span className="block text-sm text-muted">{t('seen', { time: clockText((now - Date.parse(g.at)) / 1000) })}</span>
            </span>
            <Button size="sm" variant="secondary" className="min-h-11" busy={block.isPending && block.variables?.guestId === g.guestId} onClick={() => block.mutate({ guestId: g.guestId, blocked: false }, { onError: (e) => toast(errText(e), 'error') })}>
              {t('unblock')}
            </Button>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function Staff({ d }: { d: View }) {
  const t = useTranslations('floor');
  const tc = useTranslations('common');
  const locale = useLocale();
  const errText = useErrorText();
  const sections = useStaffCommand('floor.sections', { invalidate: ['floor.view'] });
  const on = d.staff.filter((s) => s.status !== 'off');
  const waiters = d.staff.filter((s) => s.roleKey === 'waiter');
  return (
    <Card className="p-4">
      <h2 className="mb-2 font-bold">{t('staff')}</h2>
      {on.length === 0 ? <p className="text-muted">{t('noStaff')}</p> : null}
      <ul className="space-y-1">
        {on.map((s) => (
          <li key={s.userId} className="flex justify-between gap-2">
            <span>{s.name}</span>
            <span className="text-sm text-muted">{tc(`role.${s.roleKey}`)}</span>
          </li>
        ))}
      </ul>
      {d.mode === 'section' ? (
        <div className="mt-4">
          <h3 className="mb-2 font-bold">{t('sections')}</h3>
          {waiters.map((w) => (
            <fieldset key={w.userId} className="mb-2">
              <legend className="text-sm font-semibold">{w.name}</legend>
              <div className="flex flex-wrap gap-1.5">
                {d.areas.map((a) => {
                  const has = w.areaIds.includes(a.id);
                  return (
                    <button
                      key={a.id}
                      type="button"
                      aria-pressed={has}
                      onClick={() => sections.mutate({ userId: w.userId, areaIds: has ? w.areaIds.filter((x) => x !== a.id) : [...w.areaIds, a.id] }, { onError: (e) => toast(errText(e), 'error') })}
                      className={cn('press min-h-10 rounded-full border px-3 text-sm font-medium', has ? 'border-brand bg-brand-soft' : 'border-line-strong')}
                    >
                      {pick(locale, a.nameEn, a.nameUr)}
                    </button>
                  );
                })}
              </div>
            </fieldset>
          ))}
        </div>
      ) : null}
    </Card>
  );
}

function TableSheet({ table, d, now, onClose }: { table: TableCard; d: View; now: number; onClose: () => void }) {
  const money = useMoney();
  const locale = useLocale();
  const [rejecting, setRejecting] = useState<string | null>(null);
  const t = useTranslations('floor');
  const tc = useTranslations('common');
  const api = useStaffApi();
  const errText = useErrorText();
  const opt = { invalidate: ['floor.view' as const, 'visit.detail' as const] };
  const pause = useStaffCommand('floor.pauseTable', opt);
  const move = useStaffCommand('floor.moveVisit', opt);
  const block = useStaffCommand('floor.blockGuest', opt);
  const approve = useStaffCommand('visit.approve', opt);
  const detail = useStaffQuery('visit.detail', { visitId: table.visitId ?? '' }, { enabled: Boolean(table.visitId) });
  const fail = { onError: (e: unknown) => toast(errText(e), 'error') };
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()} title={tc('table', { label: table.label })}>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center gap-2">
          {table.status ? <Pill tone={VISIT_TONE[table.status] ?? 'done'}>{tc(`visit.${table.status}`)}</Pill> : <span className="text-muted">{t('free')}</span>}
          {FLAG.filter((f) => table.flags[f.key]).map((f) => (
            <span key={f.key} className={cn('inline-flex items-center gap-1 text-sm font-semibold', f.cls)}>
              <f.icon className="size-4" aria-hidden />
              {t(f.key)}
            </span>
          ))}
        </div>
        {table.waiting.map((w) => (
          <section key={w.visitId} className="rounded-2xl border-2 border-s-hold p-3">
            <p className="flex items-baseline justify-between gap-2 font-semibold">
              {w.joins ? t('waitingJoin') : t('waitingNew')}
              <span className="text-sm font-normal text-muted tnum">{clockText((now - Date.parse(w.since)) / 1000)}</span>
            </p>
            <p className="mt-1 text-sm">{w.items.map((i) => `${i.quantity}× ${pick(locale, i.nameEn, i.nameUr)}`).join(locale === 'ur' ? '، ' : ', ')}</p>
            <p className="text-sm font-bold tnum">{money(w.totalPaisa)}</p>
            <div className="mt-2 flex gap-2">
              <Button variant="quietDanger" onClick={() => setRejecting(w.visitId)}>
                {t('reject')}
              </Button>
              <Button variant="ready" className="flex-1" busy={approve.isPending && approve.variables?.visitId === w.visitId} onClick={() => approve.mutate({ visitId: w.visitId }, fail)}>
                {t('approve')}
              </Button>
            </div>
          </section>
        ))}
        <RejectDialog visitId={rejecting} onClose={() => setRejecting(null)} />
        {detail.data?.visit.code ? (
          <p className="flex items-center justify-between gap-3 rounded-xl bg-sunk px-3 py-2">
            <span className="text-sm text-muted">{t('tableCode')}</span>
            <span className="font-mono text-2xl font-extrabold tracking-widest" dir="ltr">
              {detail.data.visit.code}
            </span>
          </p>
        ) : null}
        <div className="grid gap-2">
          {table.visitId ? (
            <Link href={`/app/${api.org}/${api.branch}/cashier`} className="press flex min-h-11 items-center justify-center rounded-xl border border-line-strong font-semibold">
              {t('details')}
            </Link>
          ) : null}
          <Button variant="secondary" icon={table.qrPaused ? PlayCircle : PauseCircle} busy={pause.isPending} onClick={() => pause.mutate({ tableId: table.tableId, paused: !table.qrPaused }, fail)}>
            {table.qrPaused ? t('resumeTable') : t('pauseTable')}
          </Button>
        </div>
        {table.visitId && table.kind === 'dine_in' && table.status !== 'PENDING_APPROVAL' ? (
          <div>
            <label htmlFor="move-to" className="mb-1 flex items-center gap-2 font-semibold">
              <ArrowRightLeft className="size-4" aria-hidden />
              {t('moveTo', { label: table.label })}
            </label>
            <Select
              id="move-to"
              value=""
              onChange={(e) => {
                const to = d.tables.find((x) => x.id === e.target.value);
                if (!to) return;
                move.mutate(
                  { visitId: table.visitId!, toTableId: to.id },
                  {
                    onSuccess: () => {
                      toast(t('moveDone', { label: to.label }));
                      onClose();
                    },
                    ...fail,
                  },
                );
              }}
            >
              <option value="">—</option>
              {d.tables
                .filter((x) => !x.visitId && x.id !== table.id && x.kind === 'dine_in')
                .map((x) => (
                  <option key={x.id} value={x.id}>
                    {tc('table', { label: x.label })}
                  </option>
                ))}
            </Select>
          </div>
        ) : null}
        {detail.data?.guests.length ? (
          <div>
            <h3 className="mb-1 font-semibold">{t('devices')}</h3>
            <ul className="divide-y divide-line">
              {detail.data.guests.map((g, n) => (
                <li key={g.id} className="flex items-center gap-3 py-2">
                  <span className="min-w-0 flex-1">
                    {t('device', { n: n + 1 })}
                    <span className="block text-sm text-muted">{t('seen', { time: clockText((now - Date.parse(g.lastSeenAt)) / 1000) })}</span>
                  </span>
                  <Button size="sm" variant={g.blocked ? 'secondary' : 'quietDanger'} icon={Ban} className="min-h-11" busy={block.isPending} onClick={() => block.mutate({ guestId: g.id, blocked: !g.blocked }, fail)}>
                    {g.blocked ? t('unblock') : t('block')}
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </Sheet>
  );
}
