'use client';

import { Bell, Check, ChefHat, CircleCheck, Ellipsis, Flame, Printer, QrCode, RotateCcw, Sparkles, User, Utensils } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useMemo, useState, type CSSProperties } from 'react';

import { Ring, Roll, useFlip } from '@/components/motion';

import { Button, cn, ConfirmDialog, EmptyState, ErrorNote, Modal, Pill, Segmented, Select, SkeletonList, Toggle } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useErrorText, useStaffApi, useStaffCommand, useStaffQuery, type Json } from '@/core/client/api';
import type { StaffOutput } from '@/core/client/types';
import { pick } from '@/core/i18n';
import { useDates } from '@/core/region/client';
import { RECALL_SECONDS, urgency } from '@/modules/kitchen/client';
import { clockText, playAlert, StartShift, useNewIds, useNow, useShift } from '../staff/alerts';
import { usePlace } from '../staff/place';
import { LinkPill, StaffShell, useKitchenDark } from '../staff/shell';

type Board = Json<StaffOutput<'kitchen.board'>>;
type Ticket = Board['tickets'][number];

/** Opens the browser's print dialog, or prints silently when the browser runs in kiosk-printing mode. */
function printTicket(ticket: Ticket, width: number, locale: string, t: ReturnType<typeof useTranslations<'kitchen'>>, place: string, time: string): void {
  const active = ticket.items.filter((i) => i.status === 'active');
  const copy = ticket.printedCount > 0 ? `<p class="re">${t('reprint')}</p>` : '';
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
  const lines = active.map((i) => `<li><b>${i.quantity} × ${esc(pick(locale, i.nameEn, i.nameUr))}</b>${i.variantEn ? ` ${esc(pick(locale, i.variantEn, i.variantUr))}` : ''}${i.modifiers.length ? `<br>${esc(i.modifiers.map((m) => pick(locale, m.en, m.ur)).join(', '))}` : ''}${i.note ? `<br><i>${esc(i.note)}</i>` : ''}</li>`).join('');
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;width:0;height:0;border:0';
  frame.srcdoc = `<!doctype html><meta charset="utf-8"><title>${ticket.orderNumber}</title><style>@page{size:${width}mm auto;margin:3mm}body{font:14px sans-serif;width:${width - 8}mm;margin:0}h1{font-size:26px;margin:0}ul{list-style:none;padding:0;margin:8px 0}li{padding:6px 0;border-top:1px dashed #000;font-size:16px}.re{font-weight:700;border:2px solid #000;text-align:center}</style><body dir="${locale === 'ur' ? 'rtl' : 'ltr'}">${copy}<h1>${esc(place)}</h1><p>#${ticket.orderNumber} · ${time}</p><ul>${lines}</ul>${ticket.note ? `<p><b>${esc(ticket.note)}</b></p>` : ''}</body>`;
  frame.onload = () => {
    frame.contentWindow?.print();
    setTimeout(() => frame.remove(), 60_000);
  };
  document.body.append(frame);
}

export function KitchenScreen() {
  return (
    <StaffShell screen="kitchen" need="kitchen.view">
      <KitchenBoard />
    </StaffShell>
  );
}

