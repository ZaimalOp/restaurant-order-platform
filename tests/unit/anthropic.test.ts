import { describe, expect, it } from 'vitest';

import { DEFAULT_MODEL, fallbackOptions } from '@/modules/ai/providers/anthropic';

describe('Claude adapter', () => {
  it('uses the cheapest model unless told otherwise', () => {
    expect(DEFAULT_MODEL).toBe('claude-haiku-5-5');
  });

  it('asks for server-side fallbacks only where the model has them', () => {
    expect(fallbackOptions('claude-haiku-5-5')).toEqual({});
    expect(fallbackOptions('claude-opus-5-5')).toEqual({ betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' });
    expect(fallbackOptions('claude-sonnet-5-5').fallbacks).toBe('default');
  });
});
