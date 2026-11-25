import { describe, expect, it } from 'vitest';

import { envelope, parseDsn } from '@/core/logging/sentry';

const DSN = 'https://abc123def@o1.ingest.sentry.io/42';

describe('error reports', () => {
  it('reads a DSN and ignores anything else', () => {
    expect(parseDsn(DSN)).toEqual({ url: 'https://o1.ingest.sentry.io/api/42/envelope/', key: 'abc123def', dsn: DSN });
    for (const bad of [undefined, '', 'not a dsn', 'http://abc@host/1', 'https://host/1']) expect(parseDsn(bad)).toBeNull();
  });

  it('sends the error and identifiers, never people or contents', () => {
    const body = envelope(parseDsn(DSN)!, { message: 'request failed', error: { name: 'PgError', message: 'Failed query', cause: { message: 'duplicate key' } }, fields: { request_id: 'r1', org_id: 'o1', email: 'guest@example.com', note: 'extra spicy' } }, new Date('2026-11-25T10:00:00Z'), 'e'.repeat(32));
    const [head, item, event] = body.split('\n').map((l) => JSON.parse(l) as Record<string, unknown>);
    expect(head).toMatchObject({ event_id: 'e'.repeat(32), dsn: DSN });
    expect(item).toEqual({ type: 'event' });
    expect(event).toMatchObject({ level: 'error', tags: { request_id: 'r1', org_id: 'o1' }, exception: { values: [{ type: 'PgError', value: 'Failed query / duplicate key' }] } });
    expect(body).not.toContain('guest@example.com');
    expect(body).not.toContain('extra spicy');
  });
});
