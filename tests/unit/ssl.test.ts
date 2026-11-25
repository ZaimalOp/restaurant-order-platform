import { describe, expect, it } from 'vitest';

import { cleanDatabaseUrl, sslFor } from '@/core/db/ssl';

describe('database encryption', () => {
  it('is always on for another machine and off for this one', () => {
    expect(sslFor('postgres://u:p@aws-0-ap-south-1.pooler.supabase.com:6543/postgres')).toBe('require');
    expect(sslFor('postgres://u:p@aws-0-ap-south-1.pooler.supabase.com:6543/postgres?sslmode=disable')).toBe('require');
    expect(sslFor('postgres://localhost.evil.example/postgres')).toBe('require');
    expect(sslFor('postgres://postgres:p@127.0.0.1:54329/dev')).toBe(false);
    expect(sslFor('postgres://postgres:p@localhost:54329/dev')).toBe(false);
  });

  it('forgives the usual slips when an address is pasted', () => {
    const good = 'postgresql://postgres.abc:a%40b%23c@aws-1-ap-northeast-1.pooler.supabase.com:6543/postgres';
    for (const pasted of [good, ` ${good}\n`, `"${good}"`, `DATABASE_URL=${good}`, good.replace('a%40b%23c', '[a@b#c]'), good.replace('a%40b%23c', 'a@b#c')]) {
      expect(cleanDatabaseUrl(pasted)).toBe(good);
    }
    expect(cleanDatabaseUrl('postgres://postgres:p@127.0.0.1:54329/dev')).toBe('postgres://postgres:p@127.0.0.1:54329/dev');
  });
});
