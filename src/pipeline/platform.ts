import 'server-only';
import { writePlatformAudit } from '@/core/audit';
import { rawSql, withTx } from '@/core/db';
import { AppError, notFound } from '@/core/errors';
import { sizedFor } from '@/core/money';
import { storage } from '@/core/storage';
import { requireBranch, type BranchContext } from '@/core/tenant';
import { lastAction } from '@/modules/audit';
import { saveCategoryTx, saveItemTx } from '@/modules/menu';
import { findOrg, type PlatformActor } from '@/modules/platform';
import { MENU } from './demo/data';

/** Tables that never leave the system in an export: credentials and live link secrets. */
const NEVER_EXPORT = new Set(['staff_pins', 'table_qr_tokens', 'push_subscriptions', 'session_guests', 'outbox_events', 'realtime_signals']);

/**
 * Everything one restaurant owns, as newline-delimited JSON: `{"table": …, "row": …}` (§16, §12 danger zone).
 * Streams with a cursor so a large restaurant never has to fit in memory.
 */
export async function exportOrg(actor: PlatformActor, orgId: string): Promise<ReadableStream<Uint8Array>> {
  const org = await findOrg(orgId);
  if (!org) throw notFound('Restaurant not found');
  const sql = rawSql();
  const tables = await sql<{ name: string }[]>`
    select c.table_name as name from information_schema.columns c
    join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name and t.table_type = 'BASE TABLE'
    where c.table_schema = 'public' and c.column_name = 'org_id' order by 1`;
  const list = tables.map((t) => t.name).filter((n) => !NEVER_EXPORT.has(n));
  await withTx((tx) => writePlatformAudit(tx, actor, { action: 'org.export', entityType: 'organization', entityId: orgId, orgId, after: { tables: list.length } }));
  const enc = new TextEncoder();
  async function* lines() {
    yield `${JSON.stringify({ export: { restaurant: org!.name, slug: org!.slug, at: new Date().toISOString(), tables: list } })}\n`;
    for (const name of list) {
      for await (const rows of sql`select to_jsonb(x) as row from ${sql(name)} x where org_id = ${orgId}`.cursor(500)) {
        yield rows.map((r) => `${JSON.stringify({ table: name, row: r.row })}\n`).join('');
      }
    }
  }
  const it = lines();
  return new ReadableStream({
    async pull(c) {
      const { value, done } = await it.next();
      if (done) c.close();
      else c.enqueue(enc.encode(value));
    },
    async cancel() {
      await it.return(undefined);
    },
  });
}

/** Only a cancelled restaurant, exported after it was cancelled, confirmed by typing its code (§12). */
export async function deleteOrg(actor: PlatformActor, orgId: string, confirm: string): Promise<void> {
  const org = await findOrg(orgId);
  if (!org) throw notFound('Restaurant not found');
  if (org.isDemo) throw new AppError('VALIDATION', 'Reset the demo restaurant instead');
  if (org.status !== 'cancelled') throw new AppError('VALIDATION', 'Cancel the restaurant first');
  if (confirm !== org.slug) throw new AppError('VALIDATION', 'Type the restaurant code to confirm');
  const exported = await lastAction(orgId, 'org.export');
  if (!exported || Date.now() - exported.getTime() > 7 * 86_400_000) throw new AppError('VALIDATION', 'Export the data first');
  await withTx(async (tx) => {
    await writePlatformAudit(tx, actor, { action: 'org.delete', entityType: 'organization', entityId: orgId, before: { slug: org.slug, name: org.name } });
  });
  await rawSql()`select app.delete_cancelled_org(${orgId}::uuid)`;
  await storage().removePrefix(`org/${orgId}/`);
}

/** Starter categories and items for a café: a draft to edit, never published on its own (§12 step 5). */
export async function applyCafeTemplate(ctx: BranchContext): Promise<{ items: number }> {
  const b = requireBranch(ctx);
  let items = 0;
  await withTx(async (tx) => {
    for (const [n, c] of MENU.entries()) {
      const category = await saveCategoryTx(tx, b, { nameEn: c.en, nameUr: c.ur, sortOrder: n, schedule: c.schedule ?? null });
      for (const [k, it] of c.items.entries()) {
        await saveItemTx(
          tx,
          b,
          {
            categoryId: category.id,
            nameEn: it.en,
            nameUr: it.ur,
            basePricePaisa: sizedFor(it.price * 100, b.org.currency),
            spiceLevel: null,
            isVegetarian: null,
            containsEn: null,
            containsUr: null,
            tags: [],
            aliases: it.aliases ?? [],
            prepMinutesEstimate: null,
            sortOrder: n * 100 + k,
            variants: (it.sizes ?? []).map(([en, ur, price], x) => ({ nameEn: en, nameUr: ur, pricePaisa: sizedFor(price * 100, b.org.currency), isDefault: x === 0 })),
            modifierGroupIds: [],
          },
          new Date(),
        );
        items++;
      }
    }
  });
  return { items };
}
