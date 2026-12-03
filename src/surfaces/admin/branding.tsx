'use client';

import { Check, ConciergeBell, Plus, Sparkles, Star, Wand2 } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useMemo, useState, type CSSProperties } from 'react';

import { Button, cn, Field, Input, PageHeader, Section, Segmented, Select, TextField, Toggle } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { callApi, useErrorText, useStaffApi, useStaffCommand, type Json } from '@/core/client/api';
import type { StaffOutput } from '@/core/client/types';
import { schemeVars, type Surface } from '@/core/client/color';
import { formatPaisa } from '@/core/money';
import { UploadButton } from './upload';

type OrgBrand = Json<StaffOutput<'org.get'>>['org'];

const HEX = /^#[0-9a-fA-F]{6}$/;

/** Ready-made schemes for restaurants without a brand guide (D-86). Names are keys in admin.org.palettes. */
const PALETTES: { key: string; color: string; accent: string; surface: Surface }[] = [
  { key: 'royal', color: '#1766d6', accent: '#ffb224', surface: 'light' },
  { key: 'teal', color: '#0a6e70', accent: '#ffb224', surface: 'light' },
  { key: 'spice', color: '#c0392b', accent: '#f5b041', surface: 'warm' },
  { key: 'forest', color: '#1e7a4a', accent: '#e8b04b', surface: 'warm' },
  { key: 'plum', color: '#7b2d8b', accent: '#f2a541', surface: 'light' },
  { key: 'charcoal', color: '#2d2d2d', accent: '#d4a72c', surface: 'warm' },
  { key: 'night', color: '#4c9dff', accent: '#ffcf4a', surface: 'dark' },
];

/**
 * The restaurant's look (D-86): name, logo, its colour and an accent, the background tone, and whether staff screens
 * wear them too. Colours can be read straight from the logo. The preview shows the guest menu as it will look; the
 * colours are contrast-checked on the way in, so text stays readable whatever is picked.
 */
