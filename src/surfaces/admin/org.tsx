'use client';

import {
  Building2,
  ClipboardList,
  CreditCard,
  LayoutDashboard,
  Menu as MenuIcon,
  Palette,
  Plus,
  Puzzle,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import Link from 'next/link';
import { useState } from 'react';

import { LanguageToggle } from '@/components/language';
import {
  Button,
  Card,
  cn,
  EmptyState,
  ErrorNote,
  Field,
  Input,
  Modal,
  PageHeader,
  Pill,
  Section,
  Select,
  SkeletonList,
  Table,
  Td,
  TextField,
  Toggle,
  type Tone,
} from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useErrorText, useStaffApi, useStaffCommand, useStaffQuery, type Json } from '@/core/client/api';
import type { StaffOutput } from '@/core/client/types';
import { FLAG_KEYS } from '@/core/flags/keys';
import { formatDate, formatDateTime } from '@/core/i18n/dates';
import { formatPaisa } from '@/core/money';
import { addDays } from '@/core/time';
import { PRESETS, type PresetKey } from '@/modules/config/client';
import { useLogout } from '../staff/logout';
import type { OrgSection } from './sections';
import { UploadButton } from './upload';

type Org = Json<StaffOutput<'org.get'>>;
const NAV: { key: OrgSection; icon: LucideIcon; need: string }[] = [
  { key: 'overview', icon: LayoutDashboard, need: 'analytics.view' },
  { key: 'branches', icon: Building2, need: 'org.branches.manage' },
  { key: 'branding', icon: Palette, need: 'org.settings.edit' },
  { key: 'modules', icon: Puzzle, need: 'org.settings.edit' },
  { key: 'subscription', icon: CreditCard, need: 'org.subscription.view' },
  { key: 'audit', icon: ClipboardList, need: 'audit.view' },
];

export function OrgScreen({ section }: { section: OrgSection }) {
  const t = useTranslations('admin.org');
  const onLogout = useLogout();
  const ts = useTranslations('staff');
  const ta = useTranslations('admin');
  const errText = useErrorText();
  const api = useStaffApi();
  const me = useStaffQuery('me.org', undefined, { staleTime: 60_000 });
  const org = useStaffQuery('org.get');
  const [open, setOpen] = useState(false);
  if (me.isPending || org.isPending) return <SkeletonList className="m-6" />;
  if (!me.data || !org.data)
    return (
      <ErrorNote
        className="m-6"
        message={errText(me.error ?? org.error)}
        onRetry={() => void Promise.all([me.refetch(), org.refetch()])}
      />
    );
  const perms = new Set(me.data.permissions);
  const links = NAV.filter((n) => perms.has(n.need));
  const ok = links.some((l) => l.key === section);
  const first = me.data.branches[0];
  return (
    <div className="min-h-dvh bg-paper text-ink">
      {me.data.support ? (
        <div className="bg-s-hold px-4 py-1.5 text-center text-sm font-semibold text-white">{ts('support')}</div>
      ) : null}
      {me.data.org.status === 'suspended' ? (
        <div className="bg-s-alert px-4 py-1.5 text-center text-sm font-semibold text-white">{ts('suspended')}</div>
      ) : null}
      <header className="sticky top-0 z-30 border-b border-line bg-card">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-3 px-4 py-2">
          {org.data.org.logoUrl ? (
            <img src={org.data.org.logoUrl} alt="" className="size-10 rounded-xl object-cover" />
          ) : null}
          <div className="min-w-0 flex-1">
            <p className="truncate leading-tight font-bold">{org.data.org.name}</p>
            <p className="truncate text-sm text-muted">{me.data.actor.name}</p>
          </div>
          {first ? (
            <Link
              href={`/app/${api.org}/${first.slug}/floor`}
              className="press hidden min-h-11 items-center rounded-xl border border-line-strong px-4 font-semibold sm:flex"
            >
              {t('open')}: {first.name}
            </Link>
          ) : null}
          <button
            type="button"
            className="press grid size-11 place-items-center rounded-xl hover:bg-sunk"
            aria-expanded={open}
            aria-label={ts('menu')}
            onClick={() => setOpen(!open)}
          >
            {open ? <X className="size-5" aria-hidden /> : <MenuIcon className="size-5" aria-hidden />}
          </button>
        </div>
        {open ? (
          <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-2 border-t border-line px-4 py-3">
            {me.data.branches.map((b) => (
              <Link
                key={b.id}
                href={`/app/${api.org}/${b.slug}/floor`}
                className="press flex min-h-11 items-center rounded-xl border border-line px-4 font-semibold"
              >
                {b.name}
              </Link>
            ))}
            <span className="ms-auto flex gap-2">
              <LanguageToggle />
              <Button variant="secondary" onClick={onLogout}>
                {ts('logout')}
              </Button>
            </span>
          </div>
        ) : null}
      </header>
      <div className="mx-auto max-w-7xl gap-6 p-4 lg:grid lg:grid-cols-[13rem_1fr]">
        <nav
          aria-label={ta('sections')}
          className="-mx-4 mb-4 flex gap-1 overflow-x-auto px-4 lg:m-0 lg:flex-col lg:p-0"
        >
          {links.map((l) => (
            <Link
              key={l.key}
              href={`/app/${api.org}/admin/${l.key}`}
              aria-current={l.key === section ? 'page' : undefined}
              className={cn(
                'press flex min-h-11 shrink-0 items-center gap-2.5 rounded-xl px-3 font-semibold',
                l.key === section ? 'bg-brand-soft text-brand-strong' : 'text-muted hover:bg-sunk hover:text-ink',
              )}
            >
              <l.icon className="size-5 shrink-0" aria-hidden />
              {t(`nav.${l.key}`)}
            </Link>
          ))}
        </nav>
        <div className="min-w-0 pb-16">
          {!ok ? <EmptyState title={ta('noAccess')} /> : null}
          {ok && section === 'overview' ? <Overview /> : null}
          {ok && section === 'branches' ? <Branches org={org.data} /> : null}
          {ok && section === 'branding' ? <Branding key={org.dataUpdatedAt} org={org.data} /> : null}
          {ok && section === 'modules' ? <Modules org={org.data} /> : null}
          {ok && section === 'subscription' ? <Subscription /> : null}
          {ok && section === 'audit' ? <Audit /> : null}
        </div>
      </div>
    </div>
  );
}

