'use client';

import { Check, ExternalLink, Plus, Rocket, X } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';

import { Button, Card, cn, Field, IconButton, PageHeader, Select, TextField, Toggle } from '@/components/ui';
import { PlaceFields, type Place } from '@/components/region-fields';
import { toast } from '@/components/ui/toast';
import type { RoleKey } from '@/core/auth/permissions';
import { useErrorText } from '@/core/client/api';
import { COUNTRIES, HOME } from '@/core/region';
import { PRESETS, type PresetKey, type StyleKey } from '@/modules/config/client';
import { FirstStyle } from '../admin/mini-phone';
import { guestUrl, QrImage } from '../admin/tables';
import { usePlatformCommand, usePlatformQuery } from './api';
import { priceText } from './pages';

const STEPS = ['details', 'plan', 'branch', 'tables', 'owner', 'payments', 'menu', 'preview', 'live'] as const;
const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-/, '').slice(0, 40);
const validSlug = (s: string) => /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/.test(s);
const STAFF_ROLES: RoleKey[] = ['branch_manager', 'cashier', 'waiter', 'kitchen_device'];

/** A new restaurant, fully set up in under 30 minutes (§12). Steps 1-6 are one all-or-nothing command. */
export function Wizard() {
  const t = useTranslations('platform.wizard');
  const tp = useTranslations('platform.plans');
  const ts = useTranslations('admin.settings');
  const tc = useTranslations('common');
  const locale = useLocale();
  const errText = useErrorText();
  const plans = usePlatformQuery('platform.plans');
  const [step, setStep] = useState(0);
  const [made, setMade] = useState<{ orgId: string; branchId: string; orgSlug: string; branchSlug: string } | null>(null);
  const [live, setLive] = useState(false);
  const [f, setF] = useState({
    name: '',
    slug: '',
    place: { country: HOME.country, timeZone: HOME.timeZone } as Place,
    style: null as StyleKey | null,
    ownColour: false,
    brandColor: '#1766d6',
    planCode: '',
    trialDays: 14,
    branchName: '',
    branchSlug: '',
    address: '',
    phone: '',
    preset: 'cafe_simple' as PresetKey,
    areas: [{ nameEn: 'Main hall', nameUr: 'مین ہال', prefix: '', from: 1, count: 10, seats: 4 }],
    ownerName: '',
    ownerEmail: '',
    ownerPassword: '',
    staff: [] as { displayName: string; roleKey: RoleKey; username: string; password: string }[],
    cash: true,
    card: true,
  });
  const create = usePlatformCommand('platform.createOrg', ['platform.orgs']);
  const key = STEPS[step];
  const planCode = f.planCode || plans.data?.find((p) => p.active && p.code !== 'demo')?.code || '';
  const ok: Record<(typeof STEPS)[number], boolean> = {
    details: Boolean(f.name.trim()) && validSlug(f.slug),
    plan: Boolean(planCode),
    branch: Boolean(f.branchName.trim()) && validSlug(f.branchSlug),
    tables: f.areas.every((a) => a.nameEn.trim() && a.count > 0),
    owner: Boolean(f.ownerName.trim()) && f.ownerEmail.includes('@') && f.ownerPassword.length >= 8 && f.staff.every((s) => s.displayName.trim() && s.username.length >= 2 && s.password.length >= 8),
    payments: f.cash || f.card,
    menu: true,
    preview: true,
    live: true,
  };

  async function submit() {
    try {
      const r = await create.mutateAsync({
        name: f.name.trim(),
        slug: f.slug,
        ...f.place,
        ...(f.style ? { style: f.style } : {}),
        ...(f.ownColour ? { brandColor: f.brandColor } : {}),
        planCode,
        trialDays: f.trialDays,
        branch: { name: f.branchName.trim(), slug: f.branchSlug, address: f.address.trim() || null, phone: f.phone.trim() || null },
        preset: f.preset,
        areas: f.areas.map((a) => ({ ...a, nameEn: a.nameEn.trim(), nameUr: a.nameUr.trim() || null })),
        owner: { displayName: f.ownerName.trim(), email: f.ownerEmail.trim(), password: f.ownerPassword },
        staff: f.staff,
        methods: [...(f.cash ? (['cash'] as const) : []), ...(f.card ? (['card_counter'] as const) : [])],
      });
      setMade(r);
      toast(t('created'));
      setStep(step + 1);
    } catch (e) {
      toast(errText(e), 'error');
    }
  }

  return (
    <>
      <PageHeader title={t('title')} />
      <ol className="mb-5 flex flex-wrap gap-2">
        {STEPS.map((s, n) => (
          <li key={s}>
            <button
              type="button"
              disabled={made ? n < 6 : n > step}
              aria-current={n === step ? 'step' : undefined}
              onClick={() => setStep(n)}
              className={cn('press flex min-h-11 items-center gap-2 rounded-full border px-4 text-sm font-semibold disabled:cursor-default', n === step ? 'border-brand bg-brand-soft text-brand-strong' : n < step ? 'border-line text-s-ready' : 'border-line text-muted')}
            >
              {n < step ? <Check className="size-4" aria-hidden /> : <span className="tnum">{n + 1}</span>}
              {t(`steps.${s}`)}
            </button>
          </li>
        ))}
      </ol>
      <Card className="max-w-3xl p-5">
        {key === 'details' ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField label={t('name')} value={f.name} maxLength={120} onChange={(e) => setF({ ...f, name: e.target.value, slug: !f.slug || f.slug === slugify(f.name) ? slugify(e.target.value) : f.slug })} />
            <TextField label={t('code')} hint={t('codeHint')} dir="ltr" value={f.slug} onChange={(e) => setF({ ...f, slug: slugify(e.target.value) })} />
            <PlaceFields value={f.place} onChange={(place) => setF({ ...f, place })} />
            <div className="space-y-3 sm:col-span-2">
              <FirstStyle name={f.name} place={f.place} value={f.style} color={f.ownColour ? f.brandColor : null} onPick={(style) => setF({ ...f, style })} />
              <Toggle label={t('ownColour')} checked={f.ownColour} onChange={(ownColour) => setF({ ...f, ownColour })} />
              {f.ownColour ? (
                <Field label={t('colour')}>{(p) => <input {...p} type="color" value={f.brandColor} onChange={(e) => setF({ ...f, brandColor: e.target.value })} className="h-11 w-20 rounded-lg border border-line-strong bg-card p-1" />}</Field>
              ) : null}
            </div>
          </div>
        ) : null}
        {key === 'plan' ? (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              {plans.data
                ?.filter((p) => p.active && p.code !== 'demo')
                .map((p) => (
                  <button key={p.id} type="button" aria-pressed={planCode === p.code} onClick={() => setF({ ...f, planCode: p.code })} className={cn('press rounded-xl border-2 p-4 text-start', planCode === p.code ? 'border-brand bg-brand-soft' : 'border-line')}>
                    <span className="block font-bold">{p.name}</span>
                    <span className="text-muted">{priceText(tp, p, locale, COUNTRIES[f.place.country].currency)}</span>
                  </button>
                ))}
            </div>
            <TextField label={t('trialDays')} hint={t('trialHint')} type="number" min={0} max={90} value={f.trialDays} onChange={(e) => setF({ ...f, trialDays: Math.min(90, Math.max(0, Math.round(Number(e.target.value)))) })} className="max-w-40" />
          </div>
        ) : null}
        {key === 'branch' ? (
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField label={t('branchName')} value={f.branchName} maxLength={120} onChange={(e) => setF({ ...f, branchName: e.target.value, branchSlug: !f.branchSlug || f.branchSlug === slugify(f.branchName) ? slugify(e.target.value) : f.branchSlug })} />
              <TextField label={t('branchCode')} dir="ltr" value={f.branchSlug} onChange={(e) => setF({ ...f, branchSlug: slugify(e.target.value) })} />
              <TextField label={t('address')} value={f.address} maxLength={200} onChange={(e) => setF({ ...f, address: e.target.value })} />
              <TextField label={t('phone')} dir="ltr" value={f.phone} maxLength={40} onChange={(e) => setF({ ...f, phone: e.target.value })} />
            </div>
            <fieldset>
              <legend className="mb-2 font-semibold">{t('preset')}</legend>
              <div className="grid gap-3 sm:grid-cols-2">
                {(Object.keys(PRESETS) as PresetKey[]).map((k) => (
                  <button key={k} type="button" aria-pressed={f.preset === k} onClick={() => setF({ ...f, preset: k })} className={cn('press rounded-xl border-2 p-3 text-start', f.preset === k ? 'border-brand bg-brand-soft' : 'border-line')}>
                    <span className="block font-bold">{ts(`presets.${k}`)}</span>
                    <span className="text-sm text-muted">{ts(`presetHints.${k}`)}</span>
                  </button>
                ))}
              </div>
            </fieldset>
          </div>
        ) : null}
        {key === 'tables' ? (
          <div className="space-y-4">
            {f.areas.map((a, n) => {
              const set = (patch: Partial<typeof a>) => setF({ ...f, areas: f.areas.map((x, i) => (i === n ? { ...x, ...patch } : x)) });
              return (
                <div key={n} className="grid grid-cols-2 gap-3 rounded-xl bg-sunk p-4 sm:grid-cols-4">
                  <TextField className="col-span-2" label={t('areaEn')} value={a.nameEn} onChange={(e) => set({ nameEn: e.target.value })} />
                  <TextField className="col-span-2" label={t('areaUr')} dir="rtl" lang="ur" value={a.nameUr} onChange={(e) => set({ nameUr: e.target.value })} />
                  <TextField label={t('prefix')} value={a.prefix} maxLength={6} onChange={(e) => set({ prefix: e.target.value })} />
                  <TextField label={t('from')} type="number" min={0} value={a.from} onChange={(e) => set({ from: Math.max(0, Math.round(Number(e.target.value))) })} />
                  <TextField label={t('count')} type="number" min={1} max={60} value={a.count} onChange={(e) => set({ count: Math.min(60, Math.max(1, Math.round(Number(e.target.value)))) })} />
                  <span className="flex items-end gap-2">
                    <TextField className="flex-1" label={t('seats')} type="number" min={1} max={40} value={a.seats} onChange={(e) => set({ seats: Math.min(40, Math.max(1, Math.round(Number(e.target.value)))) })} />
                    {f.areas.length > 1 ? <IconButton label={`${tc('remove')}: ${a.nameEn}`} icon={X} onClick={() => setF({ ...f, areas: f.areas.filter((_, i) => i !== n) })} /> : null}
                  </span>
                </div>
              );
            })}
            <Button variant="secondary" icon={Plus} onClick={() => setF({ ...f, areas: [...f.areas, { nameEn: '', nameUr: '', prefix: '', from: 1, count: 6, seats: 4 }] })}>
              {t('addArea')}
            </Button>
          </div>
        ) : null}
        {key === 'owner' ? (
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField label={t('ownerName')} value={f.ownerName} maxLength={120} onChange={(e) => setF({ ...f, ownerName: e.target.value })} />
              <TextField label={t('ownerEmail')} type="email" dir="ltr" autoComplete="off" value={f.ownerEmail} onChange={(e) => setF({ ...f, ownerEmail: e.target.value })} />
              <TextField label={t('ownerPassword')} hint={t('passwordHint')} type="password" autoComplete="new-password" value={f.ownerPassword} onChange={(e) => setF({ ...f, ownerPassword: e.target.value })} />
            </div>
            <fieldset className="space-y-3">
              <legend className="font-semibold">{t('team')}</legend>
              {f.staff.map((s, n) => {
                const set = (patch: Partial<typeof s>) => setF({ ...f, staff: f.staff.map((x, i) => (i === n ? { ...x, ...patch } : x)) });
                return (
                  <div key={n} className="grid gap-3 rounded-xl bg-sunk p-4 sm:grid-cols-2">
                    <TextField label={t('personName')} value={s.displayName} onChange={(e) => set({ displayName: e.target.value })} />
                    <Field label={t('role')}>
                      {(p) => (
                        <Select {...p} value={s.roleKey} onChange={(e) => set({ roleKey: e.target.value as RoleKey })}>
                          {STAFF_ROLES.map((r) => (
                            <option key={r} value={r}>
                              {tc(`role.${r}`)}
                            </option>
                          ))}
                        </Select>
                      )}
                    </Field>
                    <TextField label={t('username')} dir="ltr" value={s.username} onChange={(e) => set({ username: e.target.value.toLowerCase().replace(/\s/g, '') })} />
                    <span className="flex items-end gap-2">
                      <TextField className="flex-1" label={t('ownerPassword')} type="password" autoComplete="new-password" value={s.password} onChange={(e) => set({ password: e.target.value })} />
                      <IconButton label={`${tc('remove')}: ${s.displayName}`} icon={X} onClick={() => setF({ ...f, staff: f.staff.filter((_, i) => i !== n) })} />
                    </span>
                  </div>
                );
              })}
              <Button variant="secondary" icon={Plus} onClick={() => setF({ ...f, staff: [...f.staff, { displayName: '', roleKey: 'waiter', username: '', password: '' }] })}>
                {t('addPerson')}
              </Button>
            </fieldset>
          </div>
        ) : null}
        {key === 'payments' ? (
          <div className="space-y-3">
            <p className="font-semibold">{t('methods')}</p>
            <Toggle label={tc('method.cash')} checked={f.cash} onChange={(cash) => setF({ ...f, cash })} />
            <Toggle label={tc('method.card_counter')} checked={f.card} onChange={(card) => setF({ ...f, card })} />
            <p className="text-sm text-muted">{t('qrLater')}</p>
          </div>
        ) : null}
        {key === 'menu' && made ? <MenuStep made={made} /> : null}
        {key === 'preview' && made ? <Preview made={made} /> : null}
        {key === 'live' && made ? <Live made={made} live={live} onLive={() => setLive(true)} /> : null}

        <div className="mt-6 flex justify-between gap-3">
          {step > 0 && !(made && step <= 6) ? (
            <Button variant="secondary" onClick={() => setStep(step - 1)}>
              {t('back')}
            </Button>
          ) : (
            <span />
          )}
          {key === 'payments' ? (
            <Button size="lg" busy={create.isPending} disabled={!ok.payments} onClick={submit}>
              {t('create')}
            </Button>
          ) : step < STEPS.length - 1 ? (
            <Button disabled={!ok[key]} onClick={() => setStep(step + 1)}>
              {t('next')}
            </Button>
          ) : null}
        </div>
      </Card>
    </>
  );
}