export function Branding({ org }: { org: OrgBrand }) {
  const t = useTranslations('admin.org');
  const tc = useTranslations('common');
  const errText = useErrorText();
  const api = useStaffApi();
  const [f, setF] = useState({
    name: org.name,
    brandColor: org.brandColor,
    accentColor: org.accentColor,
    surface: org.surface,
    staffTheme: org.staffTheme,
    defaultLocale: org.defaultLocale as 'en' | 'ur',
  });
  const [raw, setRaw] = useState<string | null>(null);
  const [found, setFound] = useState<string[] | null>(null);
  const [reading, setReading] = useState(false);
  const save = useStaffCommand('org.branding', { invalidate: ['org.get', 'me.org', 'me.branch'] });
  const valid = HEX.test(f.brandColor) && HEX.test(f.accentColor) && f.name.trim();

  const readLogo = async () => {
    setReading(true);
    try {
      const r = await callApi<{ colors: string[] }>(api.transport, 'org.logoColors', 'command', { rawLogoPath: raw });
      setFound(r.colors);
      if (r.colors[0]) setF((x) => ({ ...x, brandColor: r.colors[0], accentColor: r.colors[1] ?? x.accentColor }));
      if (!r.colors.length) toast(t('noLogoColors'), 'error');
    } catch (e) {
      toast(errText(e), 'error');
    }
    setReading(false);
  };

  return (
    <>
      <PageHeader title={t('nav.branding')} hint={t('brandingHint')} />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="space-y-6">
          <Section title={t('identity')}>
            <div className="max-w-lg space-y-4">
              <TextField label={t('name')} value={f.name} maxLength={120} onChange={(e) => setF({ ...f, name: e.target.value })} />
              <div>
                <p className="mb-1 font-semibold">{t('logo')}</p>
                <span className="flex flex-wrap items-center gap-3">
                  {org.logoUrl ? <img src={org.logoUrl} alt="" className="size-16 rounded-xl bg-white object-contain p-1" /> : null}
                  <UploadButton purpose="logo" label={raw ? tc('done') : tc('upload')} onUploaded={([p]) => (setRaw(p), setFound(null))} />
                  {org.logoUrl || raw ? (
                    <Button variant="secondary" icon={Wand2} busy={reading} onClick={() => void readLogo()}>
                      {t('matchLogo')}
                    </Button>
                  ) : null}
                </span>
                <p className="mt-1 text-sm text-muted">{t('matchLogoHint')}</p>
                {found?.length ? (
                  <div className="mt-2 flex flex-wrap items-center gap-2" aria-label={t('fromLogo')}>
                    <span className="text-sm font-semibold">{t('fromLogo')}</span>
                    {found.map((c) => (
                      <span key={c} className="flex items-center gap-1">
                        <button type="button" className="press size-9 rounded-lg border border-line-strong" style={{ background: c }} title={`${t('colour')}: ${c}`} aria-label={`${t('colour')}: ${c}`} onClick={() => setF({ ...f, brandColor: c })} />
                        <button type="button" className="press grid size-9 place-items-center rounded-lg border border-dashed border-line-strong text-xs" style={{ color: c }} title={`${t('accent')}: ${c}`} aria-label={`${t('accent')}: ${c}`} onClick={() => setF({ ...f, accentColor: c })}>
                          <Star className="size-4" fill="currentColor" aria-hidden />
                        </button>
                      </span>
                    ))}
                  </div>
                ) : null}
              </div>
            </div>
          </Section>

          <Section title={t('colours')} hint={t('coloursHint')}>
            <div className="space-y-5">
              <div className="grid gap-4 sm:grid-cols-2">
                <ColourField label={t('colour')} hint={t('colourHint')} value={f.brandColor} onChange={(v) => setF({ ...f, brandColor: v })} />
                <ColourField label={t('accent')} hint={t('accentHint')} value={f.accentColor} onChange={(v) => setF({ ...f, accentColor: v })} />
              </div>
              <div>
                <p className="mb-2 font-semibold">{t('palettesTitle')}</p>
                <div className="flex flex-wrap gap-2">
                  {PALETTES.map((p) => {
                    const on = f.brandColor.toLowerCase() === p.color && f.accentColor.toLowerCase() === p.accent && f.surface === p.surface;
                    return (
                      <button
                        key={p.key}
                        type="button"
                        aria-pressed={on}
                        onClick={() => setF({ ...f, brandColor: p.color, accentColor: p.accent, surface: p.surface })}
                        className={cn('press flex min-h-11 items-center gap-2 rounded-xl border px-3 text-sm font-semibold', on ? 'border-brand bg-brand-soft' : 'border-line hover:bg-sunk')}
                      >
                        <span className="flex">
                          <span className="size-5 rounded-full border-2 border-card" style={{ background: p.color }} />
                          <span className="-ms-1.5 size-5 rounded-full border-2 border-card" style={{ background: p.accent }} />
                        </span>
                        {t(`palettes.${p.key}`)}
                        {on ? <Check className="size-4" aria-hidden /> : null}
                      </button>
                    );
                  })}
                </div>
              </div>
              <Segmented
                label={t('surface')}
                value={f.surface}
                onChange={(surface) => setF({ ...f, surface })}
                className="max-w-xl"
                options={(['light', 'warm', 'cool', 'dark'] as const).map((s) => ({ value: s, label: t(`surfaces.${s}`) }))}
              />
              <Toggle label={t('staffTheme')} hint={t('staffThemeHint')} checked={f.staffTheme} onChange={(staffTheme) => setF({ ...f, staffTheme })} />
            </div>
          </Section>

          <Section title={tc('language')}>
            <Field label={t('defaultLanguage')} className="max-w-xs">
              {(p) => (
                <Select {...p} value={f.defaultLocale} onChange={(e) => setF({ ...f, defaultLocale: e.target.value as 'en' | 'ur' })}>
                  <option value="en">{tc('english')}</option>
                  <option value="ur">{tc('urdu')}</option>
                </Select>
              )}
            </Field>
          </Section>

          <Button
            size="lg"
            busy={save.isPending}
            disabled={!valid}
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
        <aside className="xl:sticky xl:top-20 xl:self-start">
          <p className="mb-2 font-semibold">{t('preview')}</p>
          <Preview name={f.name} logo={org.logoUrl} color={f.brandColor} accent={f.accentColor} surface={f.surface} />
          <p className="mt-2 text-sm text-muted">{t('previewHint')}</p>
        </aside>
      </div>
    </>
  );
}

