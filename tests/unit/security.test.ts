import { scrypt, randomBytes } from 'node:crypto';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';

import { hashSecret, verifySecret } from '@/core/auth/passwords';
import { monthlyFor, setupFor } from '@/modules/platform/client';

describe('secret hashing (security audit)', () => {
  it('new hashes use the stronger s2 settings, and old s1 hashes still verify', async () => {
    const h = await hashSecret('1234');
    expect(h.startsWith('s2$')).toBe(true);
    expect(await verifySecret('1234', h)).toBe(true);
    expect(await verifySecret('4321', h)).toBe(false);
    const salt = randomBytes(16);
    const key = (await promisify(scrypt)('1234', salt, 32)) as Buffer;
    const old = ['s1', salt.toString('base64url'), key.toString('base64url')].join('$');
    expect(await verifySecret('1234', old)).toBe(true);
    expect(await verifySecret('1234', null)).toBe(false);
  });
});

describe('plan prices (D-81)', () => {
  const growth = { monthlyFeePaisa: 999_900, setupFeePaisa: 1_000_000, branchFeePaisa: 399_900, includedBranches: 1, setupPerBranch: true };
  const chain = { monthlyFeePaisa: 0, setupFeePaisa: 1_000_000, branchFeePaisa: 699_900, includedBranches: 0, setupPerBranch: true };
  it('adds each branch beyond those included', () => {
    expect(monthlyFor(growth, 1)).toBe(999_900);
    expect(monthlyFor(growth, 3)).toBe(999_900 + 2 * 399_900);
    expect(monthlyFor(chain, 5)).toBe(5 * 699_900);
    expect(setupFor(growth, 2)).toBe(2_000_000);
    expect(setupFor({ ...growth, setupPerBranch: false }, 3)).toBe(1_000_000);
  });
});
