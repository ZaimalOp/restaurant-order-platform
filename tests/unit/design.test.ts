import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { contrast, schemeVars } from '@/core/client/color';
import * as D from '@/modules/config/client';

const { DEFAULT_DESIGN, designSchema, readDesign, STYLE_KEYS, STYLES, withStyle } = D;
const typed: D.Design = {
  ...DEFAULT_DESIGN,
  banner: { ...DEFAULT_DESIGN.banner, kind: 'photo', photo: 'org/photo', greeting: { en: 'Salam', ur: 'سلام' } },
  notice: { on: true, text: { en: 'Closed on Monday', ur: '' } },
  thanks: { en: 'Come again', ur: '' },
  links: { ...DEFAULT_DESIGN.links, instagram: 'mycafe' },
  tableCard: { design: 'classic', headline: { en: 'Hungry?', ur: '' } },
  kitchen: { theme: 'light', text: 'huge' },
};

describe('the restaurant’s own look (D-92)', () => {
  it('a restaurant that chose nothing keeps the look it had', () => {
    expect(readDesign(undefined)).toEqual({ value: DEFAULT_DESIGN, problems: [] });
    expect(designSchema.parse(DEFAULT_DESIGN)).toEqual(DEFAULT_DESIGN);
    const css = D.designCss(DEFAULT_DESIGN);
    expect(css).not.toMatch(/font-size|radius|--r-|--card-|--tag-|line-height/);
    expect(D.kitchenCss(DEFAULT_DESIGN.kitchen)).toBe('');
  });

  it('one damaged or unknown part falls back alone; the rest stays', () => {
    const { value, problems } = readDesign({ ...typed, font: 'comic', menu: { ...typed.menu, layout: 'grid', tabs: 7 }, later: true });
    expect(value.font).toBe('modern');
    expect(value.menu).toMatchObject({ layout: 'grid', tabs: 'pills' });
    expect(value.links.instagram).toBe('mycafe');
    expect(value.banner.greeting.ur).toBe('سلام');
    expect(problems.length).toBeGreaterThan(0);
  });

  it('a style changes the look and never the words, links, photo, notice or kitchen', () => {
    for (const key of STYLE_KEYS) {
      const d = withStyle(typed, key);
      expect(designSchema.parse(d)).toEqual(d);
      expect(d.style).toBe(key);
      expect([d.notice, d.thanks, d.links, d.kitchen]).toEqual([typed.notice, typed.thanks, typed.links, typed.kitchen]);
      expect([d.banner.kind, d.banner.photo, d.banner.greeting, d.tableCard.headline]).toEqual(['photo', 'org/photo', typed.banner.greeting, typed.tableCard.headline]);
    }
    const back = D.standardLook(withStyle(typed, 'grill'));
    expect(back).toMatchObject({ style: null, font: 'modern', menu: { layout: 'list' }, links: typed.links, kitchen: typed.kitchen });
    // Two styles in a row leave nothing of the first behind.
    expect(withStyle(withStyle(DEFAULT_DESIGN, 'desi'), 'fresh')).toEqual(withStyle(DEFAULT_DESIGN, 'fresh'));
  });

  it('every style is easy to read', () => {
    for (const key of STYLE_KEYS) {
      const { color, accent, surface } = STYLES[key];
      const s = schemeVars({ color, accent, surface }).style;
      expect(contrast(s['--brand'], s['--on-brand']), `${key} buttons`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(s['--saffron'], s['--on-saffron']), `${key} labels`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(s['--brand-strong'], surface === 'dark' ? '#0d1b36' : '#ffffff'), `${key} prices`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('guests get the notice only while it is on, and never the photo’s file path', () => {
    expect(D.guestDesign(typed).notice).toEqual(typed.notice.text);
    expect(D.guestDesign({ ...typed, notice: { ...typed.notice, on: false } }).notice).toBeNull();
    expect(JSON.stringify(D.guestDesign(typed))).not.toContain('org/photo');
  });

  it('own words win in their language only', () => {
    expect(D.own({ en: 'Salam', ur: '' }, 'en', 'Hello')).toBe('Salam');
    expect(D.own({ en: 'Salam', ur: '' }, 'ur', 'ہیلو')).toBe('ہیلو');
  });

  it('every choice has a name in both languages', () => {
    const lists = { fonts: D.FONTS, urduFonts: D.URDU_FONTS, cornerKinds: D.CORNERS, textSizes: D.TEXT_SIZES, cardKinds: D.CARDS, logoShapes: D.LOGO_SHAPES, headerShows: D.HEADER_SHOWS, headerTones: D.HEADER_TONES, banners: D.BANNERS, patterns: D.PATTERNS, bannerSizes: D.BANNER_SIZES, layouts: D.LAYOUTS, tabStyles: D.TAB_STYLES, cardDesigns: D.TABLE_CARDS, kitchenThemes: D.KITCHEN_THEMES, kitchenTexts: D.KITCHEN_TEXTS, styles: STYLE_KEYS, links: D.LINK_KINDS, linkWrong: D.LINK_KINDS, linkExample: D.LINK_KINDS };
    for (const l of ['en', 'ur']) {
      const look = (JSON.parse(readFileSync(`messages/${l}/admin.json`, 'utf8')) as { look: Record<string, Record<string, unknown>> }).look;
      for (const [group, keys] of Object.entries(lists)) expect(Object.keys(look[group]).sort(), `${l} ${group}`).toEqual([...keys].sort());
    }
  });
});

describe('the restaurant’s links (D-92)', () => {
  const ok: [D.LinkKind, string, string, string][] = [
    ['website', 'www.mycafe.com', 'https://www.mycafe.com/', 'https://www.mycafe.com/'],
    ['website', 'http://mycafe.com/menu', 'http://mycafe.com/menu', 'http://mycafe.com/menu'],
    ['instagram', '@my.cafe', 'my.cafe', 'https://www.instagram.com/my.cafe'],
    ['instagram', 'https://www.instagram.com/mycafe/?hl=en', 'mycafe', 'https://www.instagram.com/mycafe'],
    ['facebook', 'https://www.facebook.com/profile.php?id=100012345', '100012345', 'https://www.facebook.com/100012345'],
    ['tiktok', 'tiktok.com/@mycafe', 'mycafe', 'https://www.tiktok.com/@mycafe'],
    ['whatsapp', '+92 300 1234567', '+923001234567', 'https://wa.me/923001234567'],
    ['whatsapp', 'https://wa.me/923001234567', '+923001234567', 'https://wa.me/923001234567'],
    ['phone', '(042) 123-4567', '0421234567', 'tel:0421234567'],
  ];
  it.each(ok)('%s: %s', (kind, input, clean, href) => {
    expect(D.cleanLink(kind, input)).toBe(clean);
    expect(D.cleanLink(kind, clean)).toBe(clean);
    expect(D.linkHref(kind, clean)).toBe(href);
  });
  it.each([
    ['website', 'javascript:alert(1)'],
    ['website', 'data:text/html,x'],
    ['website', 'https://bank.com@evil.example'],
    ['website', 'my cafe'],
    ['instagram', 'https://evil.example/mycafe'],
    ['instagram', 'https://instagram.com.evil.example/mycafe'],
    ['facebook', 'a/../b'],
    ['whatsapp', '0300 1234567'],
    ['phone', 'call us'],
  ] as [D.LinkKind, string][])('refuses %s: %s', (kind, input) => {
    expect(D.cleanLink(kind, input)).toBeNull();
    expect(designSchema.safeParse({ ...DEFAULT_DESIGN, links: { ...DEFAULT_DESIGN.links, [kind]: input } }).success).toBe(false);
  });
});
