'use client';

import {
  ArrowLeft,
  Check,
  ChefHat,
  Eye,
  ImageOff,
  LayoutGrid,
  Link2,
  QrCode,
  RotateCcw,
  Smartphone,
  Star,
  Store,
  Type,
  Undo2,
  Wand2,
} from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';

import {
  Button,
  buttonClass,
  cn,
  ErrorNote,
  Field,
  Modal,
  PageHeader,
  Section,
  Segmented,
  Select,
  SkeletonList,
  TextField,
  Toggle,
} from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { callApi, useErrorText, useStaffApi, useStaffCommand, useStaffQuery, type Json } from '@/core/client/api';
import { schemeVars, type Surface } from '@/core/client/color';
import type { StaffOutput } from '@/core/client/types';
import {
  BANNER_SIZES,
  BANNERS,
  CARDS,
  cleanLink,
  CORNERS,
  faceVars,
  FONTS,
  guestDesign,
  HEADER_SHOWS,
  HEADER_TONES,
  KITCHEN_TEXTS,
  KITCHEN_THEMES,
  LAYOUTS,
  LINK_KINDS,
  LOGO_SHAPES,
  PATTERNS,
  standardLook,
  STYLES,
  TAB_STYLES,
  TABLE_CARDS,
  TEXT_SIZES,
  URDU_FONTS,
  withStyle,
  type Design,
  type StyleKey,
} from '@/modules/config/client';
import { LinkIcon, Logo, PATTERN } from '../guest/look';
import {
  CARD_ART,
  Choice,
  ColourField,
  CORNER_ART,
  Fold,
  HEX,
  LAYOUT_ART,
  SIZE_ART,
  TAB_ART,
  Words,
} from './design-parts';
import type { PreviewAnswer, PreviewLook, PreviewMessage } from './look-preview';
import { StylePicker } from './mini-phone';
import { TableCard } from './table-card';
import { QrImage } from './tables';
import { UploadButton } from './upload';

type Org = Json<StaffOutput<'org.get'>>;
type Saved = Json<StaffOutput<'org.look'>>;
/** A picture that was just uploaded. Some phones' photo formats cannot be drawn by a browser: then there is no `url`. */
interface Picked {
  path: string;
  url: string | null;
}
interface Draft {
  name: string;
  color: string;
  accent: string;
  surface: Surface;
  staffTheme: boolean;
  locale: 'en' | 'ur';
  design: Design;
  logo: Picked | null;
  photo: Picked | null;
}
type View = 'guest' | 'card' | 'kitchen';
type Part = 'menu' | 'letters' | 'top' | 'links' | 'cards' | 'staff' | 'basics';

/** Colour pairs for restaurants without a brand guide (D-86). Names are keys in admin.org.palettes. */
const PALETTES: { key: string; color: string; accent: string; surface: Surface }[] = [
  { key: 'royal', color: '#1766d6', accent: '#ffb224', surface: 'light' },
  { key: 'teal', color: '#0a6e70', accent: '#ffb224', surface: 'light' },
  { key: 'spice', color: '#c0392b', accent: '#f5b041', surface: 'warm' },
  { key: 'forest', color: '#1e7a4a', accent: '#e8b04b', surface: 'warm' },
  { key: 'plum', color: '#7b2d8b', accent: '#f2a541', surface: 'light' },
  { key: 'charcoal', color: '#2d2d2d', accent: '#d4a72c', surface: 'warm' },
  { key: 'night', color: '#4c9dff', accent: '#ffcf4a', surface: 'dark' },
];
const isReadyMade = (color: string, accent: string) =>
  [...PALETTES, ...Object.values(STYLES)].some(
    (p) => p.color === color.toLowerCase() && p.accent === accent.toLowerCase(),
  );

async function readPicture(path: string, file: File): Promise<Picked> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return { path, url };
  } catch {
    URL.revokeObjectURL(url);
    return { path, url: null };
  }
}

const WIDE = '(min-width: 80rem)';
const useWide = () =>
  useSyncExternalStore(
    (on) => {
      const m = window.matchMedia(WIDE);
      m.addEventListener('change', on);
      return () => m.removeEventListener('change', on);
    },
    () => window.matchMedia(WIDE).matches,
    () => false,
  );

/** The restaurant's look (D-86, D-92): three simple steps, everything else folded away, and a live preview. */
export function DesignScreen({ org }: { org: Org }) {
  const errText = useErrorText();
  const q = useStaffQuery('org.look');
  if (q.isPending) return <SkeletonList />;
  if (!q.data) return <ErrorNote message={errText(q.error)} onRetry={() => void q.refetch()} />;
  return <Editor org={org} look={q.data} />;
}

