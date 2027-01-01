'use client';

import { AlertTriangle, CheckCircle2, Plus, Printer, ShieldCheck, Thermometer, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';

import { Button, Card, cn, EmptyState, ErrorNote, Field, IconButton, PageHeader, Pill, Section, Segmented, Select, SkeletonList, TextField, Toggle } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useErrorText, useStaffApi, useStaffCommand, useStaffQuery, type Json } from '@/core/client/api';
import type { StaffOutput } from '@/core/client/types';
import { pick } from '@/core/i18n';
import { formatDay } from '@/core/i18n/dates';
import { useDates, useRegion, useToday } from '@/core/region/client';
import { addDays } from '@/core/time';
import { parseTemp, tempOk, UNIT_KINDS, type CheckItem, type CheckSlot, type UnitKind } from '@/modules/safety/client';
import { StaffShell } from './shell';

type Today = Json<StaffOutput<'safety.today'>>;
type Unit = NonNullable<Today['record']>['units'][number];
const REFRESH = ['safety.today', 'safety.record'] as const;
const deg = (tenths: number) => `${(tenths / 10).toLocaleString('en-PK', { maximumFractionDigits: 1 })} °C`;

/**
 * Food safety (D-78): the day's opening and closing checklists and fridge temperatures, filled in by the kitchen;
 * the record and the setup for managers. What a Punjab Food Authority inspector asks to see.
 */
export function SafetyScreen() {
  return (
    <StaffShell screen="safety" need="kitchen.update">
      <Safety />
    </StaffShell>
  );
}

function Safety() {
  const { country } = useRegion();
  const t = useTranslations('staff.safety');
  const errText = useErrorText();
  const api = useStaffApi();
  const me = useStaffQuery('me.branch', undefined, { staleTime: 60_000 });
  const q = useStaffQuery('safety.today', undefined, { staleTime: 15_000 });
  const manager = me.data?.permissions.includes('finance.manage');
  const [view, setView] = useState<'today' | 'record' | 'setup'>('today');
  if (q.isPending) return <SkeletonList className="m-4" />;
  if (!q.data) return <ErrorNote className="m-4" message={errText(q.error)} onRetry={() => void q.refetch()} />;
  return (
    <main className="mx-auto w-full max-w-5xl p-4 pb-16">
      <PageHeader title={t('title')} hint={t('hint', { country })} />
      {!q.data.enabled || !q.data.record ? (
        <EmptyState icon={ShieldCheck} title={t('off')} hint={t('offHint')}>
          {manager ? (
            <Link href={`/app/${api.org}/${api.branch}/admin/settings`} className="font-semibold underline">
              {t('openSettings')}
            </Link>
          ) : null}
        </EmptyState>
      ) : (
        <>
          {manager ? (
            <Segmented
              label={t('show')}
              value={view}
              onChange={setView}
              className="no-print mb-5 max-w-md"
              options={[
                { value: 'today', label: t('today') },
                { value: 'record', label: t('record') },
                { value: 'setup', label: t('setup') },
              ]}
            />
          ) : null}
          {view === 'today' ? <TodayView data={q.data} /> : view === 'record' ? <Record /> : <Setup data={q.data} />}
        </>
      )}
    </main>
  );
}

function TodayView({ data }: { data: Today }) {
  const record = data.record!;
  return (
    <div className="space-y-6">
      <div className="grid gap-4 lg:grid-cols-2">
        {data.checklists.map((c) => (
          <Checklist key={c.slot} slot={c.slot} items={c.items} done={record.checks.find((x) => x.slot === c.slot) ?? null} />
        ))}
      </div>
      <Temperatures units={record.units.filter((u) => u.active)} readings={record.readings} />
    </div>
  );
}

