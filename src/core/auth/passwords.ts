import 'server-only';
import { randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

export async function hashSecret(secret: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(secret, salt, 32);
  return `s1$${salt.toString('base64url')}$${key.toString('base64url')}`;
}

export async function verifySecret(secret: string, stored: string | null | undefined): Promise<boolean> {
  const [v, s, k] = (stored ?? 's1$AAAA$AAAA').split('$');
  if (v !== 's1') return false;
  const expected = Buffer.from(k, 'base64url');
  const key = await scrypt(secret, Buffer.from(s, 'base64url'), 32);
  return Boolean(stored) && key.length === expected.length && timingSafeEqual(key, expected);
}
