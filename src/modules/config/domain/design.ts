import { z } from 'zod';

import type { Surface } from '@/core/client/color';
import { cleanLink, LINK_KINDS, type LinkKind } from './links';
import { readSafely } from './readSafely';

/**
 * A restaurant's own look beyond its two colours (D-92): lettering, shapes, the guest menu's layout, its own words,
 * the printed table card and the kitchen screen. Kept for the whole restaurant in `org_settings.config.design`.
 * The defaults are the look every restaurant had before this existed. Safe in the browser.
 */
export const FONTS = ['modern', 'simple', 'friendly', 'bold', 'classic', 'elegant', 'warm', 'handwritten'] as const;
export const URDU_FONTS = ['naskh', 'nastaliq'] as const;
export const CORNERS = ['soft', 'sharp', 'round'] as const;
export const TEXT_SIZES = ['normal', 'large', 'larger'] as const;
export const CARDS = ['raised', 'outlined', 'flat'] as const;
export const LOGO_SHAPES = ['square', 'circle', 'wide'] as const;
export const HEADER_SHOWS = ['both', 'logo', 'name'] as const;
export const HEADER_TONES = ['plain', 'colour'] as const;
export const BANNERS = ['dishes', 'photo', 'colour', 'off'] as const;
export const PATTERNS = ['stars', 'dots', 'checks', 'waves', 'none'] as const;
export const BANNER_SIZES = ['slim', 'normal', 'tall'] as const;
export const LAYOUTS = ['list', 'photos', 'grid', 'text'] as const;
export const TAB_STYLES = ['pills', 'underline', 'blocks'] as const;
export const TABLE_CARDS = ['classic', 'colour', 'frame', 'dark'] as const;
export const KITCHEN_THEMES = ['dark', 'light'] as const;
export const KITCHEN_TEXTS = ['normal', 'large', 'huge'] as const;
export const STYLE_KEYS = ['house', 'fastfood', 'coffee', 'finedining', 'grill', 'desi', 'pizza', 'bakery', 'fresh', 'seaside'] as const;
export type StyleKey = (typeof STYLE_KEYS)[number];

const words = (max: number) => z.string().trim().max(max);
/** The restaurant's own words. Empty means the app's normal text. */
const both = (max: number) => z.strictObject({ en: words(max), ur: words(max) });
const link = (kind: LinkKind) =>
  z.string().max(200).transform((v, c) => {
    const clean = cleanLink(kind, v);
    if (clean === null) c.addIssue({ code: 'custom', message: 'not a link we know', params: { kind } });
    return clean ?? '';
  });

export const designSchema = z.strictObject({
  /** The ready-made style it started from; null until the restaurant has chosen something itself. */
  style: z.enum(STYLE_KEYS).nullable(),
  font: z.enum(FONTS),
  urduFont: z.enum(URDU_FONTS),
  corners: z.enum(CORNERS),
  textSize: z.enum(TEXT_SIZES),
  cards: z.enum(CARDS),
  header: z.strictObject({ logo: z.enum(LOGO_SHAPES), show: z.enum(HEADER_SHOWS), tone: z.enum(HEADER_TONES) }),
  banner: z.strictObject({
    kind: z.enum(BANNERS),
    pattern: z.enum(PATTERNS),
    size: z.enum(BANNER_SIZES),
    /** Base path of the published cover photo. The server sets it; a browser can only keep or remove it. */
    photo: z.string().max(200).nullable(),
    greeting: both(40),
    headline: both(60),
  }),
  menu: z.strictObject({
    layout: z.enum(LAYOUTS),
    tabs: z.enum(TAB_STYLES),
    picks: z.boolean(),
    picksTitle: both(40),
    descriptions: z.boolean(),
    badges: z.boolean(),
    search: z.boolean(),
  }),
  notice: z.strictObject({ on: z.boolean(), text: both(140) }),
  thanks: both(80),
  links: z.strictObject(Object.fromEntries(LINK_KINDS.map((k) => [k, link(k)])) as Record<LinkKind, ReturnType<typeof link>>),
  tableCard: z.strictObject({ design: z.enum(TABLE_CARDS), headline: both(60) }),
  kitchen: z.strictObject({ theme: z.enum(KITCHEN_THEMES), text: z.enum(KITCHEN_TEXTS) }),
});
export type Design = z.output<typeof designSchema>;

