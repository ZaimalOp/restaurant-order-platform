/** Restaurant colour with an automatic contrast check (§19.3). Text on and in the colour stays WCAG AA. */
type Rgb = [number, number, number];

function parse(hex: string): Rgb {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  const n = parseInt(m ? m[1] : '0b6e6e', 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function luminance([r, g, b]: Rgb): number {
  const f = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(parse(a)), luminance(parse(b))].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
const mix = (a: Rgb, b: Rgb, t: number): Rgb => a.map((v, i) => Math.round(v * (1 - t) + b[i] * t)) as Rgb;
const css = (c: Rgb): string => `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;

export function brandVars(hex: string): Record<string, string> {
  const base = parse(hex);
  const ink: Rgb = [24, 42, 44];
  // Text in the brand colour on white: darken until it passes AA.
  let strong = base;
  for (let i = 0; i < 12 && contrast(css(strong), '#ffffff') < 5.2; i++) strong = mix(strong, [0, 0, 0], 0.12);
  const onWhite = contrast(css(base), '#ffffff') >= 4.5;
  const onInk = contrast(css(base), css(ink)) >= 4.5;
  const brand = onWhite || onInk ? base : strong;
  return {
    '--brand': css(brand),
    '--brand-strong': css(strong),
    '--brand-soft': css(mix(base, [255, 255, 255], 0.88)),
    '--on-brand': contrast(css(brand), '#ffffff') >= 4.5 ? '#ffffff' : css(ink),
  };
}

export type Surface = 'light' | 'warm' | 'cool' | 'dark';
export interface Scheme {
  color: string;
  accent?: string;
  surface?: Surface;
}

/** Background tones (D-86). Dark reuses the kitchen screen's tested dark set (`.kds`). */
const SURFACES: Record<Exclude<Surface, 'light' | 'dark'>, Record<string, string>> = {
  warm: { '--paper': '#faf6ef', '--sunk': '#f1eadf', '--line': '#e5dccd', '--line-strong': '#8c7e68', '--ink': '#2a2118', '--muted': '#6b5d4c' },
  cool: { '--paper': '#f1f5fa', '--sunk': '#e3eaf3', '--line': '#d0dae6', '--line-strong': '#74849b', '--ink': '#122033', '--muted': '#4d5b70' },
};

/**
 * A restaurant's whole scheme as CSS variables (D-86): its colour (contrast-checked as `brandVars`), its accent for
 * highlights such as ratings, and the background tone. On the dark tone the colour is lightened until it reads on
 * the dark cards. Returns the variables and the class the root element needs.
 */
export function schemeVars(s: Scheme): { style: Record<string, string>; className: string } {
  const dark = s.surface === 'dark';
  const style: Record<string, string> = dark ? darkBrand(s.color) : brandVars(s.color);
  if (s.accent && /^#[0-9a-f]{6}$/i.test(s.accent)) {
    style['--saffron'] = s.accent;
    // Black or white, whichever reads better: one of them always passes AA.
    style['--on-saffron'] = contrast(s.accent, '#000000') >= contrast(s.accent, '#ffffff') ? '#000000' : '#ffffff';
  }
  if (s.surface === 'warm' || s.surface === 'cool') Object.assign(style, SURFACES[s.surface]);
  return { style, className: dark ? 'kds' : '' };
}

/** The scheme for a whole page: its own tones, and the dark set for the parts that are always dark (the kitchen). */
export function schemeCss(s: Scheme): string {
  const lines = (vars: Record<string, string>) => Object.entries(vars).map(([k, v]) => `${k}:${v};`).join('');
  return `:root{${lines(schemeVars(s).style)}}.kds.kds{${lines(schemeVars({ ...s, surface: 'dark' }).style)}}`;
}

function darkBrand(hex: string): Record<string, string> {
  const base = parse(hex);
  const card = '#0d1b36';
  let light = base;
  for (let i = 0; i < 14 && contrast(css(light), card) < 4.6; i++) light = mix(light, [255, 255, 255], 0.14);
  let strong = light;
  for (let i = 0; i < 8 && contrast(css(strong), card) < 7; i++) strong = mix(strong, [255, 255, 255], 0.14);
  return {
    '--brand': css(light),
    '--brand-strong': css(strong),
    '--brand-soft': css(mix(base, [13, 27, 54], 0.72)),
    '--on-brand': contrast(css(light), '#ffffff') >= 4.5 ? '#ffffff' : '#04122b',
  };
}
