import 'server-only';
import sharp from 'sharp';

import { AppError } from '../errors';
import { randomToken } from '../ids';
import { assertOrgPath, MAX_UPLOAD_BYTES, storage } from './index';

export const IMAGE_SIZES = [320, 640, 1080] as const;
const OK_FORMATS = new Set(['jpeg', 'png', 'webp', 'heif', 'avif']);

/** Trusts the bytes, not the file name or the header the browser sent. */
export async function inspectImage(data: Buffer): Promise<{ format: string; width: number; height: number }> {
  if (data.length === 0 || data.length > MAX_UPLOAD_BYTES)
    throw new AppError('UPLOAD_REJECTED', 'File is empty or larger than 8 MB');
  try {
    const m = await sharp(data, { limitInputPixels: 60_000_000 }).metadata();
    if (!m.format || !OK_FORMATS.has(m.format) || !m.width || !m.height) throw new Error('not an accepted image');
    return { format: m.format, width: m.width, height: m.height };
  } catch {
    throw new AppError('UPLOAD_REJECTED', 'This file is not a photo we can read');
  }
}

/** Raw upload → checked → re-encoded WebP in three sizes (EXIF dropped) → public bucket. Returns the base path. */
export async function publishMenuImage(orgId: string, rawPath: string): Promise<string> {
  assertOrgPath(rawPath, orgId);
  const raw = await storage().read('private', rawPath);
  await inspectImage(raw);
  const base = `org/${orgId}/menu/${randomToken(12)}`;
  for (const width of IMAGE_SIZES) {
    const out = await sharp(raw).rotate().resize({ width, withoutEnlargement: true }).webp({ quality: 78 }).toBuffer();
    await storage().write('menu', `${base}-${width}.webp`, out, 'image/webp');
  }
  await storage().remove('private', [rawPath]);
  return base;
}

/** A photo of a bill or receipt (D-69): turned upright, at most 1,600 px, JPEG, EXIF (and its location) dropped. */
export async function storeReceiptImage(orgId: string, rawPath: string): Promise<string> {
  assertOrgPath(rawPath, orgId);
  const raw = await storage().read('private', rawPath);
  await inspectImage(raw);
  const out = await sharp(raw)
    .rotate()
    .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 80 })
    .toBuffer();
  const p = `org/${orgId}/receipts/${randomToken(12)}.jpg`;
  await storage().write('private', p, out, 'image/jpeg');
  await storage().remove('private', [rawPath]);
  return p;
}

/** Single re-encoded private image (payment QR). PNG keeps QR edges sharp. */
export async function storePrivateImage(orgId: string, rawPath: string, folder: string): Promise<string> {
  assertOrgPath(rawPath, orgId);
  const raw = await storage().read('private', rawPath);
  await inspectImage(raw);
  const out = await sharp(raw).rotate().resize({ width: 1000, withoutEnlargement: true }).png().toBuffer();
  const p = `org/${orgId}/${folder}/${randomToken(12)}.png`;
  await storage().write('private', p, out, 'image/png');
  await storage().remove('private', [rawPath]);
  return p;
}