function Checklist({ slot, items, done }: { slot: CheckSlot; items: CheckItem[]; done: NonNullable<Today['record']>['checks'][number] | null }) {
  const dates = useDates();
  const t = useTranslations('staff.safety');
  const locale = useLocale();
  const errText = useErrorText();
  const save = useStaffCommand('safety.check', { invalidate: [...REFRESH] });
  const [answers, setAnswers] = useState<Record<string, { ok: boolean | null; note: string }>>({});
  if (done)
    return (
      <Card className="p-4">
        <h2 className="flex items-center gap-2 text-lg font-bold">
          <CheckCircle2 className="size-5 text-s-ready" aria-hidden />
          {t(`slot.${slot}`)}
        </h2>
        <p className="mt-1 text-sm text-muted">
          {t('doneBy', { name: done.doneByName ?? '—', time: dates.time(done.createdAt) })}
        </p>
        {done.problems ? (
          <ul className="mt-3 space-y-1">
            {done.results
              .filter((r) => !r.ok)
              .map((r) => (
                <li key={r.key} className="text-sm">
                  <span className="font-semibold text-s-alert">{pick(locale, r.en, r.ur || null)}</span>
                  {r.note ? <span className="text-muted"> · {r.note}</span> : null}
                </li>
              ))}
          </ul>
        ) : (
          <p className="mt-3 font-semibold text-s-ready">{t('allGood')}</p>
        )}
      </Card>
    );
  const all = items.every((i) => answers[i.key]?.ok !== undefined && answers[i.key]?.ok !== null);
  const notesOk = items.every((i) => answers[i.key]?.ok !== false || answers[i.key]?.note.trim());
  const set = (key: string, v: Partial<{ ok: boolean | null; note: string }>) =>
    setAnswers((a) => ({ ...a, [key]: { ok: a[key]?.ok ?? null, note: a[key]?.note ?? '', ...v } }));
  return (
    <Card className="p-4">
      <h2 className="text-lg font-bold">{t(`slot.${slot}`)}</h2>
      <ul className="mt-3 space-y-3">
        {items.map((i) => {
          const a = answers[i.key];
          return (
            <li key={i.key}>
              <p className="font-medium">{pick(locale, i.en, i.ur || null)}</p>
              <div className="mt-1 flex gap-2">
                <Button size="sm" variant={a?.ok === true ? 'ready' : 'secondary'} onClick={() => set(i.key, { ok: true })} aria-pressed={a?.ok === true}>
                  {t('yes')}
                </Button>
                <Button size="sm" variant={a?.ok === false ? 'danger' : 'secondary'} onClick={() => set(i.key, { ok: false })} aria-pressed={a?.ok === false}>
                  {t('problem')}
                </Button>
              </div>
              {a?.ok === false ? (
                <TextField label={t('whatWrong')} value={a.note} maxLength={200} className="mt-2" onChange={(e) => set(i.key, { note: e.target.value })} />
              ) : null}
            </li>
          );
        })}
      </ul>
      <Button
        className="mt-4 w-full"
        busy={save.isPending}
        disabled={!all || !notesOk}
        onClick={() =>
          save.mutate(
            { slot, results: items.map((i) => ({ key: i.key, ok: Boolean(answers[i.key]?.ok), note: answers[i.key]?.note || null })) },
            { onSuccess: () => toast(t('saved')), onError: (e) => toast(errText(e), 'error') },
          )
        }
      >
        {all ? t('finish') : t('answerAll', { n: items.filter((i) => answers[i.key]?.ok === undefined || answers[i.key]?.ok === null).length })}
      </Button>
    </Card>
  );
}