const none = { en: '', ur: '' };
export const DEFAULT_DESIGN: Design = {
  style: null,
  font: 'modern',
  urduFont: 'naskh',
  corners: 'soft',
  textSize: 'normal',
  cards: 'raised',
  header: { logo: 'square', show: 'both', tone: 'plain' },
  banner: { kind: 'dishes', pattern: 'stars', size: 'normal', photo: null, greeting: none, headline: none },
  menu: { layout: 'list', tabs: 'pills', picks: true, picksTitle: none, descriptions: true, badges: true, search: true },
  notice: { on: false, text: none },
  thanks: none,
  links: { website: '', instagram: '', facebook: '', tiktok: '', whatsapp: '', phone: '' },
  tableCard: { design: 'classic', headline: none },
  kitchen: { theme: 'dark', text: 'normal' },
};

export const readDesign = (raw: unknown): { value: Design; problems: string[] } => readSafely(designSchema as z.ZodType<Design>, DEFAULT_DESIGN, raw);

/** The part a guest's phone needs; the cover photo is sent as addresses next to it. */
export const guestDesign = (d: Design) => ({
  style: d.style,
  font: d.font,
  urduFont: d.urduFont,
  corners: d.corners,
  textSize: d.textSize,
  cards: d.cards,
  header: d.header,
  banner: { kind: d.banner.kind, pattern: d.banner.pattern, size: d.banner.size, greeting: d.banner.greeting, headline: d.banner.headline },
  menu: d.menu,
  notice: d.notice.on ? d.notice.text : null,
  thanks: d.thanks,
  links: d.links,
});
export type GuestDesign = ReturnType<typeof guestDesign>;

// ── Ready-made styles ───────────────────────────────────────────────────────
export interface Style {
  color: string;
  accent: string;
  surface: Surface;
  look: Pick<Design, 'font' | 'corners' | 'cards'> & {
    urduFont?: Design['urduFont'];
    header: Pick<Design['header'], 'tone'>;
    banner: Pick<Design['banner'], 'kind' | 'pattern' | 'size'>;
    menu: Pick<Design['menu'], 'layout' | 'tabs'>;
    tableCard: Design['tableCard']['design'];
  };
}

