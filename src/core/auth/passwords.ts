import 'server-only';
import { randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCb) as (
  pw: string,
  salt: Buffer,
  len: number,
  opts?: { N: number; r: number; p: number; maxmem: number },
) => Promise<Buffer>;
/** s2 (security audit 2026-12-03): scrypt N=2^15, r=8, p=1 (32 MB). s1, Node's lighter defaults, is still read. */
const S2 = { N: 32_768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

export async function hashSecret(secret: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(secret, salt, 32, S2);
  return `s2$${salt.toString('base64url')}$${key.toString('base64url')}`;
}

export async function verifySecret(secret: string, stored: string | null | undefined): Promise<boolean> {
  const [v, s, k] = (stored ?? 's2$AAAA$AAAA').split('$');
  if (v !== 's1' && v !== 's2') return false;
  const expected = Buffer.from(k, 'base64url');
  const key = await scrypt(secret, Buffer.from(s, 'base64url'), 32, v === 's2' ? S2 : undefined);
  return Boolean(stored) && key.length === expected.length && timingSafeEqual(key, expected);
}
