import { describe, expect, it } from 'vitest';

import { formatMessage } from '@/core/i18n/format';

describe('formatMessage (D-71)', () => {
  it('fills names and plurals, with # as the number, and nested names inside a branch', () => {
    expect(
      formatMessage('Sales {sales}, {bills, plural, one {# bill} other {# bills}}', { sales: 'Rs 10', bills: 1 }, 'en'),
    ).toBe('Sales Rs 10, 1 bill');
    expect(
      formatMessage('{n, plural, =0 {none} one {# item} other {# items by {who}}}', { n: 3, who: 'Ali' }, 'en'),
    ).toBe('3 items by Ali');
    expect(formatMessage('{n, plural, =0 {none} other {#}}', { n: 0 }, 'en')).toBe('none');
    expect(formatMessage('{n, plural, one {# دن} other {# دن}} باقی', { n: 2 }, 'ur')).toBe('2 دن باقی');
    expect(formatMessage('no {missing} here', {}, 'en')).toBe('no {missing} here');
  });
});
