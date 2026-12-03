import { describe, expect, it } from 'vitest';

import { contrast, schemeVars } from '@/core/client/color';

describe('restaurant colour schemes (D-86)', () => {
  it('keeps the colour readable on every background, even a dark colour on the dark tone', () => {
    for (const color of ['#0b1a33', '#2d2d2d', '#7b2d8b', '#ffe14d', '#1766d6']) {
      const light = schemeVars({ color, surface: 'light' }).style;
      expect(contrast(light['--brand-strong'], '#ffffff')).toBeGreaterThanOrEqual(4.5);
      expect(contrast(light['--brand'], light['--on-brand'])).toBeGreaterThanOrEqual(4.5);
      const dark = schemeVars({ color, surface: 'dark' });
      expect(dark.className).toBe('kds');
      expect(contrast(dark.style['--brand'], '#0d1b36')).toBeGreaterThanOrEqual(4.5);
      expect(contrast(dark.style['--brand'], dark.style['--on-brand'])).toBeGreaterThanOrEqual(4.5);
    }
  });
  it('sets the accent and the warm or cool background', () => {
    const warm = schemeVars({ color: '#c0392b', accent: '#f5b041', surface: 'warm' }).style;
    expect(warm['--saffron']).toBe('#f5b041');
    expect(warm['--paper']).toBe('#faf6ef');
    expect(schemeVars({ color: '#c0392b', accent: 'nope' }).style['--saffron']).toBeUndefined();
  });
});
