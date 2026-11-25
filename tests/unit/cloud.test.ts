import { describe, expect, it } from 'vitest';

import { addressProblem } from '../../scripts/lib-cloud';

const want = { port: '6543', projectUrl: 'https://abcdefghijklmnopqrst.supabase.co', siteRegion: 'bom1' };
const address = (over: { ref?: string; region?: string; port?: string; password?: string } = {}) =>
  `postgresql://postgres.${over.ref ?? 'abcdefghijklmnopqrst'}:${over.password ?? 'made0up'}@aws-1-${over.region ?? 'ap-south-1'}.pooler.supabase.com:${over.port ?? '6543'}/postgres`;

describe('pasted database addresses', () => {
  it('accepts the right one', () => {
    expect(addressProblem(address(), want)).toBeNull();
    expect(addressProblem(address({ region: 'ap-northeast-1' }), { ...want, siteRegion: 'hnd1' })).toBeNull();
  });

  it('says what is wrong, without repeating the password', () => {
    for (const password of ['[YOUR-PASSWORD]', '[YOUR-DATABASE-PASSWORD]', '[made0up]']) expect(addressProblem(address({ password }), want)).toContain('square brackets');
    expect(addressProblem(address({ port: '5432' }), want)).toContain('port 6543');
    expect(addressProblem(address({ ref: 'zzzzzzzzzzzzzzzzzzzz' }), want)).toContain('different Supabase project');
    expect(addressProblem(address({ region: 'ap-northeast-1' }), want)).toContain('ap-northeast-1');
    expect(addressProblem('postgresql://postgres:a#b@c:d', want)).toContain('not a valid address');
    expect(addressProblem('postgresql://postgres:x@127.0.0.1:54329/dev', want)).toContain('local database');
    expect(addressProblem(address({ region: 'ap-northeast-1' }), want)).not.toContain('made0up');
  });
});