function Overview() {
  const t = useTranslations('admin.org');
  const ta = useTranslations('analytics');
  const locale = useLocale();
  const api = useStaffApi();
  const errText = useErrorText();
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date());
  const q = useStaffQuery('reports.branches', { from: addDays(today, -29), to: today });
  if (q.isPending) return <SkeletonList />;
  if (!q.data) return <ErrorNote message={errText(q.error)} onRetry={() => void q.refetch()} />;
  return (
    <>
      <PageHeader title={t('compare')} hint={`${t('period')}. ${t('compareHint')}`} />
      <Card className="p-2">
        <Table head={[ta('branch'), ta('sales'), ta('orders'), ta('qr'), ta('aov'), ta('cancelled'), '']}>
          {q.data.map((b) => (
            <tr key={b.slug}>
              <Td className="text-base font-bold">{b.name}</Td>
              <Td className="tnum">{formatPaisa(b.grossPaisa, locale)}</Td>
              <Td className="tnum">{b.orders.toLocaleString('en')}</Td>
              <Td className="tnum">{b.orders ? `${Math.round((b.qrOrders / b.orders) * 100)}%` : '—'}</Td>
              <Td className="tnum">
                {b.aovPaisa === null ? ta('notEnough') : formatPaisa(Math.round(b.aovPaisa / 100) * 100, locale)}
              </Td>
              <Td className="tnum">{b.cancellations}</Td>
              <Td>
                <Link href={`/app/${api.org}/${b.slug}/reports`} className="font-semibold text-brand-strong underline">
                  {ta('title')}
                </Link>
              </Td>
            </tr>
          ))}
        </Table>
      </Card>
    </>
  );
}

const BRANCH_TONE: Record<string, Tone> = { active: 'ready', paused: 'prep', closed: 'done' };