function KitchenBoard() {
  const placeOf = usePlace();
  const dates = useDates();
  const t = useTranslations('kitchen');
  const locale = useLocale();
  const api = useStaffApi();
  const printed = useStaffCommand('kitchen.printed');
  const errText = useErrorText();
  const shift = useShift({ fullscreen: !api.pane });
  const [station, setStation] = useState('');
  const [tab, setTab] = useState<'new' | 'progress' | 'ready'>('new');
  const [soldOut, setSoldOut] = useState(false);
  const [flash, setFlash] = useState<Set<string>>(new Set());
  const flip = useFlip<HTMLDivElement>();
  const board = useStaffQuery('kitchen.board', station ? { stationId: station } : undefined);
  const now = useNow(board.data?.now);
  const newIds = useMemo(() => board.data?.tickets.filter((x) => x.status === 'NEW').map((x) => x.id), [board.data]);

  useNewIds(newIds, (fresh) => {
    setFlash(new Set(fresh));
    setTimeout(() => setFlash(new Set()), 2500);
    if (board.data?.config.sound) playAlert('ticket');
    // Automatic printing is for the one kitchen screen on the pass, never for a demo pane.
    const print = board.data?.config.print;
    if (print?.enabled && print.autoPrintOnSubmit && !api.pane) {
      for (const x of board.data?.tickets.filter((k) => fresh.includes(k.id) && k.printedCount === 0) ?? []) {
        printTicket(x, print.paperWidthMm, locale, t, placeOf(x.table, x.takeaway), dates.time(x.createdAt));
        printed.mutate({ ticketId: x.id });
      }
    }
  });

  if (board.isPending) return <SkeletonList className="m-4 h-40" />;
  if (board.isError && !board.data) return <ErrorNote className="m-4" message={errText(board.error)} onRetry={() => void board.refetch()} />;
  const data = board.data!;
  const columns = {
    new: data.tickets.filter((x) => x.status === 'NEW' || x.status === 'ACKNOWLEDGED' || x.status === 'CANCELLED'),
    progress: data.tickets.filter((x) => x.status === 'IN_PROGRESS'),
    ready: data.tickets.filter((x) => x.status === 'READY'),
  };
  const empty = { new: t('noneNew'), progress: t('noneProgress'), ready: t('noneReady') };
  const title = { new: t('new'), progress: t('inProgress'), ready: t('ready') };
  const live = { ...columns, new: columns.new.filter((x) => x.status !== 'CANCELLED') };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="no-print flex flex-wrap items-center gap-2 border-b border-line bg-card px-3 py-2">
        <Select aria-label={t('station')} value={station} onChange={(e) => setStation(e.target.value)} className="min-h-14 w-auto min-w-44 font-semibold">
          <option value="">{t('allStations')}</option>
          {data.stations.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </Select>
        <Button variant="secondary" icon={Utensils} className="min-h-14" onClick={() => setSoldOut(true)}>
          {t('soldOutPanel')}
        </Button>
        <span className="ms-auto flex items-center gap-2">
          {api.pane ? <LinkPill /> : null}
          <StartShift shift={shift} compact />
        </span>
      </div>

      <div className="p-2 lg:hidden">
        <Segmented
          label={t('title')}
          value={tab}
          onChange={setTab}
          options={[
            { value: 'new', label: t('new'), count: live.new.length },
            { value: 'progress', label: t('inProgress'), count: live.progress.length },
            { value: 'ready', label: t('ready'), count: live.ready.length },
          ]}
        />
      </div>

      <div ref={flip} className="relative grid min-h-0 flex-1 gap-4 p-3 lg:grid-cols-3">
        {(['new', 'progress', 'ready'] as const).map((k) => (
          <section key={k} aria-label={title[k]} className={cn('flex min-w-0 flex-col', tab !== k && 'max-lg:hidden')}>
            <h2 className="mb-2 hidden items-center gap-2.5 px-1 font-display text-xl font-extrabold tracking-tight lg:flex">
              <span className={cn('grid size-9 place-items-center rounded-xl', { new: 'bg-s-new-soft text-s-new', progress: 'bg-s-prep-soft text-s-prep', ready: 'bg-s-ready-soft text-s-ready' }[k])} aria-hidden>
                {k === 'new' ? <Bell key={live.new.length} className="ring-bell size-5" /> : k === 'progress' ? <Flame className={cn('size-5', live.progress.length && 'flicker')} /> : <CircleCheck key={live.ready.length} className="swap size-5" />}
              </span>
              {title[k]}
              <span key={live[k].length} className="swap ms-auto rounded-full bg-sunk px-3 py-0.5 text-base tnum">
                {live[k].length}
              </span>
            </h2>
            <div aria-hidden className="rail mb-3 hidden lg:block" />
            <div className="space-y-3">
              {columns[k].length === 0 ? <EmptyState icon={ChefHat} title={empty[k]} /> : null}
              {columns[k].map((ticket) => (
                <div key={ticket.id} data-flip={ticket.id}>
                  <TicketCard ticket={ticket} board={data} now={now} flash={flash.has(ticket.id)} />
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
      <SoldOutPanel open={soldOut} onOpenChange={setSoldOut} />
    </div>
  );
}

function TicketCard({ ticket, board, now, flash }: { ticket: Ticket; board: Board; now: number; flash: boolean }) {
  const placeOf = usePlace();
  const t = useTranslations('kitchen');
  const tc = useTranslations('common');
  const locale = useLocale();
  const dark = useKitchenDark();
  const errText = useErrorText();
  const act = useStaffCommand('kitchen.ticket', { invalidate: ['kitchen.board'] });
  const itemReady = useStaffCommand('kitchen.itemReady', { invalidate: ['kitchen.board'] });
  const [more, setMore] = useState(false);
  const elapsed = (now - Date.parse(ticket.createdAt)) / 1000;
  const done = ticket.status === 'READY' || ticket.status === 'CANCELLED';
  const u = done ? 'ok' : urgency(elapsed, board.config.overdueAfterMinutes);
  const run = (action: 'acknowledge' | 'start' | 'ready' | 'recall') => act.mutate({ ticketId: ticket.id, action }, { onError: (e) => toast(errText(e), 'error') });
  const canUndo = ticket.status === 'READY' && ticket.readyAt && (now - Date.parse(ticket.readyAt)) / 1000 < RECALL_SECONDS;
  const station = board.stations.find((s) => s.id === ticket.stationId);

  return (
    <article
      aria-label={`${tc('orderNumber', { n: ticket.orderNumber })}, ${placeOf(ticket.table, ticket.takeaway)}`}
      style={u === 'overdue' ? ({ '--halo': 'var(--s-alert)' } as CSSProperties) : undefined}
      className={cn('relative rounded-2xl border-2 bg-card shadow-lift-2 transition-[border-color] duration-500', flash && 'flash hang', u === 'overdue' ? 'halo border-s-alert' : u === 'soon' ? 'border-s-prep' : 'border-line', ticket.status === 'CANCELLED' && 'opacity-60')}
    >
      <header className="flex items-start justify-between gap-2 border-b border-line px-4 py-3">
        <div className="min-w-0">
          <p className="flex flex-wrap items-baseline gap-x-2.5 text-2xl leading-tight font-extrabold">
            <span>{placeOf(ticket.table, ticket.takeaway)}</span>
            <span className="text-lg font-semibold text-muted tnum">#{ticket.orderNumber}</span>
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
            <span>{pick(locale, ticket.areaEn, ticket.areaUr)}</span>
            <span className="inline-flex items-center gap-1">
              {ticket.source === 'guest_qr' ? <QrCode className="size-4" aria-hidden /> : <User className="size-4" aria-hidden />}
              {ticket.source === 'guest_qr' ? t('qr') : t('staff')}
            </span>
            {station && board.stations.length > 1 ? <span>{station.name}</span> : null}
            {ticket.isFirst ? (
              <span className="inline-flex items-center gap-1 font-semibold text-s-hold">
                <Sparkles className="size-4" aria-hidden />
                {t('first')}
              </span>
            ) : null}
          </div>
        </div>
        <div className="shrink-0 text-end">
          {ticket.status === 'CANCELLED' ? (
            <Pill tone="alert">{t('cancelled')}</Pill>
          ) : (
            <>
              <p className={cn('flex items-center justify-end gap-2.5 text-2xl font-bold tnum', u === 'overdue' ? 'text-s-alert' : u === 'soon' ? 'text-s-prep' : 'text-ink')}>
                {done ? null : <Ring value={elapsed / (board.config.overdueAfterMinutes * 60)} size={30} stroke={5} className={u === 'ok' ? 'text-brand' : undefined} />}
                {clockText(done && ticket.readyAt ? (Date.parse(ticket.readyAt) - Date.parse(ticket.createdAt)) / 1000 : elapsed)}
              </p>
              {u !== 'ok' ? <p className={cn('text-sm font-bold', u === 'overdue' ? 'text-s-alert' : 'text-s-prep')}>{u === 'overdue' ? t('overdue') : t('soon')}</p> : null}
            </>
          )}
        </div>
      </header>

      <ul className="divide-y divide-line px-4">
        {ticket.items.map((i) => {
          const off = i.status === 'cancelled' || i.ticketItemStatus === 'cancelled';
          const name = pick(locale, i.nameEn, i.nameUr);
          return (
            <li key={i.id} className={cn('flex gap-3 py-3', off && 'text-muted line-through')}>
              <span className="min-w-11 text-[1.875rem] leading-none font-extrabold text-brand-strong tnum">
                <Roll>{`${i.quantity}×`}</Roll>
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[1.3125rem] leading-tight font-bold">
                  {name}
                  {i.variantEn ? <span className="font-semibold"> · {pick(locale, i.variantEn, i.variantUr)}</span> : null}
                </p>
                {i.modifiers.length ? <p className="mt-0.5 text-lg leading-snug text-muted">{i.modifiers.map((m) => pick(locale, m.en, m.ur)).join(locale === 'ur' ? '، ' : ', ')}</p> : null}
                {i.note ? (
                  <p className="mt-1.5 inline-block rounded-lg bg-s-prep-soft px-2.5 py-1 text-lg font-semibold text-s-prep" dir="auto">
                    {i.note}
                  </p>
                ) : null}
              </div>
              {board.config.itemLevelStatus && ticket.status === 'IN_PROGRESS' && !off ? (
                <button
                  type="button"
                  aria-pressed={i.ticketItemStatus === 'ready'}
                  aria-label={t('itemReady', { name })}
                  onClick={() => itemReady.mutate({ ticketItemId: i.ticketItemId, ready: i.ticketItemStatus !== 'ready' }, { onError: (e) => toast(errText(e), 'error') })}
                  className={cn('press grid size-14 shrink-0 place-items-center rounded-xl border-2', i.ticketItemStatus === 'ready' ? 'border-s-ready bg-s-ready-soft text-s-ready' : 'border-line-strong text-muted')}
                >
                  <Check key={i.ticketItemStatus} className="draw-check size-7" aria-hidden />
                </button>
              ) : null}
            </li>
          );
        })}
      </ul>
      {ticket.note ? (
        <p className="mx-4 mb-3 rounded-lg bg-s-prep-soft px-3 py-2 text-lg font-semibold text-s-prep" dir="auto">
          {t('note')}: {ticket.note}
        </p>
      ) : null}

      {ticket.status === 'CANCELLED' ? null : (
        <footer className="no-print flex gap-2 border-t border-line p-3">
          {ticket.status === 'NEW' && board.config.acceptStep ? (
            <Button size="lg" icon={Check} className="min-h-16 flex-1 text-xl" busy={act.isPending} onClick={() => run('acknowledge')}>
              {t('accept')}
            </Button>
          ) : null}
          {(ticket.status === 'NEW' && !board.config.acceptStep) || ticket.status === 'ACKNOWLEDGED' ? (
            <Button size="lg" icon={Flame} className={cn('min-h-16 flex-1 bg-s-prep text-xl', dark ? 'text-[#231500]' : 'text-white')} busy={act.isPending} onClick={() => run('start')}>
              {t('start')}
            </Button>
          ) : null}
          {ticket.status === 'IN_PROGRESS' ? (
            <Button size="lg" icon={Check} className={cn('min-h-16 flex-1 bg-s-ready text-xl', dark ? 'text-[#04210f]' : 'text-white')} busy={act.isPending} onClick={() => run('ready')}>
              {t('markReady')}
            </Button>
          ) : null}
          {ticket.status === 'READY' ? (
            <Button variant="secondary" size="lg" icon={RotateCcw} className="min-h-16 flex-1" disabled={!canUndo} busy={act.isPending} onClick={() => run('recall')}>
              {t('undo')}
            </Button>
          ) : null}
          <button type="button" aria-label={t('more', { n: ticket.orderNumber })} onClick={() => setMore(true)} className="press grid size-16 shrink-0 place-items-center rounded-xl border border-line-strong">
            <Ellipsis className="size-7" aria-hidden />
          </button>
        </footer>
      )}
      <TicketMenu ticket={ticket} board={board} open={more} onOpenChange={setMore} />
    </article>
  );
}

function TicketMenu({ ticket, board, open, onOpenChange }: { ticket: Ticket; board: Board; open: boolean; onOpenChange: (o: boolean) => void }) {
  const placeOf = usePlace();
  const t = useTranslations('kitchen');
  const tc = useTranslations('common');
  const locale = useLocale();
  const errText = useErrorText();
  const dates = useDates();
  const unavailable = useStaffCommand('kitchen.itemUnavailable', { invalidate: ['kitchen.board', 'menu.availability'] });
  const dark = useKitchenDark();
  const reject = useStaffCommand('kitchen.reject', { invalidate: ['kitchen.board'] });
  const printed = useStaffCommand('kitchen.printed', { invalidate: ['kitchen.board'] });
  const [item, setItem] = useState<Ticket['items'][number] | null>(null);
  const [sold, setSold] = useState(true);
  const [rejecting, setRejecting] = useState(false);
  const reasons = [t('reasons.outOfStock'), t('reasons.closed'), t('reasons.equipment')];
  const active = ticket.items.filter((i) => i.status === 'active');
  const canReject = ticket.orderStatus === 'SUBMITTED' || ticket.orderStatus === 'ACCEPTED';

  function print() {
    printTicket(ticket, board.config.print.paperWidthMm, locale, t, placeOf(ticket.table, ticket.takeaway), dates.time(ticket.createdAt));
    printed.mutate({ ticketId: ticket.id });
    onOpenChange(false);
  }

  return (
    <>
      <Modal open={open} onOpenChange={onOpenChange} title={t('more', { n: ticket.orderNumber })} className={cn('bg-card text-ink', dark && 'kds')}>
        <div className="space-y-5">
          <div>
            <h3 className="mb-2 font-bold">{t('unavailableTitle')}</h3>
            <p className="mb-3 text-muted">{t('unavailableBody')}</p>
            <div className="grid gap-2">
              {active.map((i) => (
                <Button key={i.id} variant="secondary" size="lg" className="justify-start" onClick={() => setItem(i)}>
                  {i.quantity}× {pick(locale, i.nameEn, i.nameUr)}
                </Button>
              ))}
            </div>
          </div>
          <div className="grid gap-2">
            {board.config.print.enabled ? (
              <Button variant="secondary" size="lg" icon={Printer} onClick={print}>
                {ticket.printedCount > 0 ? `${t('print')} (${t('reprint')})` : t('print')}
              </Button>
            ) : null}
            {canReject ? (
              <Button variant="quietDanger" size="lg" onClick={() => setRejecting(true)}>
                {t('reject')}
              </Button>
            ) : null}
          </div>
        </div>
      </Modal>
      <ConfirmDialog
        open={item !== null}
        onOpenChange={(o) => !o && setItem(null)}
        title={item ? pick(locale, item.nameEn, item.nameUr) : ''}
        body={<Toggle label={t('alsoSoldOut')} checked={sold} onChange={setSold} />}
        confirmLabel={t('unavailable')}
        danger
        busy={unavailable.isPending}
        reason={{ label: tc('reason'), required: true, suggestions: reasons.slice(0, 1) }}
        onConfirm={async (reason) => {
          if (!item) return;
          try {
            await unavailable.mutateAsync({ orderId: ticket.orderId, orderItemId: item.id, reason, markSoldOut: sold });
            setItem(null);
            onOpenChange(false);
          } catch (e) {
            toast(errText(e), 'error');
          }
        }}
      />
      <ConfirmDialog
        open={rejecting}
        onOpenChange={setRejecting}
        title={t('rejectTitle', { n: ticket.orderNumber })}
        body={t('rejectBody')}
        confirmLabel={t('reject')}
        danger
        busy={reject.isPending}
        reason={{ label: tc('reason'), required: true, suggestions: reasons }}
        onConfirm={async (reason) => {
          try {
            await reject.mutateAsync({ orderId: ticket.orderId, reason });
            setRejecting(false);
            onOpenChange(false);
          } catch (e) {
            toast(errText(e), 'error');
          }
        }}
      />
    </>
  );
}

function SoldOutPanel({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const t = useTranslations('kitchen');
  const locale = useLocale();
  const errText = useErrorText();
  const dark = useKitchenDark();
  const q = useStaffQuery('menu.availability', undefined, { enabled: open });
  const set = useStaffCommand('menu.setAvailability', { invalidate: ['menu.availability'] });
  return (
    <Modal open={open} onOpenChange={onOpenChange} title={t('soldOutPanel')} hint={t('soldOutHint')} className={cn('max-w-2xl bg-card text-ink', dark && 'kds')}>
      {q.isPending ? <SkeletonList rows={6} className="h-12" /> : null}
      {q.data?.categories.map((c) => (
        <section key={c.id} className="mb-4">
          <h3 className="mb-1 font-bold text-muted">{pick(locale, c.nameEn, c.nameUr)}</h3>
          {q.data.items
            .filter((i) => i.categoryId === c.id)
            .map((i) => (
              <Toggle key={i.id} label={pick(locale, i.nameEn, i.nameUr)} checked={i.available} disabled={set.isPending} onChange={(v) => set.mutate({ itemId: i.id, available: v }, { onError: (e) => toast(errText(e), 'error') })} />
            ))}
        </section>
      ))}
    </Modal>
  );
}
