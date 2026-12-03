'use client';

import { KeyRound, Pencil, Plus, ShieldCheck, ShieldOff, UserCheck, UserX } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { Button, Card, cn, ConfirmDialog, ErrorNote, Field, IconButton, Modal, PageHeader, Pill, Segmented, Select, SkeletonList, TextField, Toggle } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useErrorText, useStaffApi, useStaffCommand, useStaffQuery, type Json } from '@/core/client/api';
import type { StaffOutput } from '@/core/client/types';
import { ROLE_KEYS, type RoleKey } from '@/core/auth/permissions';

type Person = Json<StaffOutput<'staff.list'>>[number];
const CHANGED = ['staff.list' as const];
const BRANCH_ROLES: RoleKey[] = ['cashier', 'waiter', 'kitchen', 'kitchen_device'] as RoleKey[];

export function TeamAdmin() {
  const t = useTranslations('admin.team');
  const tc = useTranslations('common');
  const errText = useErrorText();
  const q = useStaffQuery('staff.list');
  const me = useStaffQuery('me.branch', undefined, { staleTime: 60_000 });
  const org = useStaffQuery('me.org', undefined, { staleTime: 300_000 });
  const [adding, setAdding] = useState(false);
  const [edit, setEdit] = useState<Person | null>(null);
  const [password, setPassword] = useState<Person | null>(null);
  const [off, setOff] = useState<Person | null>(null);
  const [twoStep, setTwoStep] = useState<Person | null>(null);
  const active = useStaffCommand('staff.active', { invalidate: CHANGED });
  const resetTwoStep = useStaffCommand('staff.resetTwoStep', { invalidate: CHANGED });
  if (q.isPending) return <SkeletonList />;
  if (!q.data) return <ErrorNote message={errText(q.error)} onRetry={() => void q.refetch()} />;
  const manager = me.data?.actor.role === 'branch_manager';
  return (
    <>
      <PageHeader title={t('title')} hint={t('hint')}>
        <Button icon={Plus} onClick={() => setAdding(true)}>
          {t('add')}
        </Button>
      </PageHeader>
      <Card className="divide-y divide-line">
        {q.data.map((p) => {
          const on = p.status === 'active';
          return (
            <div key={p.membershipId} className={cn('flex flex-wrap items-center gap-3 p-3', !on && 'opacity-60')}>
              <div className="min-w-40 flex-1">
                <p className="font-semibold">{p.name}</p>
                <p className="text-sm text-muted">
                  {tc(`role.${p.roleKey}`)}
                  {p.username ? <span dir="ltr"> · {p.username}</span> : null}
                  <> · {p.branchId === null ? t('everywhere') : (org.data?.branches.find((b) => b.id === p.branchId)?.name ?? '')}</>
                </p>
              </div>
              {on ? null : <Pill tone="done">{t('inactive')}</Pill>}
              {p.hasPin ? <span className="text-sm text-muted">{t('pinSet')}</span> : null}
              {p.twoStep ? (
                <Pill tone="ready" icon={ShieldCheck}>
                  {t('twoStepOn')}
                </Pill>
              ) : null}
              <span className="flex">
                <IconButton label={`${t('edit')}: ${p.name}`} icon={Pencil} onClick={() => setEdit(p)} />
                <IconButton label={`${t('resetPassword')}: ${p.name}`} icon={KeyRound} onClick={() => setPassword(p)} />
                {p.twoStep ? <IconButton label={`${t('twoStepReset')}: ${p.name}`} icon={ShieldOff} onClick={() => setTwoStep(p)} /> : null}
                {on ? <IconButton label={`${t('deactivate')}: ${p.name}`} icon={UserX} onClick={() => setOff(p)} /> : <IconButton label={`${t('activate')}: ${p.name}`} icon={UserCheck} onClick={() => active.mutate({ membershipId: p.membershipId, active: true }, { onError: (e) => toast(errText(e), 'error') })} />}
              </span>
            </div>
          );
        })}
      </Card>
      {adding ? <AddPerson manager={manager} onClose={() => setAdding(false)} /> : null}
      {edit ? <EditPerson person={edit} manager={manager} onClose={() => setEdit(null)} /> : null}
      {password ? <NewPassword person={password} onClose={() => setPassword(null)} /> : null}
      <ConfirmDialog
        open={twoStep !== null}
        onOpenChange={(o) => !o && setTwoStep(null)}
        title={`${t('twoStepReset')}: ${twoStep?.name ?? ''}`}
        body={t('twoStepResetBody')}
        confirmLabel={t('twoStepReset')}
        danger
        busy={resetTwoStep.isPending}
        onConfirm={() => {
          if (twoStep)
            resetTwoStep.mutate(
              { membershipId: twoStep.membershipId },
              { onSuccess: () => (toast(t('twoStepResetDone')), setTwoStep(null)), onError: (e) => toast(errText(e), 'error') },
            );
        }}
      />
      <ConfirmDialog
        open={off !== null}
        onOpenChange={(o) => !o && setOff(null)}
        title={`${t('deactivate')}: ${off?.name ?? ''}`}
        body={t('deactivateBody')}
        confirmLabel={t('deactivate')}
        danger
        busy={active.isPending}
        onConfirm={async () => {
          await active.mutateAsync({ membershipId: off!.membershipId, active: false }).catch((e) => toast(errText(e), 'error'));
          setOff(null);
        }}
      />
    </>
  );
}

