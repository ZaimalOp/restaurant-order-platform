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