function Temperatures({ units, readings }: { units: Unit[]; readings: NonNullable<Today['record']>['readings'] }) {
  const dates = useDates();
  const t = useTranslations('staff.safety');
  const errText = useErrorText();
  const log = useStaffCommand('safety.temperature', { invalidate: [...REFRESH] });
  const [text, setText] = useState<Record<string, string>>({});
  const [note, setNote] = useState<Record<string, string>>({});
  return (
    <Section title={t('temps')} hint={t('tempsHint')}>
      {!units.length ? (
        <p className="text-muted">{t('noUnits')}</p>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {units.map((u) => {
            const tenths = parseTemp(text[u.id] ?? '');
            const bad = tenths !== null && !tempOk(u.kind, tenths);
            const mine = readings.filter((r) => r.unitId === u.id);
            return (
              <li key={u.id}>
                <Card className="p-4">
                  <p className="flex items-center gap-2 font-semibold">
                    <Thermometer className="size-5 text-brand-strong" aria-hidden />
                    {u.name}
                    <span className="text-sm font-normal text-muted">{t(`range.${u.kind}`)}</span>
                  </p>
                  <form
                    className="mt-2 flex flex-wrap items-end gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (tenths === null) return;
                      log.mutate(
                        { unitId: u.id, tenths, note: note[u.id]?.trim() || null },
                        {
                          onSuccess: (r) => {
                            toast(r.ok ? t('logged') : t('loggedBad'), r.ok ? 'ok' : 'error');
                            setText((x) => ({ ...x, [u.id]: '' }));
                            setNote((x) => ({ ...x, [u.id]: '' }));
                          },
                          onError: (err) => toast(errText(err), 'error'),
                        },
                      );
                    }}
                  >
                    <TextField label={t('reading')} inputMode="decimal" dir="ltr" className="w-28" value={text[u.id] ?? ''} onChange={(e) => setText((x) => ({ ...x, [u.id]: e.target.value }))} />
                    {bad ? (
                      <TextField label={t('whatDone')} hint={t('whatDoneHint')} className="min-w-48 flex-1" value={note[u.id] ?? ''} maxLength={200} onChange={(e) => setNote((x) => ({ ...x, [u.id]: e.target.value }))} />
                    ) : null}
                    <Button type="submit" busy={log.isPending} disabled={tenths === null || (bad && !note[u.id]?.trim())}>
                      {t('log')}
                    </Button>
                  </form>
                  {mine.length ? (
                    <ul className="mt-2 flex flex-wrap gap-2 text-sm">
                      {mine.map((r) => (
                        <li key={r.id}>
                          <Pill tone={r.ok ? 'ready' : 'alert'} icon={r.ok ? undefined : AlertTriangle}>
                            {dates.time(r.createdAt)} · {deg(r.tenths)}
                          </Pill>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-2 text-sm text-muted">{t('noReadingToday')}</p>
                  )}
                </Card>
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}

function Record() {
  const dates = useDates();
  const t = useTranslations('staff.safety');
  const locale = useLocale();
  const errText = useErrorText();
  const today = useToday();
  const me = useStaffQuery('me.branch', undefined, { staleTime: 60_000 });
  const [from, setFrom] = useState(addDays(today, -29));
  const q = useStaffQuery('safety.record', { from, to: today }, { staleTime: 30_000 });
  if (q.isPending) return <SkeletonList />;
  if (!q.data) return <ErrorNote message={errText(q.error)} onRetry={() => void q.refetch()} />;
  const days: string[] = [];
  for (let d = today; d >= from; d = addDays(d, -1)) days.push(d);
  const unitName = new Map(q.data.units.map((u) => [u.id, u.name]));
  return (
    <>
      <div className="no-print mb-4 flex flex-wrap items-end justify-between gap-3">
        <TextField label={t('from')} type="date" value={from} max={today} min={addDays(today, -92)} onChange={(e) => e.target.value && setFrom(e.target.value)} className="w-44" />
        <Button variant="secondary" icon={Printer} onClick={() => window.print()}>
          {t('print')}
        </Button>
      </div>
      <p className="mb-3 font-semibold">
        {me.data?.org.name} · {me.data?.branch.name} · {t('recordTitle', { from: formatDay(from, locale), to: formatDay(today, locale) })}
      </p>
      <div className="space-y-3">
        {days.map((d) => {
          const checks = q.data.checks.filter((c) => c.workDate === d);
          const readings = q.data.readings.filter((r) => r.workDate === d);
          return (
            <Card key={d} className="break-inside-avoid p-3">
              <p className="font-bold tnum">{formatDay(d, locale)}</p>
              <div className="mt-1 flex flex-wrap gap-2 text-sm">
                {(['opening', 'closing'] as const).map((slot) => {
                  const c = checks.find((x) => x.slot === slot);
                  return (
                    <Pill key={slot} tone={!c ? (d === today ? 'new' : 'alert') : c.problems ? 'prep' : 'ready'}>
                      {t(`slot.${slot}`)}: {!c ? t('missed') : c.problems ? t('problems', { n: c.problems }) : t('ok')}
                      {c?.doneByName ? ` · ${c.doneByName}` : ''}
                    </Pill>
                  );
                })}
              </div>
              {checks.flatMap((c) => c.results.filter((r) => !r.ok)).map((r) => (
                <p key={r.key} className="mt-1 text-sm">
                  <span className="font-semibold text-s-alert">{pick(locale, r.en, r.ur || null)}</span>
                  {r.note ? ` · ${r.note}` : ''}
                </p>
              ))}
              {readings.length ? (
                <p className="mt-1 text-sm tnum">
                  {[...readings].reverse().map((r, n) => (
                    <span key={r.id} className={cn(!r.ok && 'font-semibold text-s-alert')}>
                      {n ? ' · ' : ''}
                      {unitName.get(r.unitId)} {dates.time(r.createdAt)} {deg(r.tenths)}
                      {r.note ? ` (${r.note})` : ''}
                    </span>
                  ))}
                </p>
              ) : (
                <p className="mt-1 text-sm text-muted">{t('noReadings')}</p>
              )}
            </Card>
          );
        })}
      </div>
    </>
  );
}

function Setup({ data }: { data: Today }) {
  const t = useTranslations('staff.safety');
  return (
    <div className="space-y-6">
      {data.checklists.map((c) => (
        <ChecklistEditor key={c.slot} slot={c.slot} items={c.items} />
      ))}
      <Section title={t('units')} hint={t('unitsHint')}>
        <div className="space-y-2">
          {data.record!.units.map((u) => (
            <UnitRow key={u.id} unit={u} />
          ))}
          <UnitRow />
        </div>
      </Section>
      <p className="text-sm text-muted">{t('setupNote')}</p>
    </div>
  );
}

function ChecklistEditor({ slot, items }: { slot: CheckSlot; items: CheckItem[] }) {
  const t = useTranslations('staff.safety');
  const tc = useTranslations('common');
  const errText = useErrorText();
  const save = useStaffCommand('safety.saveChecklist', { invalidate: [...REFRESH] });
  const [list, setList] = useState(items);
  const dirty = JSON.stringify(list) !== JSON.stringify(items);
  return (
    <Section title={t(`slot.${slot}`)}>
      <ul className="space-y-3">
        {list.map((i, n) => (
          <li key={i.key} className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
            <TextField label={t('lineEn')} value={i.en} maxLength={160} onChange={(e) => setList(list.map((x, k) => (k === n ? { ...x, en: e.target.value } : x)))} />
            <TextField label={t('lineUr')} dir="rtl" value={i.ur} maxLength={160} onChange={(e) => setList(list.map((x, k) => (k === n ? { ...x, ur: e.target.value } : x)))} />
            <IconButton label={t('removeLine')} icon={Trash2} className="self-end" onClick={() => setList(list.filter((_, k) => k !== n))} />
          </li>
        ))}
      </ul>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="secondary" icon={Plus} onClick={() => setList([...list, { key: `line-${Date.now().toString(36)}`, en: '', ur: '' }])}>
          {t('addLine')}
        </Button>
        <Button
          disabled={!dirty || !list.length || list.some((i) => i.en.trim().length < 2)}
          busy={save.isPending}
          onClick={() => save.mutate({ slot, items: list }, { onSuccess: () => toast(tc('saved')), onError: (e) => toast(errText(e), 'error') })}
        >
          {tc('save')}
        </Button>
      </div>
    </Section>
  );
}

function UnitRow({ unit }: { unit?: Unit }) {
  const t = useTranslations('staff.safety');
  const tc = useTranslations('common');
  const errText = useErrorText();
  const save = useStaffCommand('safety.saveUnit', { invalidate: [...REFRESH] });
  const [name, setName] = useState(unit?.name ?? '');
  const [kind, setKind] = useState<UnitKind>(unit?.kind ?? 'fridge');
  const [active, setActive] = useState(unit?.active ?? true);
  const dirty = !unit || name !== unit.name || kind !== unit.kind || active !== unit.active;
  return (
    <div className="flex flex-wrap items-end gap-3">
      <TextField label={unit ? t('unitName') : t('newUnit')} value={name} maxLength={60} className="min-w-48 flex-1" onChange={(e) => setName(e.target.value)} />
      <Field label={t('kind')}>
        {(p) => (
          <Select {...p} value={kind} onChange={(e) => setKind(e.target.value as UnitKind)}>
            {UNIT_KINDS.map((k) => (
              <option key={k} value={k}>
                {t(`kinds.${k}`)}
              </option>
            ))}
          </Select>
        )}
      </Field>
      {unit ? <Toggle label={t('inUse')} checked={active} onChange={setActive} /> : null}
      <Button
        variant={unit ? 'secondary' : 'primary'}
        icon={unit ? undefined : Plus}
        disabled={!dirty || !name.trim()}
        busy={save.isPending}
        onClick={() =>
          save.mutate(
            { id: unit?.id, name: name.trim(), kind, active },
            { onSuccess: () => (toast(tc('saved')), unit ? null : setName('')), onError: (e) => toast(errText(e), 'error') },
          )
        }
      >
        {unit ? tc('save') : t('addUnit')}
      </Button>
    </div>
  );
}