function Branches({ org }: { org: Org }) {
  const t = useTranslations('admin.org');
  const tc = useTranslations('common');
  const api = useStaffApi();
  const errText = useErrorText();
  const [adding, setAdding] = useState(false);
  const [edit, setEdit] = useState<Org['branches'][number] | null>(null);
  const update = useStaffCommand('branch.update', { invalidate: ['org.get', 'me.org'] });
  const multi = org.planFlags['branches.multi'];
  return (
    <>
      <PageHeader title={t('nav.branches')} hint={t('branchLimit', { n: org.limits.branches })}>
        {multi && org.branches.length < org.limits.branches ? (
          <Button icon={Plus} onClick={() => setAdding(true)}>
            {t('addBranch')}
          </Button>
        ) : null}
      </PageHeader>
      <div className="grid gap-3 md:grid-cols-2">
        {org.branches.map((b) => (
          <Card key={b.id} className="p-4">
            <p className="flex items-center justify-between gap-2 text-lg font-bold">
              {b.name}
              <Pill tone={BRANCH_TONE[b.status]}>{t(`status.${b.status}`)}</Pill>
            </p>
            <p className="text-sm text-muted">{b.address}</p>
            {b.hasMenu ? null : <p className="text-sm font-semibold text-s-prep">{t('noMenu')}</p>}
            <div className="mt-3 flex flex-wrap gap-2">
              <Link
                href={`/app/${api.org}/${b.slug}/admin/menu`}
                className="press flex min-h-11 items-center rounded-xl bg-brand px-4 font-semibold text-on-brand"
              >
                {t('open')}
              </Link>
              <Button variant="secondary" onClick={() => setEdit(b)}>
                {tc('edit')}
              </Button>
            </div>
          </Card>
        ))}
      </div>
      {adding ? <AddBranch onClose={() => setAdding(false)} /> : null}
      {edit ? (
        <EditBranch
          branch={edit}
          busy={update.isPending}
          onClose={() => setEdit(null)}
          onSave={(patch) =>
            update.mutate(
              { id: edit.id, ...patch },
              { onSuccess: () => setEdit(null), onError: (e) => toast(errText(e), 'error') },
            )
          }
        />
      ) : null}
    </>
  );
}

