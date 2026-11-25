import 'server-only';
import { writeAudit } from '@/core/audit';
import { withTx } from '@/core/db';
import { AppError } from '@/core/errors';
import { log } from '@/core/logging';
import { emit } from '@/core/outbox';
import { assertOrgPath, MAX_UPLOAD_BYTES, storage } from '@/core/storage';
import { inspectImage } from '@/core/storage/images';
import type { BranchContext } from '@/core/tenant';
import { clock } from '@/core/time';
import { createImportJob, extractMenu, getImportJob, setImportJob, type ImportRow } from '@/modules/ai';
import { loadCatalogue, saveCategoryTx, saveItemTx, setRouteTx } from '@/modules/menu';
import sharp from 'sharp';

/** Upload → background extraction → review → apply as drafts. Publishing stays a separate human step (§13.9). */
export async function startMenuImport(ctx: BranchContext, paths: string[]): Promise<{ jobId: string }> {
  if (paths.length < 1 || paths.length > 10) throw new AppError('VALIDATION', '1 to 10 files');
  paths.forEach((p) => assertOrgPath(p, ctx.orgId));
  return withTx(async (tx) => {
    const job = await createImportJob(tx, ctx, paths);
    await emit(tx, ctx, 'menu_import.start', { jobId: job.id });
    return { jobId: job.id };
  });
}

/** Outbox handler body. A failure is stored on the job, so the person sees it and can try again. */
export async function runMenuImport(ctx: BranchContext, jobId: string): Promise<void> {
  const { db } = await import('@/core/db');
  const job = await getImportJob(ctx, jobId);
  if (job.status !== 'uploaded' && job.status !== 'extracting') return;
  await setImportJob(db(), ctx, jobId, { status: 'extracting' });
  try {
    const files: Parameters<typeof extractMenu>[1] = [];
    for (const p of job.sourcePaths) {
      const raw = await storage().read('private', p);
      if (raw.length > MAX_UPLOAD_BYTES) throw new AppError('UPLOAD_REJECTED', 'A file is larger than 8 MB');
      if (raw.subarray(0, 5).toString('latin1') === '%PDF-') files.push({ data: raw, mediaType: 'application/pdf' });
      else {
        await inspectImage(raw);
        files.push({ data: await sharp(raw).rotate().resize({ width: 2000, height: 2000, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer(), mediaType: 'image/jpeg' });
      }
    }
    const rows = await extractMenu(ctx, files);
    await setImportJob(db(), ctx, jobId, { status: 'review', extracted: rows, error: null });
  } catch (e) {
    log.warn('menu import failed', { org_id: ctx.orgId, branch_id: ctx.branchId, job: jobId, error: e });
    await setImportJob(db(), ctx, jobId, { status: 'failed', error: e instanceof Error ? e.message.slice(0, 300) : 'failed' });
  }
}

export async function applyMenuImport(ctx: BranchContext, jobId: string, rows: ImportRow[]): Promise<{ categories: number; items: number }> {
  const chosen = rows.filter((r) => r.include && r.nameEn.trim());
  if (!chosen.length) throw new AppError('VALIDATION', 'Choose at least one item');
  const unpriced = chosen.find((r) => r.pricePaisa === null && !r.variants.some((v) => v.pricePaisa !== null));
  if (unpriced) throw new AppError('VALIDATION', 'Every item needs a price', { item: unpriced.nameEn });
  return withTx(async (tx) => {
    const job = await getImportJob(ctx, jobId, tx);
    if (job.status !== 'review') throw new AppError('CONFLICT', 'This import is not ready or was already applied');
    const cat = await loadCatalogue(ctx, tx);
    const byName = new Map(cat.categories.map((c) => [c.nameEn.toLowerCase(), c.id]));
    let categories = 0;
    let sort = cat.items.length;
    for (const r of chosen) {
      const key = r.category.trim().toLowerCase();
      if (!byName.has(key)) {
        const made = await saveCategoryTx(tx, ctx, { nameEn: r.category.trim(), sortOrder: cat.categories.length + categories });
        byName.set(key, made.id);
        categories++;
      }
      const priced = r.variants.filter((v) => v.pricePaisa !== null).map((v) => ({ nameEn: v.nameEn, pricePaisa: v.pricePaisa as number }));
      const item = await saveItemTx(
        tx,
        ctx,
        {
          categoryId: byName.get(key)!,
          nameEn: r.nameEn.trim(),
          nameUr: r.nameUr,
          urduIsDraft: r.urduIsDraft,
          descriptionEn: r.description,
          basePricePaisa: r.pricePaisa ?? Math.min(...priced.map((v) => v.pricePaisa)),
          variants: priced,
          modifierGroupIds: [],
          sortOrder: sort++,
        },
        clock.now(),
      );
      if (r.stationId) await setRouteTx(tx, ctx, { itemId: item.id, stationId: r.stationId });
    }
    await setImportJob(tx, ctx, jobId, { status: 'applied', extracted: rows, appliedAt: clock.now() });
    await writeAudit(tx, ctx, { action: 'menu_import.apply', entityType: 'import_job', entityId: jobId, after: { categories, items: chosen.length } });
    return { categories, items: chosen.length };
  });
}
