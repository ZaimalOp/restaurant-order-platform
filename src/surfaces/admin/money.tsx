'use client';

import { Info } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { Button, ErrorNote, Field, Input, PageHeader, Section, Select, SkeletonList, TextField, Toggle } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useErrorText, useStaffCommand, type Json } from '@/core/client/api';
import type { StaffOutput } from '@/core/client/types';
import { METHOD_TYPES, type MethodType } from '@/modules/config/client';
import { useSettings } from './settings';
import { UploadButton } from './upload';

type Settings = Json<StaffOutput<'settings.get'>>;
const CHANGED = ['settings.get' as const];
const pct = (bps: number | undefined) => (bps === undefined ? '' : String(bps / 100));
const bps = (text: string) => Math.round(Number(text || 0) * 100);

function Percent({ label, hint, value, onChange }: { label: string; hint?: string; value: string; onChange: (v: string) => void }) {
  return (
    <Field label={label} hint={hint}>
      {(p) => <Input {...p} inputMode="decimal" className="max-w-32 tnum" value={value} onChange={(e) => onChange(e.target.value.replace(/[^\d.]/g, ''))} />}
    </Field>
  );
}

export function TaxAdmin() {
  const t = useTranslations('admin.taxes');
  const errText = useErrorText();
  const q = useSettings();
  if (q.isPending) return <SkeletonList />;
  if (!q.data) return <ErrorNote message={errText(q.error)} onRetry={() => void q.refetch()} />;
  return (
    <>
      <PageHeader title={t('title')} />
      <p className="mb-5 flex items-start gap-3 rounded-xl bg-s-prep-soft px-4 py-3 font-semibold text-s-prep">
        <Info className="mt-0.5 size-5 shrink-0" aria-hidden />
        {t('advice')}
      </p>
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <ServiceCharge key={`s${q.data.version}`} settings={q.data} />
        <Tax key={`t${q.data.version}`} settings={q.data} />
      </div>
    </>
  );
}

function ServiceCharge({ settings }: { settings: Settings }) {
  const t = useTranslations('admin.taxes');
  const tc = useTranslations('common');
  const errText = useErrorText();
  const [f, setF] = useState(settings.config.billing.serviceCharge);
  const [rate, setRate] = useState(pct(f.rateBps));
  const save = useStaffCommand('settings.save', { invalidate: CHANGED });
  return (
    <Section title={t('service')}>
      <div className="space-y-4">
        <Toggle label={t('serviceOn')} checked={f.enabled} onChange={(enabled) => setF({ ...f, enabled })} />
        {f.enabled ? (
          <>
            <Percent label={t('rate')} value={rate} onChange={setRate} />
            <TextField label={t('labelEn')} value={f.labelEn} maxLength={60} onChange={(e) => setF({ ...f, labelEn: e.target.value })} />
            <TextField label={t('labelUr')} dir="rtl" lang="ur" value={f.labelUr} maxLength={60} onChange={(e) => setF({ ...f, labelUr: e.target.value })} />
          </>
        ) : null}
        <Button busy={save.isPending} onClick={() => save.mutate({ section: 'billing', value: { ...settings.config.billing, serviceCharge: { ...f, rateBps: bps(rate) } } }, { onSuccess: () => toast(tc('saved')), onError: (e) => toast(errText(e), 'error') })}>
          {tc('save')}
        </Button>
      </div>
    </Section>
  );
}

