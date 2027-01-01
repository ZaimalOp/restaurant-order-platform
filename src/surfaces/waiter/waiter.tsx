'use client';

import { BellPlus, ClipboardCheck, ConciergeBell, HandPlatter, MessageSquareWarning, Table2, TriangleAlert, Users } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useMemo, useState, type CSSProperties } from 'react';

import { useFlip } from '@/components/motion';

import { Button, Card, cn, EmptyState, ErrorNote, Pill, Segmented, SkeletonList, Stepper, VISIT_TONE } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useErrorText, useStaffApi, useStaffCommand, useStaffQuery, type Json } from '@/core/client/api';
import type { StaffOutput } from '@/core/client/types';
import { pick } from '@/core/i18n';
import { useMoney } from '@/core/region/client';
import { REQUEST_ICON } from '../guest/assist';
import { clockText, playAlert, StartShift, useNewIds, useNow, useShift } from '../staff/alerts';
import { OrderPad } from '../staff/order-pad';
import { usePlace, type Takeaway } from '../staff/place';
import { RejectDialog } from '../staff/reject-dialog';
import { StaffShell } from '../staff/shell';

type Home = Json<StaffOutput<'waiter.home'>>;
type Tab = 'tasks' | 'ready' | 'approvals' | 'tables';

export function WaiterScreen() {
  return (
    <StaffShell screen="waiter" need="task.view">
      <WaiterHome />
    </StaffShell>
  );
}

function WaiterHome() {
  const t = useTranslations('waiter');
  const errText = useErrorText();
  const home = useStaffQuery('waiter.home');
  const shift = useShift();
  const [tab, setTab] = useState<Tab>('tasks');
  const flip = useFlip<HTMLDivElement>();
  const now = useNow(home.data?.now);
  const d = home.data;

  const alertIds = useMemo(() => (d ? [...d.tasks.filter((x) => !x.assignee || x.mine).map((x) => x.id), ...d.loose.map((x) => x.id), ...d.ready.map((x) => x.id), ...d.approvals.map((x) => x.visitId)] : undefined), [d]);
  useNewIds(alertIds, () => playAlert('task'));
  const late = useMemo(() => d?.tasks.filter((x) => x.escalation > 0).map((x) => `${x.id}:${x.escalation}`), [d]);
  useNewIds(late, () => playAlert('urgent'));

  if (home.isPending) return <SkeletonList className="m-4" />;
  if (!d) return <ErrorNote className="m-4" message={errText(home.error)} onRetry={() => void home.refetch()} />;
  const taskCount = d.tasks.length + d.loose.length;

  return (
    <div className="mx-auto w-full max-w-2xl pb-28">
      <Presence status={d.me.status} shift={shift} push={d.push} />
      <div className="sticky top-[61px] z-20 bg-paper/92 px-3 py-2 backdrop-blur-lg">
        <Segmented
          label={t('title')}
          value={tab}
          onChange={setTab}
          options={[
            { value: 'tasks', label: t('tasks'), count: taskCount },
            { value: 'ready', label: t('ready'), count: d.ready.length },
            { value: 'approvals', label: t('approvals'), count: d.approvals.length },
            { value: 'tables', label: t('tables') },
          ]}
        />
      </div>
      <div ref={flip} key={tab} className="enter relative space-y-3 px-3">
        {tab === 'tasks' ? <Tasks d={d} now={now} /> : null}
        {tab === 'ready' ? <Ready d={d} now={now} /> : null}
        {tab === 'approvals' ? <Approvals d={d} now={now} /> : null}
        {tab === 'tables' ? <Tables d={d} now={now} /> : null}
      </div>
    </div>
  );
}

