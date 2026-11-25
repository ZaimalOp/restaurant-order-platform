import { describe, expect, it } from 'vitest';

import { sslFor } from '@/core/db/ssl';

describe('database encryption', () => {
  it('is always on for another machine and off for this one', () => {
    expect(sslFor('postgres://u:p@aws-0-ap-south-1.pooler.supabase.com:6543/postgres')).toBe('require');
    expect(sslFor('postgres://u:p@aws-0-ap-south-1.pooler.supabase.com:6543/postgres?sslmode=disable')).toBe('require');
    expect(sslFor('postgres://localhost.evil.example/postgres')).toBe('require');
    expect(sslFor('postgres://postgres:p@127.0.0.1:54329/dev')).toBe(false);
    expect(sslFor('postgres://postgres:p@localhost:54329/dev')).toBe(false);
  });
});