function Tax({ settings }: { settings: Settings }) {
  const t = useTranslations('admin.taxes');
  const tc = useTranslations('common');
  const errText = useErrorText();
  const current = settings.taxProfiles.find((p) => p.id === settings.config.billing.taxProfileId);
  const [name, setName] = useState(current?.name ?? 'Sales tax');
  const [rates, setRates] = useState<Record<string, string>>({ default: pct(current?.rules.ratesBps.default ?? 0), ...Object.fromEntries(METHOD_TYPES.map((m) => [m, pct(current?.rules.ratesBps[m])])) });
  const [inclusive, setInclusive] = useState(current?.rules.inclusive ?? true);
  const [base, setBase] = useState(current?.rules.baseIncludesServiceCharge ?? false);
  const save = useStaffCommand('tax.save', { invalidate: CHANGED });
  return (
    <Section title={t('tax')} hint={current ? undefined : t('none')}>
      <div className="space-y-4">
        <TextField label={t('name')} value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />
        <Percent label={t('defaultRate')} value={rates.default} onChange={(v) => setRates({ ...rates, default: v })} />
        <fieldset>
          <legend className="font-semibold">{t('byMethod')}</legend>
          <p className="mb-2 text-sm text-muted">{t('byMethodHint')}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {METHOD_TYPES.map((m) => (
              <Percent key={m} label={tc(`method.${m}`)} value={rates[m] ?? ''} onChange={(v) => setRates({ ...rates, [m]: v })} />
            ))}
          </div>
        </fieldset>
        <Toggle label={t('inclusive')} checked={inclusive} onChange={setInclusive} />
        <Toggle label={t('base')} checked={base} onChange={setBase} />
        <Button
          busy={save.isPending}
          disabled={!name.trim()}
          onClick={() =>
            save.mutate(
              { id: current?.id, name: name.trim(), rules: { ratesBps: { default: bps(rates.default), ...Object.fromEntries(METHOD_TYPES.filter((m) => rates[m] !== '').map((m) => [m, bps(rates[m])])) }, inclusive, baseIncludesServiceCharge: base } },
              { onSuccess: () => toast(tc('saved')), onError: (e) => toast(errText(e), 'error') },
            )
          }
        >
          {t('save')}
        </Button>
      </div>
    </Section>
  );
}

export function PaymentsAdmin() {
  const t = useTranslations('admin.payments');
  const errText = useErrorText();
  const q = useSettings();
  if (q.isPending) return <SkeletonList />;
  if (!q.data) return <ErrorNote message={errText(q.error)} onRetry={() => void q.refetch()} />;
  const flags = q.data.flags as Record<string, boolean>;
  return (
    <>
      <PageHeader title={t('title')} hint={t('hint')} />
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <Counter key={`c${q.data.version}`} settings={q.data} />
        <StaticQr key={`q${q.data.version}`} settings={q.data} />
        {flags['payments.provider'] || q.data.methods.some((m) => m.methodType === 'provider') ? <Provider key={`p${q.data.version}`} settings={q.data} /> : null}
      </div>
    </>
  );
}

function Counter({ settings }: { settings: Settings }) {
  const tc = useTranslations('common');
  const t = useTranslations('admin.payments');
  const errText = useErrorText();
  const save = useStaffCommand('settings.save', { invalidate: CHANGED });
  const methods = settings.config.payments.methods;
  return (
    <Section title={t('enabled')}>
      {(['cash', 'card_counter'] as MethodType[]).map((m) => (
        <Toggle
          key={m}
          label={tc(`method.${m}`)}
          checked={methods.some((x) => x.type === m)}
          disabled={save.isPending}
          onChange={(on) => save.mutate({ section: 'payments', value: { ...settings.config.payments, methods: on ? [{ type: m }, ...methods] : methods.filter((x) => x.type !== m) } }, { onSuccess: () => toast(tc('saved')), onError: (e) => toast(errText(e), 'error') })}
        />
      ))}
    </Section>
  );
}