/** One tap sets everything that can be seen. Names and one-line descriptions are in `admin.look.styles`. */
export const STYLES: Record<StyleKey, Style> = {
  house: { color: '#1766d6', accent: '#ffb224', surface: 'light', look: { font: 'modern', corners: 'soft', cards: 'raised', header: { tone: 'plain' }, banner: { kind: 'dishes', pattern: 'stars', size: 'normal' }, menu: { layout: 'list', tabs: 'pills' }, tableCard: 'classic' } },
  fastfood: { color: '#c8201a', accent: '#ffc220', surface: 'light', look: { font: 'bold', corners: 'soft', cards: 'flat', header: { tone: 'colour' }, banner: { kind: 'dishes', pattern: 'checks', size: 'normal' }, menu: { layout: 'grid', tabs: 'blocks' }, tableCard: 'colour' } },
  coffee: { color: '#6f4427', accent: '#dd9a4a', surface: 'warm', look: { font: 'warm', corners: 'round', cards: 'raised', header: { tone: 'plain' }, banner: { kind: 'dishes', pattern: 'none', size: 'normal' }, menu: { layout: 'list', tabs: 'pills' }, tableCard: 'frame' } },
  finedining: { color: '#c8a45c', accent: '#e6d3a3', surface: 'dark', look: { font: 'elegant', corners: 'sharp', cards: 'outlined', header: { tone: 'plain' }, banner: { kind: 'colour', pattern: 'none', size: 'normal' }, menu: { layout: 'text', tabs: 'underline' }, tableCard: 'dark' } },
  grill: { color: '#e2651b', accent: '#ffcf4a', surface: 'dark', look: { font: 'bold', corners: 'sharp', cards: 'raised', header: { tone: 'plain' }, banner: { kind: 'dishes', pattern: 'none', size: 'normal' }, menu: { layout: 'photos', tabs: 'blocks' }, tableCard: 'dark' } },
  desi: { color: '#1a6b45', accent: '#e8a33b', surface: 'warm', look: { font: 'classic', urduFont: 'nastaliq', corners: 'soft', cards: 'raised', header: { tone: 'colour' }, banner: { kind: 'dishes', pattern: 'stars', size: 'normal' }, menu: { layout: 'list', tabs: 'pills' }, tableCard: 'colour' } },
  pizza: { color: '#b3261e', accent: '#3f8f4f', surface: 'warm', look: { font: 'friendly', corners: 'soft', cards: 'raised', header: { tone: 'plain' }, banner: { kind: 'dishes', pattern: 'checks', size: 'normal' }, menu: { layout: 'photos', tabs: 'pills' }, tableCard: 'frame' } },
  bakery: { color: '#b83b74', accent: '#f4a6bd', surface: 'light', look: { font: 'handwritten', corners: 'round', cards: 'outlined', header: { tone: 'plain' }, banner: { kind: 'dishes', pattern: 'dots', size: 'normal' }, menu: { layout: 'grid', tabs: 'pills' }, tableCard: 'frame' } },
  fresh: { color: '#2f7d32', accent: '#b6d943', surface: 'light', look: { font: 'friendly', corners: 'round', cards: 'flat', header: { tone: 'plain' }, banner: { kind: 'dishes', pattern: 'waves', size: 'slim' }, menu: { layout: 'grid', tabs: 'underline' }, tableCard: 'colour' } },
  seaside: { color: '#0f6f8f', accent: '#ff8a5c', surface: 'cool', look: { font: 'simple', corners: 'soft', cards: 'outlined', header: { tone: 'colour' }, banner: { kind: 'dishes', pattern: 'waves', size: 'normal' }, menu: { layout: 'photos', tabs: 'underline' }, tableCard: 'colour' } },
};

/** The style's look on top of what the restaurant typed, linked and uploaded itself, which always stays. */
export function withStyle(d: Design, key: StyleKey): Design {
  const { look } = STYLES[key];
  return {
    ...d,
    style: key,
    font: look.font,
    urduFont: look.urduFont ?? 'naskh',
    corners: look.corners,
    cards: look.cards,
    header: { ...d.header, tone: look.header.tone },
    banner: { ...d.banner, ...look.banner, kind: d.banner.kind === 'photo' && d.banner.photo ? 'photo' : look.banner.kind },
    menu: { ...d.menu, ...look.menu },
    tableCard: { ...d.tableCard, design: look.tableCard },
  };
}

/** Back to the standard look. What the restaurant typed, linked and uploaded itself stays here too. */
export const standardLook = (d: Design): Design => ({
  ...DEFAULT_DESIGN,
  banner: { ...DEFAULT_DESIGN.banner, photo: d.banner.photo, greeting: d.banner.greeting, headline: d.banner.headline },
  menu: { ...DEFAULT_DESIGN.menu, picksTitle: d.menu.picksTitle },
  notice: d.notice,
  thanks: d.thanks,
  links: d.links,
  tableCard: { ...DEFAULT_DESIGN.tableCard, headline: d.tableCard.headline },
  kitchen: d.kitchen,
});

/** The restaurant's own words in the reader's language, or the app's normal text. */
export const own = (text: { en: string; ur: string }, locale: string, normal: string): string => (locale === 'ur' ? text.ur : text.en) || normal;

