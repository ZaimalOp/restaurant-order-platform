import 'server-only';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';

import { env } from '../env';
import { AppError } from '../errors';
import { hmac, safeEqual } from '../ids';

/** `menu`: public images. `private`: menu-import uploads, payment QR images, raw uploads (§17 item 8). */
export type Bucket = 'menu' | 'private';
export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;

export interface UploadTarget {
  url: string;
  method: 'PUT';
  headers: Record<string, string>;
  path: string;
}

export interface StoragePort {
  key: string;
  /** The browser sends the file straight to storage, so the 4.5 MB request limit never applies (D-18). */
  createUpload(path: string, contentType: string): Promise<UploadTarget>;
  read(bucket: Bucket, path: string): Promise<Buffer>;
  write(bucket: Bucket, path: string, data: Buffer, contentType: string): Promise<void>;
  remove(bucket: Bucket, paths: string[]): Promise<void>;
  /** Everything under a restaurant's folder, in both buckets. */
  removePrefix(prefix: string): Promise<void>;
  publicUrl(path: string): string;
  signedUrl(path: string, ttlSeconds: number): Promise<string>;
}

/** Every stored path starts with org/{orgId}/ — checked on both write and sign. */
export function assertOrgPath(p: string, orgId: string): void {
  if (!p.startsWith(`org/${orgId}/`) || p.includes('..') || p.includes('\\')) throw new AppError('FORBIDDEN', 'Path outside the restaurant');
}

// ── Local files: development and rehearsals ─────────────────────────────────
function localPath(bucket: Bucket, p: string): string {
  const root = path.resolve(env().LOCAL_STORAGE_DIR, bucket);
  const full = path.resolve(root, p);
  if (!full.startsWith(root + path.sep)) throw new AppError('FORBIDDEN', 'Bad path');
  return full;
}
export function signLocal(kind: 'get' | 'put', p: string, exp: number): string {
  return hmac(env().GUEST_COOKIE_SECRET, `file:${kind}:${p}:${exp}`);
}
export function verifyLocal(kind: 'get' | 'put', p: string, exp: number, sig: string): boolean {
  return exp > Date.now() / 1000 && safeEqual(sig, signLocal(kind, p, exp));
}

export const localStorage: StoragePort = {
  key: 'local',
  async createUpload(p, contentType) {
    const exp = Math.floor(Date.now() / 1000) + 900;
    const q = new URLSearchParams({ p, exp: String(exp), sig: signLocal('put', p, exp) });
    return { url: `/api/files/upload?${q}`, method: 'PUT', headers: { 'content-type': contentType }, path: p };
  },
  async read(bucket, p) {
    try {
      return await readFile(localPath(bucket, p));
    } catch {
      throw new AppError('NOT_FOUND', 'File not found');
    }
  },
  async write(bucket, p, data) {
    const full = localPath(bucket, p);
    await mkdir(path.dirname(full), { recursive: true });
    await writeFile(full, data);
  },
  async remove(bucket, paths) {
    await Promise.all(paths.map((p) => rm(localPath(bucket, p), { force: true })));
  },
  async removePrefix(prefix) {
    for (const b of ['menu', 'private'] as const) await rm(localPath(b, prefix), { recursive: true, force: true });
  },
  publicUrl: (p) => `/api/files/menu/${p}`,
  async signedUrl(p, ttl) {
    const exp = Math.floor(Date.now() / 1000) + ttl;
    return `/api/files/private/${p}?${new URLSearchParams({ exp: String(exp), sig: signLocal('get', p, exp) })}`;
  },
};

// ── Supabase Storage ────────────────────────────────────────────────────────
function supabaseAdmin() {
  const e = env();
  return createClient(e.NEXT_PUBLIC_SUPABASE_URL!, e.SUPABASE_SECRET_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
}

export const supabaseStorage: StoragePort = {
  key: 'supabase',
  async createUpload(p, contentType) {
    const { data, error } = await supabaseAdmin().storage.from('private').createSignedUploadUrl(p);
    if (error || !data) throw new AppError('INTERNAL', `Upload could not be prepared: ${error?.message}`);
    return { url: data.signedUrl, method: 'PUT', headers: { 'content-type': contentType }, path: p };
  },
  async read(bucket, p) {
    const { data, error } = await supabaseAdmin().storage.from(bucket).download(p);
    if (error || !data) throw new AppError('NOT_FOUND', 'File not found');
    return Buffer.from(await data.arrayBuffer());
  },
  async write(bucket, p, data, contentType) {
    const { error } = await supabaseAdmin().storage.from(bucket).upload(p, data, { contentType, upsert: true, cacheControl: '31536000' });
    if (error) throw new AppError('INTERNAL', `File could not be saved: ${error.message}`);
  },
  async remove(bucket, paths) {
    if (paths.length) await supabaseAdmin().storage.from(bucket).remove(paths);
  },
  async removePrefix(prefix) {
    const clear = async (bucket: Bucket, folder: string): Promise<void> => {
      const { data } = await supabaseAdmin().storage.from(bucket).list(folder, { limit: 1000 });
      const files = (data ?? []).filter((f) => f.id).map((f) => `${folder}/${f.name}`);
      if (files.length) await supabaseAdmin().storage.from(bucket).remove(files);
      for (const f of (data ?? []).filter((x) => !x.id)) await clear(bucket, `${folder}/${f.name}`);
    };
    for (const b of ['menu', 'private'] as const) await clear(b, prefix.replace(/[/]$/, ''));
  },
  publicUrl: (p) => `${env().NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/menu/${p}`,
  async signedUrl(p, ttl) {
    const { data, error } = await supabaseAdmin().storage.from('private').createSignedUrl(p, ttl);
    if (error || !data) throw new AppError('NOT_FOUND', 'File not found');
    return data.signedUrl;
  },
};

export function storage(): StoragePort {
  return env().usesSupabase ? supabaseStorage : localStorage;
}