function ColourField({ label, hint, value, onChange }: { label: string; hint: string; value: string; onChange: (v: string) => void }) {
  return (
    <Field label={label} hint={hint}>
      {(p) => (
        <span className="flex items-center gap-3">
          <input {...p} type="color" value={HEX.test(value) ? value : '#000000'} onChange={(e) => onChange(e.target.value)} className="h-11 w-16 cursor-pointer rounded-lg border border-line-strong bg-card p-1" />
          <Input aria-label={label} value={value} maxLength={7} dir="ltr" className="max-w-32" onChange={(e) => onChange(e.target.value)} />
        </span>
      )}
    </Field>
  );
}

/** The guest menu in the chosen scheme, drawn with the app's own colour variables. */
function Preview({ name, logo, color, accent, surface }: { name: string; logo: string | null; color: string; accent: string; surface: Surface }) {
  const t = useTranslations('admin.org');
  const locale = useLocale();
  const scheme = useMemo(() => schemeVars({ color: HEX.test(color) ? color : '#1766d6', accent: HEX.test(accent) ? accent : undefined, surface }), [color, accent, surface]);
  return (
    <div style={scheme.style as CSSProperties} className={cn('overflow-hidden rounded-[2rem] border-[6px] border-[#0b1a33] bg-paper text-ink shadow-lift-3', scheme.className)}>
      <div className="flex items-center gap-2 bg-card px-3 py-2.5 shadow-lift-1">
        {logo ? <img src={logo} alt="" className="size-9 rounded-lg object-cover" /> : <span className="grid size-9 place-items-center rounded-lg bg-brand font-bold text-on-brand">{name.slice(0, 1)}</span>}
        <div className="min-w-0 flex-1">
          <p className="truncate font-display font-extrabold">{name || '…'}</p>
          <p className="text-xs text-muted">{t('previewTable')}</p>
        </div>
        <span className="flex min-h-9 items-center gap-1 rounded-xl bg-brand px-2.5 text-xs font-semibold text-on-brand">
          <ConciergeBell className="size-4" aria-hidden />
          {t('previewWaiter')}
        </span>
      </div>
      <div className="space-y-3 p-3">
        <div className="rounded-2xl bg-brand p-4 text-on-brand">
          <p className="text-xs opacity-90">{t('previewHello')}</p>
          <p className="font-display text-xl font-extrabold">{t('previewAsk')}</p>
        </div>
        <div className="flex gap-2 overflow-hidden">
          {['chai', 'snacks', 'desi'].map((c, i) => (
            <span key={c} className={cn('shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold', i === 0 ? 'bg-brand text-on-brand' : 'bg-sunk text-ink')}>
              {t(`previewCats.${c}`)}
            </span>
          ))}
        </div>
        {[
          { name: t('previewDish1'), price: 89_000, rating: 5 },
          { name: t('previewDish2'), price: 24_000, rating: 4 },
        ].map((d) => (
          <div key={d.name} className="flex items-center gap-3 rounded-2xl border border-line bg-card p-3">
            <div className="min-w-0 flex-1">
              <p className="font-semibold">{d.name}</p>
              <p className="flex items-center gap-0.5 text-saffron" aria-hidden>
                {Array.from({ length: 5 }, (_, i) => (
                  <Star key={i} className="size-3.5" fill={i < d.rating ? 'currentColor' : 'none'} />
                ))}
              </p>
              <p className="font-bold text-brand-strong tnum">{formatPaisa(d.price, locale)}</p>
            </div>
            <span className="grid size-10 place-items-center rounded-xl bg-brand text-on-brand">
              <Plus className="size-5" aria-hidden />
            </span>
          </div>
        ))}
        <div className="flex items-center justify-between rounded-2xl bg-brand px-4 py-3 font-semibold text-on-brand">
          <span className="flex items-center gap-2">
            <Sparkles className="size-4" aria-hidden />
            {t('previewCart')}
          </span>
          <span className="tnum">{formatPaisa(113_000, locale)}</span>
        </div>
      </div>
    </div>
  );
}