function AddBranch({ onClose }: { onClose: () => void }) {
  const t = useTranslations('admin.org');
  const ts = useTranslations('admin.settings');
  const tc = useTranslations('common');
  const errText = useErrorText();
  const [f, setF] = useState({ name: '', slug: '', address: '', phone: '', preset: 'cafe_simple' as PresetKey });
  const create = useStaffCommand('branch.create', { invalidate: ['org.get', 'me.org'] });
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={t('addBranch')}
      footer={
        <Button
          busy={create.isPending}
          disabled={!f.name.trim() || f.slug.length < 3}
          onClick={() =>
            create.mutate(
              {
                name: f.name.trim(),
                slug: f.slug,
                address: f.address.trim() || null,
                phone: f.phone.trim() || null,
                preset: f.preset,
              },
              { onSuccess: onClose, onError: (e) => toast(errText(e), 'error') },
            )
          }
        >
          {tc('add')}
        </Button>
      }
    >
      <div className="space-y-4">
        <TextField
          label={t('branchName')}
          value={f.name}
          maxLength={120}
          onChange={(e) =>
            setF({
              ...f,
              name: e.target.value,
              slug: f.slug && f.slug !== slugify(f.name) ? f.slug : slugify(e.target.value),
            })
          }
        />
        <TextField
          label={t('branchCode')}
          hint={t('branchCodeHint')}
          dir="ltr"
          value={f.slug}
          maxLength={40}
          onChange={(e) => setF({ ...f, slug: slugify(e.target.value) })}
        />
        <TextField
          label={t('address')}
          value={f.address}
          maxLength={200}
          onChange={(e) => setF({ ...f, address: e.target.value })}
        />
        <TextField
          label={t('phone')}
          dir="ltr"
          value={f.phone}
          maxLength={40}
          onChange={(e) => setF({ ...f, phone: e.target.value })}
        />
        <Field label={t('startWith')}>
          {(p) => (
            <Select {...p} value={f.preset} onChange={(e) => setF({ ...f, preset: e.target.value as PresetKey })}>
              {(Object.keys(PRESETS) as PresetKey[]).map((k) => (
                <option key={k} value={k}>
                  {ts(`presets.${k}`)}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>
    </Modal>
  );
}
const slugify = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-/, '')
    .slice(0, 40);

function EditBranch({
  branch,
  busy,
  onClose,
  onSave,
}: {
  branch: Org['branches'][number];
  busy: boolean;
  onClose: () => void;
  onSave: (p: {
    name: string;
    address: string | null;
    phone: string | null;
    status: 'active' | 'paused' | 'closed';
  }) => void;
}) {
  const t = useTranslations('admin.org');
  const tc = useTranslations('common');
  const [f, setF] = useState({
    name: branch.name,
    address: branch.address ?? '',
    phone: branch.phone ?? '',
    status: branch.status,
  });
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={branch.name}
      footer={
        <Button
          busy={busy}
          disabled={!f.name.trim()}
          onClick={() =>
            onSave({
              name: f.name.trim(),
              address: f.address.trim() || null,
              phone: f.phone.trim() || null,
              status: f.status as 'active',
            })
          }
        >
          {tc('save')}
        </Button>
      }
    >
      <div className="space-y-4">
        <TextField label={t('branchName')} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        <TextField label={t('address')} value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} />
        <TextField
          label={t('phone')}
          dir="ltr"
          value={f.phone}
          onChange={(e) => setF({ ...f, phone: e.target.value })}
        />
        <Field label={t('nav.branches')}>
          {(p) => (
            <Select {...p} value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as typeof f.status })}>
              {(['active', 'paused', 'closed'] as const).map((s) => (
                <option key={s} value={s}>
                  {t(`status.${s}`)}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>
    </Modal>
  );
}

function Branding({ org }: { org: Org }) {
  const t = useTranslations('admin.org');
  const tc = useTranslations('common');
  const errText = useErrorText();
  const [f, setF] = useState({
    name: org.org.name,
    brandColor: org.org.brandColor ?? '#0b6e6e',
    defaultLocale: org.org.defaultLocale as 'en' | 'ur',
  });
  const [raw, setRaw] = useState<string | null>(null);
  const save = useStaffCommand('org.branding', { invalidate: ['org.get', 'me.org'] });
  return (
    <>
      <PageHeader title={t('nav.branding')} />
      <Section title={t('nav.branding')}>
        <div className="max-w-lg space-y-4">
          <TextField
            label={t('name')}
            value={f.name}
            maxLength={120}
            onChange={(e) => setF({ ...f, name: e.target.value })}
          />
          <Field label={t('colour')} hint={t('colourHint')}>
            {(p) => (
              <span className="flex items-center gap-3">
                <input
                  {...p}
                  type="color"
                  value={f.brandColor}
                  onChange={(e) => setF({ ...f, brandColor: e.target.value })}
                  className="h-11 w-16 cursor-pointer rounded-lg border border-line-strong bg-card p-1"
                />
                <Input
                  aria-label={t('colour')}
                  value={f.brandColor}
                  maxLength={7}
                  dir="ltr"
                  className="max-w-32"
                  onChange={(e) => setF({ ...f, brandColor: e.target.value })}
                />
              </span>
            )}
          </Field>
          <div>
            <p className="mb-1 font-semibold">{t('logo')}</p>
            <span className="flex items-center gap-3">
              {org.org.logoUrl ? (
                <img src={org.org.logoUrl} alt="" className="size-16 rounded-xl object-cover" />
              ) : null}
              <UploadButton purpose="logo" label={raw ? tc('done') : tc('upload')} onUploaded={([p]) => setRaw(p)} />
            </span>
          </div>
          <Field label={t('defaultLanguage')}>
            {(p) => (
              <Select
                {...p}
                value={f.defaultLocale}
                onChange={(e) => setF({ ...f, defaultLocale: e.target.value as 'en' | 'ur' })}
              >
                <option value="en">{tc('english')}</option>
                <option value="ur">{tc('urdu')}</option>
              </Select>
            )}
          </Field>
          <Button
            busy={save.isPending}
            disabled={!f.name.trim() || !/^#[0-9a-fA-F]{6}$/.test(f.brandColor)}
            onClick={() =>
              save.mutate(
                { ...f, name: f.name.trim(), rawLogoPath: raw },
                { onSuccess: () => toast(tc('saved')), onError: (e) => toast(errText(e), 'error') },
              )
            }
          >
            {tc('save')}
          </Button>
        </div>
      </Section>
    </>
  );
}

function Modules({ org }: { org: Org }) {
  const t = useTranslations('admin.org');
  const errText = useErrorText();
  const save = useStaffCommand('org.modules', { invalidate: ['org.get', 'me.branch'] });
  const plan = org.planFlags as Record<string, boolean>;
  const modules = org.modules as Record<string, boolean>;
  return (
    <>
      <PageHeader title={t('modules')} hint={t('modulesHint')} />
      <Card className="divide-y divide-line px-4">
        {FLAG_KEYS.map((k) => (
          <Toggle
            key={k}
            label={t(`flag.${k.replaceAll('.', '_')}` as never)}
            hint={plan[k] ? undefined : t('notInPlan')}
            checked={Boolean(plan[k]) && modules[k] !== false}
            disabled={!plan[k] || save.isPending}
            onChange={(v) =>
              save.mutate({ modules: { ...modules, [k]: v } }, { onError: (e) => toast(errText(e), 'error') })
            }
          />
        ))}
      </Card>
    </>
  );
}

function Subscription() {
  const t = useTranslations('admin.org');
  const locale = useLocale();
  const errText = useErrorText();
  const q = useStaffQuery('org.subscription');
  if (q.isPending) return <SkeletonList />;
  if (q.isError) return <ErrorNote message={errText(q.error)} onRetry={() => void q.refetch()} />;
  if (!q.data) return <EmptyState icon={CreditCard} title={t('noPlan')} />;
  const d = q.data;
  const date = (s: string | null) => (s ? formatDate(s, locale) : '—');
  return (
    <>
      <PageHeader title={t('plan')} />
      <div className="grid gap-5 lg:grid-cols-2">
        <Section
          title={d.plan}
          action={<Pill tone={d.status === 'active' ? 'ready' : 'prep'}>{t(`planStatus.${d.status}` as never)}</Pill>}
        >
          <dl className="space-y-1.5">
            {(
              [
                [t('fee'), formatPaisa(d.monthlyFeePaisa, locale)],
                [t('setup'), formatPaisa(d.setupFeePaisa, locale)],
                [t('periodEnd'), date(d.currentPeriodEnd)],
              ] as const
            ).map(([k, v]) => (
              <div key={k} className="flex justify-between gap-3">
                <dt className="text-muted">{k}</dt>
                <dd className="font-semibold tnum">{v}</dd>
              </div>
            ))}
          </dl>
        </Section>
        <Section title={t('payments')}>
          <ul className="divide-y divide-line">
            {d.payments.map((p, i) => (
              <li key={i} className="flex justify-between gap-3 py-1.5">
                <span>
                  {t(`paymentKind.${p.kind}`)} <span className="text-sm text-muted">{date(p.receivedAt)}</span>
                </span>
                <span className="tnum">{formatPaisa(p.amountPaisa, locale)}</span>
              </li>
            ))}
          </ul>
        </Section>
      </div>
    </>
  );
}

function Audit() {
  const t = useTranslations('admin.org');
  const locale = useLocale();
  const tc = useTranslations('common');
  const errText = useErrorText();
  const [text, setText] = useState('');
  const [before, setBefore] = useState<string | undefined>();
  const q = useStaffQuery('audit.list', { text: text.trim() || undefined, before }, { placeholderData: (p) => p });
  return (
    <>
      <PageHeader title={t('audit')} hint={t('auditHint')} />
      <TextField
        label={t('auditSearch')}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setBefore(undefined);
        }}
        className="mb-4 max-w-md"
      />
      {q.isError ? <ErrorNote message={errText(q.error)} onRetry={() => void q.refetch()} /> : null}
      {q.isPending ? <SkeletonList /> : null}
      {q.data?.length === 0 ? <EmptyState icon={ClipboardList} title={t('auditEmpty')} /> : null}
      {q.data?.length ? (
        <Card className="p-2">
          <Table head={[t('auditWhen'), t('auditWho'), t('auditWhat'), t('auditWhy')]}>
            {q.data.map((a) => (
              <tr key={a.id}>
                <Td className="whitespace-nowrap tnum">{formatDateTime(a.at, locale)}</Td>
                <Td>
                  {a.actor ?? a.actorType}
                  {a.support ? <span className="ms-1 text-sm text-s-hold">{tc('role.support')}</span> : null}
                </Td>
                <Td>
                  <code className="rounded bg-sunk px-1.5 py-0.5 text-xs" dir="ltr">
                    {a.action}
                  </code>
                </Td>
                <Td>{a.reason ?? ''}</Td>
              </tr>
            ))}
          </Table>
          {q.data.length >= 50 ? (
            <div className="p-3 text-center">
              <Button variant="secondary" onClick={() => setBefore(q.data.at(-1)!.at)}>
                {t('auditMore')}
              </Button>
            </div>
          ) : null}
        </Card>
      ) : null}
    </>
  );
}