function Presence({ status, shift, push }: { status: string; shift: ReturnType<typeof useShift>; push: boolean }) {
  const t = useTranslations('waiter');
  const errText = useErrorText();
  const set = useStaffCommand('waiter.presence', { invalidate: ['waiter.home'] });
  return (
    <div className="space-y-2 px-3 pt-3">
      <div className="flex items-center gap-2">
        <Segmented
          label={t('shift')}
          className="flex-1"
          value={status as 'on_shift' | 'break' | 'off'}
          onChange={(v) => {
            set.mutate({ status: v }, { onError: (e) => toast(errText(e), 'error') });
            if (v === 'on_shift' && !shift.on) void shift.start();
          }}
          options={[
            { value: 'on_shift', label: t('onShift') },
            { value: 'break', label: t('onBreak') },
            { value: 'off', label: t('offShift') },
          ]}
        />
        <StartShift shift={shift} compact />
      </div>
      {status !== 'on_shift' ? <p className="text-sm text-muted">{t('shiftOffHint')}</p> : null}
      {push ? <PushToggle /> : null}
    </div>
  );
}

function PushToggle() {
  const t = useTranslations('waiter');
  const api = useStaffApi();
  const key = useStaffQuery('push.key', undefined, { staleTime: Infinity, enabled: !api.pane });
  const sub = useStaffCommand('push.subscribe');
  const [on, setOn] = useState(false);
  if (api.pane || !key.data?.key || typeof window === 'undefined' || !('PushManager' in window)) return null;
  if (on) return <p className="text-sm text-s-ready">{t('pushOn')}</p>;
  return (
    <Button
      variant="secondary"
      size="sm"
      icon={BellPlus}
      className="min-h-11"
      onClick={async () => {
        try {
          const reg = await navigator.serviceWorker.register('/sw.js');
          const s = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key.data.key! });
          const j = s.toJSON();
          await sub.mutateAsync({ endpoint: j.endpoint!, keys: { p256dh: j.keys!.p256dh, auth: j.keys!.auth } });
          setOn(true);
        } catch {
          toast(t('pushFail'), 'error');
        }
      }}
    >
      {t('push')}
    </Button>
  );
}

function Where({ table, areaEn, areaUr, takeaway }: { table: string; areaEn: string; areaUr: string | null; takeaway?: Takeaway }) {
  const placeOf = usePlace();
  const locale = useLocale();
  return (
    <p className="leading-tight">
      <span className="text-xl font-extrabold">{placeOf(table, takeaway)}</span>
      <span className="ms-2 text-sm text-muted">{pick(locale, areaEn, areaUr)}</span>
    </p>
  );
}