function Editor({ org: { org, branches }, look }: { org: Org; look: Saved }) {
  const t = useTranslations('admin.look');
  const to = useTranslations('admin.org');
  const tc = useTranslations('common');
  const errText = useErrorText();
  const api = useStaffApi();
  const wide = useWide();
  const back = useSearchParams().get('back');
  const startAt = branches.find((b) => b.slug === back);
  const save = useStaffCommand('org.branding', {
    invalidate: ['org.get', 'org.look', 'me.org', 'me.branch', 'setup.status'],
  });

  const saved = useMemo<Draft>(
    () => ({
      name: org.name,
      color: org.brandColor,
      accent: org.accentColor,
      surface: org.surface,
      staffTheme: org.staffTheme,
      locale: org.defaultLocale as 'en' | 'ur',
      design: look.design,
      logo: null,
      photo: null,
    }),
    [org, look.design],
  );
  const [draft, setDraft] = useState<Draft | null>(null);
  const f = draft ?? saved;
  const dirty = draft !== null && JSON.stringify(draft) !== JSON.stringify(saved);
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...(d ?? saved), ...patch }));
  const d = f.design;
  const design = (patch: Partial<Design>) =>
    setDraft((x) => ({ ...(x ?? saved), design: { ...(x ?? saved).design, ...patch } }));
  const part = <K extends 'header' | 'banner' | 'menu' | 'notice' | 'links' | 'tableCard' | 'kitchen'>(
    key: K,
    patch: Partial<Design[K]>,
  ) => design({ [key]: { ...d[key], ...patch } } as Partial<Design>);

  const [keep, setKeep] = useState(() => !isReadyMade(org.brandColor, org.accentColor));
  const [found, setFound] = useState<string[] | null>(null);
  const [reading, setReading] = useState(false);
  const [open, setOpen] = useState<Part | null>(null);
  const [view, setView] = useState<View>('guest');
  const [big, setBig] = useState(false);

  /** The second colour shows on small labels once the restaurant has a look of its own. */
  const colours = (patch: Partial<Pick<Draft, 'color' | 'accent' | 'surface'>>, mine: boolean) => {
    set({ ...patch, design: { ...d, style: d.style ?? 'house' } });
    setKeep(mine);
  };
  const badLinks = LINK_KINDS.filter((k) => cleanLink(k, d.links[k]) === null);
  const valid = HEX.test(f.color) && HEX.test(f.accent) && f.name.trim() !== '' && !badLinks.length;
  const logoUrl = f.logo?.url ?? org.logoUrl;
  const cover = f.photo
    ? f.photo.url
      ? { s: f.photo.url, m: f.photo.url, l: f.photo.url }
      : null
    : d.banner.photo
      ? look.cover
      : null;
  const color = HEX.test(f.color) ? f.color : saved.color;
  const accent = HEX.test(f.accent) ? f.accent : saved.accent;

  useEffect(() => {
    if (!dirty) return;
    const stay = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', stay);
    return () => window.removeEventListener('beforeunload', stay);
  }, [dirty]);

  async function readLogo(path: string | null) {
    setReading(true);
    try {
      const r = await callApi<{ colors: string[] }>(api.transport, 'org.logoColors', 'command', { rawLogoPath: path });
      setFound(r.colors);
      if (r.colors[0]) colours({ color: r.colors[0], ...(r.colors[1] ? { accent: r.colors[1] } : {}) }, true);
      else toast(to('noLogoColors'), 'error');
    } catch (e) {
      toast(errText(e), 'error');
    }
    setReading(false);
  }

  function pickStyle(key: StyleKey) {
    const s = STYLES[key];
    set({ design: withStyle(d, key), surface: s.surface, ...(keep ? {} : { color: s.color, accent: s.accent }) });
    setView('guest');
  }

  async function store() {
    try {
      await save.mutateAsync({
        name: f.name.trim(),
        brandColor: f.color,
        accentColor: f.accent,
        surface: f.surface,
        staffTheme: f.staffTheme,
        defaultLocale: f.locale,
        rawLogoPath: f.logo?.path ?? null,
        rawPhotoPath: f.photo?.path ?? null,
        design: d,
      });
      setDraft(null);
      toast(t('saved'));
    } catch (e) {
      toast(errText(e), 'error');
    }
  }

  const toggle = (p: Part, shows: View) => () => {
    setOpen(open === p ? null : p);
    if (open !== p) setView(shows);
  };
  const opts = <T extends string>(list: readonly T[], group: string, art?: (v: T) => ReactNode) =>
    list.map((value) => ({ value, label: (t as (k: string) => string)(`${group}.${value}`), art: art?.(value) }));
  const normal = (k: string) => ({ en: t(`normal.${k}En`), ur: t(`normal.${k}Ur`) });

  const preview = (
    <Preview
      view={view}
      onView={setView}
      urdu={look.urdu}
      look={{
        name: f.name.trim() || org.name,
        color,
        accent,
        surface: f.surface,
        logo: logoUrl,
        cover,
        design: guestDesign({
          ...d,
          links: Object.fromEntries(LINK_KINDS.map((k) => [k, cleanLink(k, d.links[k]) ?? ''])) as Design['links'],
        }),
      }}
      design={d}
      staffTheme={f.staffTheme}
    />
  );

  return (
    <>
      <PageHeader title={t('title')} hint={t('hint')}>
        {startAt ? (
          <Link href={`/app/${api.org}/${startAt.slug}/admin/start`} className={buttonClass('secondary')}>
            <ArrowLeft className="size-5 rtl:rotate-180" aria-hidden />
            {t('backToStart')}
          </Link>
        ) : null}
      </PageHeader>
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_23rem]">
        <div className="min-w-0 space-y-6">
          <Section title={t('step1')} hint={t('step1Hint')}>
            <StylePicker
              name={f.name.trim() || org.name}
              logo={logoUrl}
              value={d.style ?? 'house'}
              own={keep ? { color, accent } : null}
              design={d}
              onPick={pickStyle}
            />
            <div className="mt-3 max-w-xl">
              <Toggle label={t('keepColours')} hint={t('keepColoursHint')} checked={keep} onChange={setKeep} />
            </div>
          </Section>

          <Section title={t('step2')} hint={t('step2Hint')}>
            <div className="space-y-6">
              <div>
                <span className="flex flex-wrap items-center gap-3">
                  {logoUrl ? (
                    <img src={logoUrl} alt="" className="size-16 rounded-xl bg-white object-contain p-1" />
                  ) : null}
                  <UploadButton
                    purpose="logo"
                    label={logoUrl || f.logo ? t('changeLogo') : t('addLogo')}
                    onUploaded={async ([path], [file]) => {
                      set({ logo: await readPicture(path, file) });
                      setFound(null);
                    }}
                  />
                  {logoUrl || f.logo ? (
                    <Button icon={Wand2} busy={reading} onClick={() => void readLogo(f.logo?.path ?? null)}>
                      {to('matchLogo')}
                    </Button>
                  ) : null}
                </span>
                {f.logo && !f.logo.url ? <p className="mt-2 text-sm text-muted">{t('shownLater')}</p> : null}
                {logoUrl || f.logo ? <p className="mt-2 text-sm text-muted">{to('matchLogoHint')}</p> : null}
                {found?.length ? (
                  <div className="mt-2 flex flex-wrap items-center gap-2" aria-label={to('fromLogo')}>
                    <span className="text-sm font-semibold">{to('fromLogo')}</span>
                    {found.map((c) => (
                      <span key={c} className="flex items-center gap-1">
                        <button
                          type="button"
                          className="press size-11 rounded-lg border border-line-strong"
                          style={{ background: c }}
                          title={`${to('colour')}: ${c}`}
                          aria-label={`${to('colour')}: ${c}`}
                          onClick={() => colours({ color: c }, true)}
                        />
                        <button
                          type="button"
                          className="press grid size-11 place-items-center rounded-lg border border-dashed border-line-strong"
                          style={{ color: c }}
                          title={`${to('accent')}: ${c}`}
                          aria-label={`${to('accent')}: ${c}`}
                          onClick={() => colours({ accent: c }, true)}
                        >
                          <Star className="size-5" fill="currentColor" aria-hidden />
                        </button>
                      </span>
                    ))}
                  </div>
                ) : null}
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <ColourField
                  label={to('colour')}
                  hint={to('colourHint')}
                  value={f.color}
                  onChange={(v) => colours({ color: v }, true)}
                />
                <ColourField
                  label={to('accent')}
                  hint={t('accentHint')}
                  value={f.accent}
                  onChange={(v) => colours({ accent: v }, true)}
                />
              </div>
              <div>
                <p className="mb-2 font-semibold">{t('palettesTitle')}</p>
                <div className="flex flex-wrap gap-2">
                  {PALETTES.map((p) => {
                    const on =
                      f.color.toLowerCase() === p.color &&
                      f.accent.toLowerCase() === p.accent &&
                      f.surface === p.surface;
                    return (
                      <button
                        key={p.key}
                        type="button"
                        aria-pressed={on}
                        onClick={() => colours({ color: p.color, accent: p.accent, surface: p.surface }, true)}
                        className={cn(
                          'press flex min-h-11 items-center gap-2 rounded-xl border px-3 text-sm font-semibold',
                          on ? 'border-brand bg-brand-soft' : 'border-line hover:bg-sunk',
                        )}
                      >
                        <span className="flex">
                          <span className="size-5 rounded-full border-2 border-card" style={{ background: p.color }} />
                          <span
                            className="-ms-1.5 size-5 rounded-full border-2 border-card"
                            style={{ background: p.accent }}
                          />
                        </span>
                        {to(`palettes.${p.key}`)}
                        {on ? <Check className="size-4" aria-hidden /> : null}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="max-w-xl">
                <p className="mb-2 font-semibold">{to('surface')}</p>
                <Segmented
                  label={to('surface')}
                  value={f.surface}
                  onChange={(surface) => colours({ surface }, keep)}
                  options={(['light', 'warm', 'cool', 'dark'] as const).map((s) => ({
                    value: s,
                    label: to(`surfaces.${s}`),
                  }))}
                />
              </div>
              <p className="text-sm text-muted">{to('coloursHint')}</p>
            </div>
          </Section>

          <Section title={t('step3')} hint={t('step3Hint')}>
            <div className="space-y-6">
              <Choice
                label={t('bannerKind')}
                value={d.banner.kind}
                options={opts(BANNERS, 'banners')}
                onChange={(kind) => part('banner', { kind })}
              />
              {d.banner.kind === 'dishes' ? <p className="text-sm text-muted">{t('dishesHint')}</p> : null}
              {d.banner.kind === 'photo' ? (
                <div>
                  <span className="flex flex-wrap items-center gap-3">
                    {cover ? <img src={cover.s} alt="" className="h-20 w-32 rounded-xl object-cover" /> : null}
                    <UploadButton
                      purpose="cover"
                      label={cover || f.photo ? t('changePhoto') : t('addPhoto')}
                      onUploaded={async ([path], [file]) => {
                        set({ photo: await readPicture(path, file) });
                      }}
                    />
                    {d.banner.photo || f.photo ? (
                      <Button
                        variant="ghost"
                        icon={ImageOff}
                        onClick={() =>
                          set({ photo: null, design: { ...d, banner: { ...d.banner, kind: 'dishes', photo: null } } })
                        }
                      >
                        {t('removePhoto')}
                      </Button>
                    ) : null}
                  </span>
                  <p className="mt-2 text-sm text-muted">
                    {f.photo && !f.photo.url ? t('shownLater') : t('photoHint')}
                  </p>
                </div>
              ) : null}
              {d.banner.kind === 'off' ? null : (
                <>
                  <Words
                    label={t('greeting')}
                    max={40}
                    urdu={look.urdu}
                    value={d.banner.greeting}
                    normal={normal('greeting')}
                    onChange={(greeting) => part('banner', { greeting })}
                  />
                  <Words
                    label={t('headline')}
                    max={60}
                    urdu={look.urdu}
                    value={d.banner.headline}
                    normal={normal('headline')}
                    onChange={(headline) => part('banner', { headline })}
                  />
                </>
              )}
              <div>
                <Toggle
                  label={t('notice')}
                  hint={t('noticeHint')}
                  checked={d.notice.on}
                  onChange={(on) => part('notice', { on })}
                />
                {d.notice.on ? (
                  <Words
                    label={t('noticeText')}
                    max={140}
                    long
                    urdu={look.urdu}
                    value={d.notice.text}
                    normal={normal('notice')}
                    onChange={(text) => part('notice', { text })}
                  />
                ) : null}
              </div>
            </div>
          </Section>

          <Section title={t('more')} hint={t('moreHint')}>
            <Fold
              icon={LayoutGrid}
              title={t('parts.menu')}
              hint={t('parts.menuHint')}
              open={open === 'menu'}
              onToggle={toggle('menu', 'guest')}
            >
              <Choice
                label={t('layout')}
                value={d.menu.layout}
                options={opts(LAYOUTS, 'layouts', (v) => LAYOUT_ART[v])}
                onChange={(layout) => part('menu', { layout })}
              />
              <Choice
                label={t('tabStyle')}
                value={d.menu.tabs}
                options={opts(TAB_STYLES, 'tabStyles', (v) => TAB_ART[v])}
                onChange={(tabs) => part('menu', { tabs })}
              />
              <div className="max-w-xl divide-y divide-line">
                <Toggle
                  label={t('picks')}
                  hint={t('picksHint')}
                  checked={d.menu.picks}
                  onChange={(picks) => part('menu', { picks })}
                />
                <Toggle
                  label={t('descriptions')}
                  checked={d.menu.descriptions}
                  onChange={(descriptions) => part('menu', { descriptions })}
                />
                <Toggle
                  label={t('badges')}
                  hint={t('badgesHint')}
                  checked={d.menu.badges}
                  onChange={(badges) => part('menu', { badges })}
                />
                <Toggle label={t('search')} checked={d.menu.search} onChange={(search) => part('menu', { search })} />
              </div>
              {d.menu.picks ? (
                <Words
                  label={t('picksTitle')}
                  max={40}
                  urdu={look.urdu}
                  value={d.menu.picksTitle}
                  normal={normal('picks')}
                  onChange={(picksTitle) => part('menu', { picksTitle })}
                />
              ) : null}
            </Fold>

            <Fold
              icon={Type}
              title={t('parts.letters')}
              hint={t('parts.lettersHint')}
              open={open === 'letters'}
              onToggle={toggle('letters', 'guest')}
            >
              <Choice
                wide
                label={t('font')}
                value={d.font}
                options={opts(FONTS, 'fonts', (v) => (
                  <span
                    dir="auto" className="max-w-full truncate font-display text-lg font-extrabold sm:text-2xl"
                    style={faceVars(v) as CSSProperties}
                  >
                    {f.name.trim() || org.name}
                  </span>
                ))}
                onChange={(font) => design({ font })}
              />
              {look.urdu ? (
                <Choice
                  wide
                  label={t('urduFont')}
                  value={d.urduFont}
                  options={opts(URDU_FONTS, 'urduFonts', (v) => (
                    <span
                      lang="ur"
                      dir="rtl"
                      className="text-xl leading-loose font-bold"
                      style={{
                        fontFamily:
                          v === 'nastaliq'
                            ? 'var(--font-nastaliq), "Noto Nastaliq Urdu"'
                            : '"Noto Naskh Arabic Variable"',
                      }}
                    >
                      {t('normal.headlineUr')}
                    </span>
                  ))}
                  onChange={(urduFont) => design({ urduFont })}
                />
              ) : null}
              <Choice
                label={t('textSize')}
                hint={t('textSizeHint')}
                value={d.textSize}
                options={opts(TEXT_SIZES, 'textSizes', (v) =>
                  SIZE_ART({ normal: '1rem', large: '1.3rem', larger: '1.65rem' }[v]),
                )}
                onChange={(textSize) => design({ textSize })}
              />
              <Choice
                label={t('corners')}
                value={d.corners}
                options={opts(CORNERS, 'cornerKinds', (v) => CORNER_ART[v])}
                onChange={(corners) => design({ corners })}
              />
              <Choice
                label={t('cards')}
                value={d.cards}
                options={opts(CARDS, 'cardKinds', (v) => CARD_ART[v])}
                onChange={(cards) => design({ cards })}
              />
            </Fold>

            <Fold
              icon={Smartphone}
              title={t('parts.top')}
              hint={t('parts.topHint')}
              open={open === 'top'}
              onToggle={toggle('top', 'guest')}
            >
              <Choice
                label={t('headerTone')}
                value={d.header.tone}
                options={opts(HEADER_TONES, 'headerTones', (v) => (
                  <span
                    className={cn(
                      'h-6 w-16 rounded-md',
                      v === 'colour' ? 'bg-brand' : 'border-2 border-line-strong bg-card',
                    )}
                  />
                ))}
                onChange={(tone) => part('header', { tone })}
              />
              {logoUrl || f.logo ? (
                <>
                  <Choice
                    label={t('headerShow')}
                    value={d.header.show}
                    options={opts(HEADER_SHOWS, 'headerShows')}
                    onChange={(show) => part('header', { show })}
                  />
                  <Choice
                    label={t('logoShape')}
                    value={d.header.logo}
                    options={opts(LOGO_SHAPES, 'logoShapes', (v) =>
                      logoUrl ? (
                        <Logo src={logoUrl} shape={v} />
                      ) : (
                        <span
                          className={cn(
                            'bg-brand',
                            { square: 'size-9 rounded-lg', circle: 'size-9 rounded-full', wide: 'h-7 w-16 rounded-sm' }[
                              v
                            ],
                          )}
                        />
                      ),
                    )}
                    onChange={(logo) => part('header', { logo })}
                  />
                </>
              ) : (
                <p className="text-sm text-muted">{t('logoFirst')}</p>
              )}
              {d.banner.kind === 'off' ? null : (
                <>
                  <Choice
                    label={t('bannerSize')}
                    value={d.banner.size}
                    options={opts(BANNER_SIZES, 'bannerSizes', (v) => (
                      <span
                        className={cn('w-16 rounded-md bg-brand', { slim: 'h-4', normal: 'h-7', tall: 'h-11' }[v])}
                      />
                    ))}
                    onChange={(size) => part('banner', { size })}
                  />
                  {d.banner.kind === 'photo' ? null : (
                    <Choice
                      label={t('pattern')}
                      value={d.banner.pattern}
                      options={opts(PATTERNS, 'patterns', (v) => (
                        <span className={cn('h-11 w-20 rounded-md bg-brand', PATTERN[v])} />
                      ))}
                      onChange={(pattern) => part('banner', { pattern })}
                    />
                  )}
                </>
              )}
            </Fold>

            <Fold
              icon={Link2}
              title={t('parts.links')}
              hint={t('parts.linksHint')}
              open={open === 'links'}
              onToggle={toggle('links', 'guest')}
            >
              <div className="grid gap-4 sm:grid-cols-2">
                {LINK_KINDS.map((k) => (
                  <Field key={k} label={t(`links.${k}`)} error={badLinks.includes(k) ? t(`linkWrong.${k}`) : undefined}>
                    {(p) => (
                      <span className="relative block">
                        <LinkIcon
                          kind={k}
                          className="pointer-events-none absolute start-3 top-1/2 size-5 -translate-y-1/2 text-muted"
                        />
                        <input
                          {...p}
                          dir="ltr"
                          value={d.links[k]}
                          maxLength={200}
                          inputMode={k === 'phone' || k === 'whatsapp' ? 'tel' : 'url'}
                          placeholder={t(`linkExample.${k}`)}
                          onChange={(e) => part('links', { [k]: e.target.value })}
                          className="min-h-12 w-full rounded-xl border border-line-strong bg-card ps-11 pe-3 text-start aria-invalid:border-s-alert rtl:text-end"
                        />
                      </span>
                    )}
                  </Field>
                ))}
              </div>
              <p className="text-sm text-muted">{t('linksHint')}</p>
              <Words
                label={t('thanks')}
                hint={t('thanksHint')}
                max={80}
                urdu={look.urdu}
                value={d.thanks}
                normal={normal('thanks')}
                onChange={(thanks) => design({ thanks })}
              />
            </Fold>

            <Fold
              icon={QrCode}
              title={t('parts.cards')}
              hint={t('parts.cardsHint')}
              open={open === 'cards'}
              onToggle={toggle('cards', 'card')}
            >
              <Choice
                label={t('cardDesign')}
                hint={t('cardDesignHint')}
                value={d.tableCard.design}
                options={opts(TABLE_CARDS, 'cardDesigns', (v) => (
                  <span
                    className={cn(
                      'grid h-12 w-9 place-items-center rounded-sm',
                      {
                        classic: 'border border-dashed border-line-strong bg-white',
                        colour: 'bg-linear-to-b from-brand from-50% to-brand-soft to-50%',
                        frame: 'border-[3px] border-double border-brand bg-white',
                        dark: 'bg-[#15120e]',
                      }[v],
                    )}
                  >
                    <QrCode className={cn('size-5 rounded-[2px] bg-white text-black')} />
                  </span>
                ))}
                onChange={(x) => part('tableCard', { design: x })}
              />
              <Words
                label={t('cardHeadline')}
                max={60}
                urdu={look.urdu}
                value={d.tableCard.headline}
                normal={normal('card')}
                onChange={(headline) => part('tableCard', { headline })}
              />
            </Fold>

            <Fold
              icon={ChefHat}
              title={t('parts.staff')}
              hint={t('parts.staffHint')}
              open={open === 'staff'}
              onToggle={toggle('staff', 'kitchen')}
            >
              <Choice
                label={t('kitchenTheme')}
                value={d.kitchen.theme}
                options={opts(KITCHEN_THEMES, 'kitchenThemes', (v) => (
                  <span
                    className={cn(
                      'h-9 w-14 rounded-lg border-2 border-line-strong',
                      v === 'dark' ? 'bg-[#060f22]' : 'bg-white',
                    )}
                  />
                ))}
                onChange={(theme) => part('kitchen', { theme })}
              />
              <Choice
                label={t('kitchenText')}
                value={d.kitchen.text}
                options={opts(KITCHEN_TEXTS, 'kitchenTexts', (v) =>
                  SIZE_ART({ normal: '1rem', large: '1.35rem', huge: '1.8rem' }[v]),
                )}
                onChange={(text) => part('kitchen', { text })}
              />
              <div className="max-w-xl">
                <Toggle
                  label={t('staffTheme')}
                  hint={t('staffThemeHint')}
                  checked={f.staffTheme}
                  onChange={(staffTheme) => set({ staffTheme })}
                />
              </div>
            </Fold>

            <Fold
              icon={Store}
              title={t('parts.basics')}
              hint={t('parts.basicsHint')}
              open={open === 'basics'}
              onToggle={toggle('basics', 'guest')}
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField
                  label={to('name')}
                  value={f.name}
                  maxLength={120}
                  onChange={(e) => set({ name: e.target.value })}
                />
                <Field label={to('defaultLanguage')}>
                  {(p) => (
                    <Select {...p} value={f.locale} onChange={(e) => set({ locale: e.target.value as 'en' | 'ur' })}>
                      <option value="en">{tc('english')}</option>
                      <option value="ur">{tc('urdu')}</option>
                    </Select>
                  )}
                </Field>
              </div>
            </Fold>
          </Section>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <Button
              variant="ghost"
              icon={RotateCcw}
              onClick={() => (
                set({
                  design: standardLook(d),
                  color: STYLES.house.color,
                  accent: STYLES.house.accent,
                  surface: 'light',
                }),
                setKeep(false)
              )}
            >
              {t('startAgain')}
            </Button>
            <p className="text-sm text-muted">{t('startAgainHint')}</p>
          </div>

          <div className="sticky bottom-3 z-20 flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-card p-3 shadow-lift-3">
            <p role="status" className="min-w-0 basis-full px-1 text-sm font-semibold sm:flex-1 sm:basis-40">
              {dirty ? (valid ? t('unsaved') : t('notValid')) : t('allSaved')}
            </p>
            {wide ? null : (
              <Button variant="secondary" icon={Eye} className="flex-1 sm:flex-none" onClick={() => setBig(true)}>
                {t('seePreview')}
              </Button>
            )}
            {dirty ? (
              <Button
                variant="secondary"
                icon={Undo2}
                className="flex-1 sm:flex-none"
                disabled={save.isPending}
                onClick={() => {
                  setDraft(null);
                  setKeep(!isReadyMade(saved.color, saved.accent));
                  setFound(null);
                }}
              >
                {t('undo')}
              </Button>
            ) : null}
            <Button
              busy={save.isPending}
              disabled={!dirty || !valid}
              className="flex-1 sm:flex-none"
              onClick={() => void store()}
            >
              {t('save')}
            </Button>
          </div>
        </div>

        {wide ? <aside className="sticky top-20">{preview}</aside> : null}
      </div>
      {wide ? null : (
        <Modal open={big} onOpenChange={setBig} title={t('preview')}>
          {preview}
        </Modal>
      )}
    </>
  );
}

// ── Preview ─────────────────────────────────────────────────────────────────
function Preview({
  view,
  onView,
  look,
  design,
  staffTheme,
  urdu,
}: {
  view: View;
  onView: (v: View) => void;
  look: PreviewLook;
  design: Design;
  staffTheme: boolean;
  urdu: boolean;
}) {
  const t = useTranslations('admin.look');
  const [sample, setSample] = useState(false);
  return (
    <div>
      <Segmented
        label={t('preview')}
        value={view}
        onChange={onView}
        className="mb-3"
        options={(['guest', 'card', 'kitchen'] as const).map((v) => ({ value: v, label: t(`views.${v}`) }))}
      />
      {view === 'guest' ? (
        <GuestFrame look={look} onSample={setSample} />
      ) : view === 'card' ? (
        <div className="grid place-items-center overflow-hidden rounded-2xl border border-line bg-white py-2 text-black">
          <div style={{ width: '105mm', zoom: 0.84 }} dir="ltr">
            <TableCard
              look={{ restaurant: look.name, logo: look.logo, color: look.color, accent: look.accent, design }}
              label="4"
              urdu={urdu}
            >
              <QrImage text={window.location.origin} alt="" className="qr-code" />
            </TableCard>
          </div>
        </div>
      ) : (
        <KitchenSample look={look} kitchen={design.kitchen} staffTheme={staffTheme} />
      )}
      <p className="mt-2 text-sm text-muted">
        {t(view === 'guest' && sample ? 'viewHints.sample' : `viewHints.${view}`)}
      </p>
    </div>
  );
}

/** The real guest app in a phone-sized frame. Every change is sent to it at once; nothing is saved. */
function GuestFrame({ look, onSample }: { look: PreviewLook; onSample: (v: boolean) => void }) {
  const t = useTranslations('admin.look');
  const { org } = useStaffApi();
  const here = useLocale();
  const [lang, setLang] = useState(here === 'ur' ? 'ur' : 'en');
  const frame = useRef<HTMLIFrameElement>(null);
  const [ready, setReady] = useState(0);
  useEffect(() => {
    const onMessage = (e: MessageEvent<PreviewAnswer>) => {
      if (e.origin !== window.location.origin || e.source !== frame.current?.contentWindow) return;
      if (e.data?.type === 'look-ready') {
        onSample(e.data.sample);
        setReady((n) => n + 1);
      }
      if (e.data?.type === 'look-language') setLang((l) => (l === 'ur' ? 'en' : 'ur'));
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [onSample]);
  useEffect(() => {
    if (ready)
      frame.current?.contentWindow?.postMessage(
        { type: 'look', look } satisfies PreviewMessage,
        window.location.origin,
      );
  }, [ready, look]);
  return (
    <div className="mx-auto h-[min(44rem,calc(100dvh-13rem))] min-h-96 max-w-[23rem] overflow-hidden rounded-[2.4rem] border-[9px] border-[#101522] bg-paper shadow-lift-3">
      <iframe ref={frame} src={`/app/${org}/admin/look?lang=${lang}`} title={t('views.guest')} className="size-full" />
    </div>
  );
}

/** One ticket as the kitchen will see it. */
function KitchenSample({
  look,
  kitchen,
  staffTheme,
}: {
  look: PreviewLook;
  kitchen: Design['kitchen'];
  staffTheme: boolean;
}) {
  const t = useTranslations('admin.look');
  const tk = useTranslations('kitchen');
  const tc = useTranslations('common');
  const dark = kitchen.theme === 'dark';
  const scheme = staffTheme
    ? schemeVars({
        color: look.color,
        accent: look.accent,
        surface: dark ? 'dark' : look.surface === 'dark' ? 'light' : look.surface,
      }).style
    : {};
  return (
    <div
      className={cn('min-h-96 overflow-hidden rounded-2xl border border-line bg-paper p-4 text-ink', dark && 'kds')}
      style={scheme as CSSProperties}
    >
      <div style={{ zoom: { normal: 1, large: 1.15, huge: 1.32 }[kitchen.text] }}>
        <p className="mb-3 font-display text-xl font-extrabold">{tk('new')}</p>
        <div className="rounded-2xl border-2 border-line bg-card shadow-lift-2">
          <p className="border-b border-line px-4 py-3 text-2xl font-extrabold">
            {tc('table', { label: '4' })} <span className="text-lg font-semibold text-muted tnum">{'#12'}</span>
          </p>
          <ul className="divide-y divide-line px-4">
            {[
              { n: 2, dish: t('dish.burger'), extra: t('kitchenExtra') },
              { n: 1, dish: t('dish.fries'), extra: null },
            ].map((l) => (
              <li key={l.dish} className="flex gap-3 py-3">
                <span className="min-w-11 text-[1.875rem] leading-none font-extrabold text-brand-strong tnum">
                  {l.n}×
                </span>
                <span>
                  <span className="block text-[1.3125rem] leading-tight font-bold">{l.dish}</span>
                  {l.extra ? <span className="mt-0.5 block text-lg text-muted">{l.extra}</span> : null}
                </span>
              </li>
            ))}
          </ul>
          <div className="border-t border-line p-3">
            <span
              className={cn(
                'grid min-h-14 place-items-center rounded-xl bg-s-prep text-xl font-semibold',
                dark ? 'text-[#231500]' : 'text-white',
              )}
            >
              {tk('start')}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