function StaticQr({ settings }: { settings: Settings }) {
  const t = useTranslations('admin.payments');
  const tc = useTranslations('common');
  const errText = useErrorText();
  const current = settings.methods.find((m) => m.methodType === 'static_qr');
  const [f, setF] = useState({ labelEn: current?.labelEn ?? 'Our payment QR', labelUr: current?.labelUr ?? '', accountTitle: current?.details.accountTitle ?? '', displayId: current?.details.displayId ?? '', enabled: current?.enabled ?? true });
  const [raw, setRaw] = useState<string | null>(null);
  const save = useStaffCommand('payments.saveMethod', { invalidate: CHANGED });
  return (
    <Section title={t('qr')} hint={t('qrHint')}>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-4">
          {current?.qrUrl ? <img src={current.qrUrl} alt={t('qrImage')} className="size-32 rounded-xl border border-line bg-white object-contain p-1" /> : null}
          <UploadButton purpose="payment_qr" label={raw ? tc('done') : t('qrImage')} onUploaded={([p]) => setRaw(p)} />
        </div>
        <TextField label={t('accountTitle')} value={f.accountTitle} maxLength={120} onChange={(e) => setF({ ...f, accountTitle: e.target.value })} />
        <TextField label={t('displayId')} dir="ltr" value={f.displayId} maxLength={120} onChange={(e) => setF({ ...f, displayId: e.target.value })} />
        <TextField label={t('labelEn')} value={f.labelEn} maxLength={120} onChange={(e) => setF({ ...f, labelEn: e.target.value })} />
        <TextField label={t('labelUr')} dir="rtl" lang="ur" value={f.labelUr} maxLength={120} onChange={(e) => setF({ ...f, labelUr: e.target.value })} />
        <Toggle label={t('enabled')} checked={f.enabled} onChange={(enabled) => setF({ ...f, enabled })} />
        <Button
          busy={save.isPending}
          disabled={!f.labelEn.trim()}
          onClick={() =>
            save.mutate(
              { id: current?.id, methodType: 'static_qr', labelEn: f.labelEn.trim(), labelUr: f.labelUr.trim() || null, accountTitle: f.accountTitle.trim() || null, displayId: f.displayId.trim() || null, rawQrPath: raw, enabled: f.enabled },
              { onSuccess: () => toast(tc('saved')), onError: (e) => toast(errText(e), 'error') },
            )
          }
        >
          {t('save')}
        </Button>
      </div>
    </Section>
  );
}

function Provider({ settings }: { settings: Settings }) {
  const t = useTranslations('admin.payments');
  const tc = useTranslations('common');
  const errText = useErrorText();
  const current = settings.methods.find((m) => m.methodType === 'provider');
  const save = useStaffCommand('payments.saveMethod', { invalidate: CHANGED });
  const [key, setKey] = useState<string>(current?.providerKey ?? 'mock');
  const [sandbox, setSandbox] = useState<boolean>(current?.details.sandbox ?? true);
  const [enabled, setEnabled] = useState<boolean>(current?.enabled ?? false);
  const [creds, setCreds] = useState<Record<string, string>>({});
  const provider = settings.providers.find((p) => p.key === key);
  const saved = current?.providerKey === key && current.hasCredentials;
  return (
    <Section title={t('provider')} hint={t('providerHint')}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('providerWhich')}>
          {(p) => (
            <Select {...p} value={key} onChange={(e) => (setKey(e.target.value), setCreds({}))}>
              {settings.providers.map((x) => (
                <option key={x.key} value={x.key}>
                  {t(`providers.${x.key}` as never)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        {provider?.fields.length ? <Toggle label={t('sandbox')} hint={t('sandboxHint')} checked={sandbox} onChange={setSandbox} /> : null}
        {provider?.fields.map((f) => (
          <TextField
            key={f.key}
            label={t(`fields.${f.key}` as never)}
            type={f.secret ? 'password' : 'text'}
            autoComplete="off"
            dir="ltr"
            placeholder={saved ? t('savedValue') : undefined}
            value={creds[f.key] ?? ''}
            onChange={(e) => setCreds({ ...creds, [f.key]: e.target.value })}
          />
        ))}
      </div>
      {provider?.unverified ? <p className="mt-3 rounded-xl bg-s-prep-soft px-4 py-3 text-sm text-s-prep">{t('unverified')}</p> : null}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <Toggle label={t('enabled')} checked={enabled} onChange={setEnabled} />
        <Button
          busy={save.isPending}
          onClick={() =>
            save.mutate(
              { id: current?.id, methodType: 'provider', labelEn: current?.labelEn ?? 'Pay online', labelUr: current?.labelUr ?? null, providerKey: key as 'mock', credentials: creds, sandbox, enabled },
              { onSuccess: () => (toast(tc('saved')), setCreds({})), onError: (e) => toast(errText(e), 'error') },
            )
          }
        >
          {tc('save')}
        </Button>
      </div>
    </Section>
  );
}