function Tasks({ d, now }: { d: Home; now: number }) {
  const t = useTranslations('waiter');
  const tc = useTranslations('common');
  const errText = useErrorText();
  const opt = { invalidate: ['waiter.home' as const] };
  const accept = useStaffCommand('task.accept', opt);
  const complete = useStaffCommand('task.complete', opt);
  const setReq = useStaffCommand('request.set', opt);
  const fail = { onError: (e: unknown) => toast(errText(e), 'error') };
  if (d.tasks.length + d.loose.length === 0) return <EmptyState icon={ConciergeBell} title={t('noTasks')} hint={t('noTasksHint')} />;
  return (
    <>
      {d.tasks.map((x) => {
        const Icon = x.type === 'check_table' ? MessageSquareWarning : (REQUEST_ICON[x.kind] ?? ConciergeBell);
        const taken = x.status === 'ACCEPTED' || x.status === 'IN_PROGRESS';
        return (
          <Card key={x.id} data-flip={x.id} style={x.escalation > 0 ? ({ '--halo': 'var(--s-alert)' } as CSSProperties) : undefined} className={cn('relative p-4 shadow-lift-2', x.escalation > 0 && 'halo border-2 border-s-alert')}>
            <div className="flex items-start gap-3">
              <span className={cn('grid size-14 shrink-0 place-items-center rounded-2xl', x.escalation > 0 ? 'bg-s-alert-soft text-s-alert' : 'bg-brand-soft text-brand-strong')}>
                <Icon className={cn('size-7', taken ? undefined : 'ring-bell-loop')} aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <Where {...x} />
                <p className="font-semibold">{x.type === 'verify_payment' ? t('verify') : x.type === 'check_table' ? t('checkTable') : tc(`request.${x.kind}`)}</p>
                {x.rating ? <p className="text-sm font-semibold text-s-alert">{t('rated', { n: x.rating })}</p> : null}
                {x.note ? <p className="text-sm text-muted">{x.note}</p> : null}
                <p className="mt-1 text-sm text-muted tnum">{t('waiting', { time: clockText((now - Date.parse(x.createdAt)) / 1000) })}</p>
              </div>
              {x.escalation > 0 ? (
                <Pill tone="alert" icon={TriangleAlert}>
                  {x.escalation > 1 ? t('urgent') : t('escalated')}
                </Pill>
              ) : null}
            </div>
            {taken && !x.mine ? <p className="mt-3 text-sm font-semibold text-muted">{t('acceptedBy', { name: x.assignee ?? '' })}</p> : null}
            {x.type === 'service_request' || x.type === 'check_table' ? (
              <div className="mt-3 flex gap-2">
                {taken ? null : (
                  <Button size="lg" className="flex-1" busy={accept.isPending} onClick={() => accept.mutate({ taskId: x.id }, fail)}>
                    {t('accept')}
                  </Button>
                )}
                {!taken || x.mine || d.me.isManager ? (
                  <Button size="lg" variant={taken ? 'ready' : 'secondary'} className="flex-1" busy={complete.isPending} onClick={() => complete.mutate({ taskId: x.id }, fail)}>
                    {t('done')}
                  </Button>
                ) : null}
              </div>
            ) : null}
          </Card>
        );
      })}
      {d.loose.map((x) => {
        const Icon = REQUEST_ICON[x.kind] ?? ConciergeBell;
        return (
          <Card key={x.id} data-flip={x.id} className="p-4 shadow-lift-2">
            <div className="flex items-start gap-3">
              <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-brand-soft text-brand-strong">
                <Icon className={cn('size-7', x.status === 'open' && 'ring-bell-loop')} aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <Where {...x} />
                <p className="font-semibold">{tc(`request.${x.kind}`)}</p>
                <p className="mt-1 text-sm text-muted tnum">{t('waiting', { time: clockText((now - Date.parse(x.createdAt)) / 1000) })}</p>
              </div>
            </div>
            <div className="mt-3 flex gap-2">
              {x.status === 'open' ? (
                <Button size="lg" className="flex-1" busy={setReq.isPending} onClick={() => setReq.mutate({ requestId: x.id, status: 'acknowledged' }, fail)}>
                  {t('accept')}
                </Button>
              ) : null}
              <Button size="lg" variant={x.status === 'open' ? 'secondary' : 'ready'} className="flex-1" onClick={() => setReq.mutate({ requestId: x.id, status: 'completed' }, fail)}>
                {t('done')}
              </Button>
            </div>
          </Card>
        );
      })}
    </>
  );
}

function Ready({ d, now }: { d: Home; now: number }) {
  const t = useTranslations('waiter');
  const tc = useTranslations('common');
  const locale = useLocale();
  const errText = useErrorText();
  const picked = useStaffCommand('order.pickedUp', { invalidate: ['waiter.home'] });
  const served = useStaffCommand('order.served', { invalidate: ['waiter.home'] });
  if (d.ready.length === 0) return <EmptyState icon={HandPlatter} title={t('noReady')} />;
  return d.ready.map((o) => (
    <Card key={o.id} data-flip={o.id} className="p-4 shadow-lift-2">
      <div className="flex items-start justify-between gap-3">
        <Where {...o} />
        <Pill tone="ready">{tc(`status.${o.status}`)}</Pill>
      </div>
      <p className="mt-0.5 text-sm text-muted tnum">
        {tc('orderNumber', { n: o.orderNumber })}
        {o.readyAt ? <> · {t('waiting', { time: clockText((now - Date.parse(o.readyAt)) / 1000) })}</> : null}
      </p>
      <ul className="my-3 space-y-1">
        {o.items.map((i) => (
          <li key={i.id} className="flex gap-2.5 text-lg">
            <span className="font-extrabold tnum">{i.quantity}×</span>
            <span>
              {pick(locale, i.nameEn, i.nameUr)}
              {i.variantEn ? <span className="text-muted"> · {pick(locale, i.variantEn, i.variantUr)}</span> : null}
            </span>
          </li>
        ))}
      </ul>
      <div className="flex gap-2">
        {d.pickupStep && o.status === 'READY' ? (
          <Button size="lg" className="flex-1" busy={picked.isPending} onClick={() => picked.mutate({ orderId: o.id }, { onError: (e) => toast(errText(e), 'error') })}>
            {t('pickedUp')}
          </Button>
        ) : (
          <Button
            size="lg"
            variant="ready"
            className="flex-1"
            busy={served.isPending}
            onClick={() => served.mutate({ orderId: o.id }, { onSuccess: () => toast(t('servedToast', { n: o.orderNumber })), onError: (e) => toast(errText(e), 'error') })}
          >
            {t('served')}
          </Button>
        )}
      </div>
    </Card>
  ));
}