type Made = { orgId: string; branchId: string; orgSlug: string; branchSlug: string };

function MenuStep({ made }: { made: Made }) {
  const t = useTranslations('platform.wizard');
  const errText = useErrorText();
  const ids = { orgId: made.orgId, branchId: made.branchId };
  const template = usePlatformCommand('platform.menuTemplate');
  const support = usePlatformCommand('platform.support');
  const publish = usePlatformCommand('platform.publish', ['platform.branchSetup']);
  const setup = usePlatformQuery('platform.branchSetup', ids);
  const fail = (e: unknown) => toast(errText(e), 'error');
  // Editing inside the restaurant happens in an audited support session, like any later help.
  const openAs = async (path: string) => {
    const tab = window.open('', '_blank');
    try {
      await support.mutateAsync({ orgId: made.orgId, reason: 'Setting up a new restaurant' });
      if (tab) tab.location.href = path;
    } catch (e) {
      tab?.close();
      fail(e);
    }
  };
  return (
    <div className="space-y-4">
      <p className="text-muted">{t('menuHint')}</p>
      <div className="grid gap-3 sm:grid-cols-3">
        <button type="button" disabled={template.isPending || template.isSuccess} onClick={() => template.mutate(ids, { onSuccess: (r) => toast(t('templateDone', { n: r.items })), onError: fail })} className="press rounded-xl border-2 border-line p-4 text-start disabled:opacity-60">
          <span className="block font-bold">{t('template')}</span>
          <span className="text-sm text-muted">{t('templateHint')}</span>
        </button>
        <button type="button" onClick={() => void openAs(`/app/${made.orgSlug}/${made.branchSlug}/admin/import`)} className="press rounded-xl border-2 border-line p-4 text-start">
          <span className="block font-bold">{t('import')}</span>
          <span className="text-sm text-muted">{t('importHint')}</span>
        </button>
        <button type="button" onClick={() => void openAs(`/app/${made.orgSlug}/${made.branchSlug}/admin/menu`)} className="press rounded-xl border-2 border-line p-4 text-start">
          <span className="block font-bold">{t('editMenu')}</span>
          <span className="text-sm text-muted">{t('blankHint')}</span>
        </button>
      </div>
      <Button icon={Rocket} busy={publish.isPending} onClick={() => publish.mutate(ids, { onSuccess: () => toast(t('published')), onError: fail })}>
        {setup.data?.hasMenu ? t('published') : t('publish')}
      </Button>
    </div>
  );
}