// ── CSS ─────────────────────────────────────────────────────────────────────
const INTER = "'Inter Variable'";
/** [headings, everything else, x-height to match when the letters are naturally small] */
const FACES: Record<Design['font'], [string, string, string?]> = {
  modern: ["'Bricolage Grotesque Variable'", INTER],
  simple: [INTER, INTER],
  friendly: ["'Nunito Variable'", "'Nunito Variable'"],
  bold: ["'Oswald Variable'", INTER],
  classic: ["'Playfair Display Variable'", INTER],
  elegant: ["'Cormorant Garamond Variable'", INTER, '0.47'],
  warm: ["'Fraunces Variable'", INTER],
  handwritten: ["'Caveat Variable'", INTER, '0.43'],
};
const radii = (lg: string, xl: string, x2: string, x3: string, card: string, photo: string, banner: string, pick: string, bar: string, pill: string) => ({
  '--radius-lg': lg,
  '--radius-xl': xl,
  '--radius-2xl': x2,
  '--radius-3xl': x3,
  '--r-card': card,
  '--r-photo': photo,
  '--r-banner': banner,
  '--r-pick': pick,
  '--r-bar': bar,
  '--r-pill': pill,
});
const SHAPES: Record<Design['corners'], Record<string, string>> = {
  soft: {},
  sharp: radii('0.125rem', '0.1875rem', '0.25rem', '0.25rem', '0.25rem', '0.125rem', '0.25rem', '0.25rem', '0.25rem', '0.25rem'),
  round: radii('0.875rem', '1.375rem', '1.5rem', '1.875rem', '1.875rem', '1.5rem', '2.25rem', '2rem', '1.875rem', '9999px'),
};
const SIZES: Record<Design['textSize'], string | null> = { normal: null, large: '110%', larger: '120%' };

export const faceVars = (font: Design['font']): Record<string, string> => {
  const [display, text, adjust] = FACES[font];
  return { '--face-display': display, '--face-text': text, ...(adjust ? { '--face-adjust': adjust } : {}) };
};
export const cornerVars = (corners: Design['corners']): Record<string, string> => SHAPES[corners];
export function cardVars(cards: Design['cards']): Record<string, string> {
  if (cards === 'outlined') return { '--card-shadow': '0 0 0 1px var(--line)', '--pick-shadow': '0 0 0 1px var(--line)' };
  if (cards === 'flat') return { '--card-shadow': '0 0 #0000', '--pick-shadow': '0 0 #0000', '--card-fill': 'color-mix(in oklab, var(--brand) 7%, var(--card))' };
  return {};
}

const lines = (vars: Record<string, string>) => Object.entries(vars).map(([k, v]) => `${k}:${v};`).join('');

/**
 * The look as a style sheet for the page. Every value comes from the tables above, never from what somebody typed.
 * `staff` leaves out what only the guest's phone should get: bigger text and the guest cards.
 */
export function designCss(d: Pick<Design, 'font' | 'urduFont' | 'corners' | 'textSize' | 'cards'> & { style?: Design['style'] }, staff = false): string {
  const nastaliq = d.urduFont === 'nastaliq';
  const root = lines({ ...faceVars(d.font), ...cornerVars(d.corners), ...(nastaliq ? { '--face-urdu-display': "'Noto Nastaliq Urdu'" } : {}) });
  // On `.kds` too, where the lines and cards have their own dark colours.
  // The small "New" and "Signature" labels take the second colour once the restaurant has chosen a look.
  const cards = staff ? '' : lines({ ...cardVars(d.cards), ...(d.style ? { '--tag-fill': 'var(--saffron)', '--tag-ink': 'var(--on-saffron)' } : {}) });
  return [
    `:root{${root}${!staff && SIZES[d.textSize] ? `font-size:${SIZES[d.textSize]};` : ''}}`,
    cards ? `:root,.kds.kds{${cards}}` : '',
    // Nastaliq letters climb: they need more room between the lines. Text marked as English does not.
    nastaliq ? "html[lang='ur'] .font-display:not([lang='en']){line-height:2;letter-spacing:0}" : '',
  ].join('');
}

/** Bigger letters, buttons and spaces on the kitchen screen, for reading across the room. */
export const kitchenCss = (k: Design['kitchen']): string => (k.text === 'normal' ? '' : `:root{font-size:${k.text === 'large' ? '115%' : '132%'};}`);