function Approvals({ d, now }: { d: Home; now: number }) {
  const money = useMoney();
  const t = useTranslations('waiter');
  const tc = useTranslations('common');
  const locale = useLocale();
  const errText = useErrorText();
  const approve = useStaffCommand('visit.approve', { invalidate: ['waiter.home'] });
  const [rejecting, setRejecting] = useState<string | null>(null);
  if (d.approvals.length === 0) return <EmptyState icon={ClipboardCheck} title={t('noApprovals')} />;
  return (
    <>
      {d.approvals.map((v) => (
        <Card key={v.visitId} data-flip={v.visitId} className="border-2 border-s-hold p-4 shadow-lift-2">
          <div className="flex items-start justify-between gap-3">
            <Where {...v} />
            <Pill tone="hold">{tc('visit.PENDING_APPROVAL')}</Pill>
          </div>
          <p className="text-sm text-muted tnum">{t('waiting', { time: clockText((now - Date.parse(v.createdAt)) / 1000) })}</p>
          {v.joins ? (
            <p className={cn('mt-2 flex items-start gap-2 rounded-xl px-3 py-2 text-sm font-semibold', ['BILL_OPEN', 'PAID'].includes(v.joins) ? 'bg-s-prep-soft text-s-prep' : 'bg-s-new-soft text-s-new')}>
              <Users className="mt-0.5 size-4 shrink-0" aria-hidden />
              {['BILL_OPEN', 'PAID'].includes(v.joins) ? t('joinsBusy') : t('joins')}
            </p>
          ) : null}
          {v.orders.map((o) => (
            <div key={o.id} className="mt-3 rounded-xl bg-sunk p-3">
              <ul className="space-y-1">
                {o.items.map((i) => (
                  <li key={i.id} className="flex gap-2.5">
                    <span className="font-bold tnum">{i.quantity}×</span>
                    <span className="flex-1">
                      {pick(locale, i.nameEn, i.nameUr)}
                      {i.variantEn ? <span className="text-muted"> · {pick(locale, i.variantEn, i.variantUr)}</span> : null}
                      {i.note ? (
                        <span className="block text-sm font-semibold text-s-prep" dir="auto">
                          {i.note}
                        </span>
                      ) : null}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-end font-bold tnum">{money(o.totalPaisa)}</p>
            </div>
          ))}
          <div className="mt-3 flex gap-2">
            <Button size="lg" variant="quietDanger" onClick={() => setRejecting(v.visitId)}>
              {t('reject')}
            </Button>
            <Button size="lg" variant="ready" className="flex-1" busy={approve.isPending} onClick={() => approve.mutate({ visitId: v.visitId }, { onSuccess: () => toast(t(v.joins ? 'approvedJoin' : 'approved', { label: v.table })), onError: (e) => toast(errText(e), 'error') })}>
              {t('approve')}
            </Button>
          </div>
        </Card>
      ))}
      <RejectDialog visitId={rejecting} onClose={() => setRejecting(null)} />
    </>
  );
}

function Tables({ d, now }: { d: Home; now: number }) {
  const t = useTranslations('waiter');
  const tc = useTranslations('common');
  const locale = useLocale();
  const errText = useErrorText();
  const hasSection = d.areas.some((a) => a.mine);
  const [mine, setMine] = useState(hasSection);
  const [openId, setOpenId] = useState<string | null>(null);
  const [guests, setGuests] = useState(2);
  const [ordering, setOrdering] = useState<{ id: string; label: string } | null>(null);
  const open = useStaffCommand('visit.open', { invalidate: ['waiter.home'] });
  const bill = useStaffCommand('visit.requestBill', { invalidate: ['waiter.home'] });
  const areas = d.areas.filter((a) => !mine || a.mine);
  return (
    <>
      {hasSection ? (
        <Segmented
          label={t('tables')}
          value={mine ? 'mine' : 'all'}
          onChange={(v) => setMine(v === 'mine')}
          options={[
            { value: 'mine', label: t('mySection') },
            { value: 'all', label: t('allTables') },
          ]}
        />
      ) : null}
      {areas.map((a) => (
        <section key={a.id}>
          <h2 className="mt-3 mb-2 font-bold text-muted">{pick(locale, a.nameEn, a.nameUr)}</h2>
          <div className="grid gap-2">
            {d.tables
              .filter((x) => x.areaId === a.id)
              .map((x) => (
                <Card key={x.id} className="enter p-3">
                  <button type="button" className="flex min-h-11 w-full items-center gap-3 text-start" aria-expanded={openId === x.id} onClick={() => setOpenId(openId === x.id ? null : x.id)}>
                    <span className="grid h-11 min-w-11 place-items-center rounded-xl bg-sunk px-2 text-lg font-extrabold">{x.label}</span>
                    <span className="min-w-0 flex-1 text-sm text-muted">
                      {x.since ? <span className="tnum">{clockText((now - Date.parse(x.since)) / 1000)}</span> : t('seats', { n: x.seats })}
                      {x.guestCount ? (
                        <span className="ms-2 inline-flex items-center gap-1">
                          <Users className="size-4" aria-hidden />
                          {x.guestCount}
                        </span>
                      ) : null}
                    </span>
                    {x.status ? <Pill tone={VISIT_TONE[x.status] ?? 'done'}>{tc(`visit.${x.status}`)}</Pill> : <span className="text-sm font-semibold text-muted">{t('free')}</span>}
                  </button>
                  {openId === x.id ? (
                    <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3">
                      {x.code ? (
                        <p className="flex w-full items-center justify-between gap-3 rounded-xl bg-sunk px-3 py-2">
                          <span className="text-sm text-muted">{t('tableCode')}</span>
                          <span className="font-mono text-2xl font-extrabold tracking-widest" dir="ltr">
                            {x.code}
                          </span>
                        </p>
                      ) : null}
                      {x.visitId ? null : (
                        <>
                          <Stepper label={t('guests')} value={guests} max={30} onChange={setGuests} />
                          <Button icon={Table2} busy={open.isPending} onClick={() => open.mutate({ tableId: x.id, guestCount: guests }, { onError: (e) => toast(errText(e), 'error') })}>
                            {t('openTable')}
                          </Button>
                        </>
                      )}
                      <Button variant={x.visitId ? 'primary' : 'secondary'} icon={HandPlatter} disabled={x.status === 'BILL_OPEN' || x.status === 'PAID'} onClick={() => setOrdering({ id: x.id, label: x.label })}>
                        {t('takeOrder')}
                      </Button>
                      {x.visitId && x.status === 'OPEN' && d.billingOn ? (
                        <Button variant="secondary" busy={bill.isPending} onClick={() => bill.mutate({ visitId: x.visitId! }, { onSuccess: () => toast(t('billAsked')), onError: (e) => toast(errText(e), 'error') })}>
                          {t('requestBill')}
                        </Button>
                      ) : null}
                    </div>
                  ) : null}
                </Card>
              ))}
          </div>
        </section>
      ))}
      {ordering ? <OrderPad tableId={ordering.id} label={ordering.label} onClose={() => setOrdering(null)} /> : null}
    </>
  );
}