function Preview({ made }: { made: Made }) {
  const t = useTranslations('platform.wizard');
  const q = usePlatformQuery('platform.branchSetup', { orgId: made.orgId, branchId: made.branchId });
  if (!q.data?.firstToken) return <p className="text-muted">{t('noTables')}</p>;
  const url = guestUrl(q.data.firstToken);
  return (
    <div className="flex flex-col items-center gap-4">
      <p className="text-muted">{t('previewHint')}</p>
      <QrImage text={url} alt="QR" className="size-56 rounded-2xl bg-white p-3" />
      <a href={url} target="_blank" rel="noopener" className="press inline-flex min-h-11 items-center gap-2 font-semibold text-brand-strong underline">
        <ExternalLink className="size-5" aria-hidden />
        {t('steps.preview')}
      </a>
    </div>
  );
}

function Live({ made, live, onLive }: { made: Made; live: boolean; onLive: () => void }) {
  const t = useTranslations('platform.wizard');
  const errText = useErrorText();
  const go = usePlatformCommand('platform.goLive', ['platform.orgs']);
  return (
    <div className="flex flex-col items-center gap-4 py-4 text-center">
      {live ? (
        <>
          <Check className="size-12 text-s-ready" aria-hidden />
          <p className="text-xl font-bold">{t('isLive')}</p>
          <a href={`/platform/restaurants/${made.orgId}`} className="press inline-flex min-h-11 items-center rounded-xl bg-brand px-5 font-semibold text-on-brand">
            {t('openRestaurant')}
          </a>
        </>
      ) : (
        <>
          <p className="text-muted">{t('liveHint')}</p>
          <Button size="lg" variant="ready" icon={Rocket} busy={go.isPending} onClick={() => go.mutate({ orgId: made.orgId, branchId: made.branchId }, { onSuccess: onLive, onError: (e) => toast(errText(e), 'error') })}>
            {t('goLive')}
          </Button>
        </>
      )}
    </div>
  );
}