function RoleSelect({ value, onChange, manager }: { value: string; onChange: (r: RoleKey) => void; manager: boolean }) {
  const t = useTranslations('admin.team');
  const tc = useTranslations('common');
  // A branch manager may manage only the roles below their own; the server checks this too.
  const roles = manager ? BRANCH_ROLES : ROLE_KEYS;
  return (
    <Field label={t('role')}>
      {(p) => (
        <Select {...p} value={value} onChange={(e) => onChange(e.target.value as RoleKey)}>
          {roles.map((r) => (
            <option key={r} value={r}>
              {tc(`role.${r}`)}
            </option>
          ))}
        </Select>
      )}
    </Field>
  );
}

function AddPerson({ manager, onClose }: { manager: boolean; onClose: () => void }) {
  const t = useTranslations('admin.team');
  const tc = useTranslations('common');
  const api = useStaffApi();
  const errText = useErrorText();
  const [f, setF] = useState({ displayName: '', roleKey: 'waiter' as RoleKey, by: 'username' as 'username' | 'email', username: '', email: '', password: '', pin: '', allBranches: false });
  const create = useStaffCommand('staff.create', { invalidate: CHANGED });
  const ok = f.displayName.trim() && f.password.length >= 8 && (f.by === 'username' ? f.username.trim().length >= 2 : f.email.includes('@')) && (!f.pin || /^\d{4,6}$/.test(f.pin));
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={t('add')}
      footer={
        <Button
          busy={create.isPending}
          disabled={!ok}
          onClick={() =>
            create.mutate(
              { displayName: f.displayName.trim(), roleKey: f.roleKey, allBranches: f.allBranches, username: f.by === 'username' ? f.username.trim().toLowerCase() : null, email: f.by === 'email' ? f.email.trim() : null, password: f.password, pin: f.pin || null },
              {
                onSuccess: () => {
                  toast(t('created', { code: api.org }));
                  onClose();
                },
                onError: (e) => toast(errText(e), 'error'),
              },
            )
          }
        >
          {tc('add')}
        </Button>
      }
    >
      <div className="space-y-4">
        <TextField label={t('name')} value={f.displayName} maxLength={120} onChange={(e) => setF({ ...f, displayName: e.target.value })} />
        <RoleSelect value={f.roleKey} manager={manager} onChange={(roleKey) => setF({ ...f, roleKey })} />
        <Segmented
          label={t('loginBy')}
          value={f.by}
          onChange={(by) => setF({ ...f, by })}
          options={[
            { value: 'username', label: t('byUsername') },
            { value: 'email', label: t('byEmail') },
          ]}
        />
        {f.by === 'username' ? <TextField label={t('username')} dir="ltr" autoCapitalize="none" value={f.username} maxLength={32} onChange={(e) => setF({ ...f, username: e.target.value })} /> : <TextField label={t('email')} type="email" dir="ltr" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />}
        <TextField label={t('password')} hint={t('passwordHint')} type="password" autoComplete="new-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
        <TextField label={t('pin')} hint={t('pinHint')} inputMode="numeric" type="password" autoComplete="new-password" value={f.pin} onChange={(e) => setF({ ...f, pin: e.target.value.replace(/\D/g, '').slice(0, 6) })} />
        {manager ? null : <Toggle label={t('allBranches')} checked={f.allBranches} onChange={(allBranches) => setF({ ...f, allBranches })} />}
      </div>
    </Modal>
  );
}

function EditPerson({ person, manager, onClose }: { person: Person; manager: boolean; onClose: () => void }) {
  const t = useTranslations('admin.team');
  const tc = useTranslations('common');
  const errText = useErrorText();
  const [name, setName] = useState(person.name ?? '');
  const [role, setRole] = useState(person.roleKey);
  const update = useStaffCommand('staff.update', { invalidate: CHANGED });
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={t('edit')}
      footer={
        <Button busy={update.isPending} disabled={!name.trim()} onClick={() => update.mutate({ membershipId: person.membershipId, displayName: name.trim(), roleKey: role !== person.roleKey ? (role as RoleKey) : undefined }, { onSuccess: onClose, onError: (e) => toast(errText(e), 'error') })}>
          {tc('save')}
        </Button>
      }
    >
      <div className="space-y-4">
        <TextField label={t('name')} value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />
        <RoleSelect value={role} manager={manager} onChange={setRole} />
      </div>
    </Modal>
  );
}

function NewPassword({ person, onClose }: { person: Person; onClose: () => void }) {
  const t = useTranslations('admin.team');
  const tc = useTranslations('common');
  const errText = useErrorText();
  const [v, setV] = useState('');
  const save = useStaffCommand('staff.password', { invalidate: CHANGED });
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={`${t('resetPassword')}: ${person.name}`}
      footer={
        <Button
          busy={save.isPending}
          disabled={v.length < 8}
          onClick={() =>
            save.mutate(
              { membershipId: person.membershipId, password: v },
              {
                onSuccess: () => {
                  toast(tc('saved'));
                  onClose();
                },
                onError: (e) => toast(errText(e), 'error'),
              },
            )
          }
        >
          {tc('save')}
        </Button>
      }
    >
      <TextField label={t('password')} hint={t('passwordHint')} type="password" autoComplete="new-password" value={v} onChange={(e) => setV(e.target.value)} />
    </Modal>
  );
}
