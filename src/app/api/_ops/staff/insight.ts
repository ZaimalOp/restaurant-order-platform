import { z } from 'zod';

import { rateLimit } from '@/core/ratelimit';
import { branchComparison, exportCsv, report, today, insights } from '@/modules/analytics';
import { deleteFaq, getImportJob, listFaq, listImportJobs, saveFaq, usageSummary, type ImportRow } from '@/modules/ai';
import { listAudit } from '@/modules/audit';
import { listStations } from '@/modules/menu';
import { pushPublicKey, subscribePush } from '@/modules/notifications';
import { applyMenuImport, startMenuImport } from '@/pipeline/import';
import { overdueTickets } from '@/pipeline/views';
import { branchOp, orgOp } from '../../_lib/op';

const id = z.uuid();
const none = z.object({}).optional();
const range = z
  .object({ from: z.iso.date(), to: z.iso.date() })
  .refine((r) => r.from <= r.to, 'From must be before to')
  .refine((r) => Date.parse(r.to) - Date.parse(r.from) <= 400 * 86_400_000, 'At most 400 days');
const paisa = z.number().int().nonnegative().max(1_000_000_00);
const importRow: z.ZodType<ImportRow> = z.object({
  key: z.string().max(20),
  include: z.boolean(),
  category: z.string().trim().min(1).max(80),
  nameEn: z.string().trim().max(120),
  nameUr: z.string().trim().max(120).nullable(),
  urduIsDraft: z.boolean(),
  description: z.string().trim().max(500).nullable(),
  pricePaisa: paisa.nullable(),
  variants: z.array(z.object({ nameEn: z.string().trim().min(1).max(60), pricePaisa: paisa.nullable() })).max(12),
  lowConfidence: z.array(z.string()).max(8),
  duplicateOf: z.string().nullable(),
  stationId: id.nullable(),
});

/** Reports, audit, AI settings, menu import, push. */
export const insightOps = {
  'reports.today': branchOp({ kind: 'query', permission: 'analytics.view', module: 'analytics', input: none, run: async (ctx) => ({ ...(await today(ctx)), overdueTickets: await overdueTickets(ctx) }) }),
  'reports.range': branchOp({ kind: 'query', permission: 'analytics.view', module: 'analytics', input: range, run: (ctx, i) => report(ctx, i.from, i.to) }),
  'reports.insights': branchOp({ kind: 'query', permission: 'analytics.view', module: 'analytics', input: range, run: (ctx, i) => insights(ctx, i.from, i.to) }),
  'reports.branches': orgOp({ kind: 'query', permission: 'analytics.view', module: 'analytics', input: range, run: (ctx, i) => branchComparison(ctx, i.from, i.to) }),
  'reports.export': branchOp({ kind: 'query', permission: 'analytics.export', module: 'analytics', input: z.object({ kind: z.enum(['days', 'items']), from: z.iso.date(), to: z.iso.date() }), run: async (ctx, i) => ({ csv: await exportCsv(ctx, i.kind, i.from, i.to) }) }),
  'audit.list': orgOp({
    kind: 'query',
    permission: 'audit.view',
    input: z.object({ action: z.string().max(60).optional(), text: z.string().max(60).optional(), before: z.iso.datetime().optional() }).optional(),
    run: (ctx, i) => listAudit(ctx, { action: i?.action, text: i?.text, before: i?.before ? new Date(i.before) : undefined }),
  }),

  'ai.get': branchOp({ kind: 'query', permission: 'settings.ai.edit', input: none, run: async (ctx) => ({ faq: await listFaq(ctx), usage: await usageSummary(ctx) }) }),
  'ai.saveFaq': branchOp({
    kind: 'command',
    permission: 'settings.ai.edit',
    input: z.object({
      id: id.optional(),
      branchOnly: z.boolean().default(false),
      questionEn: z.string().trim().min(3).max(200),
      answerEn: z.string().trim().min(1).max(600),
      questionUr: z.string().trim().max(200).nullish(),
      answerUr: z.string().trim().max(600).nullish(),
      tags: z.array(z.string().trim().min(1).max(30)).max(12).default([]),
      active: z.boolean().default(true),
    }),
    refs: { id: 'faq' },
    run: async (ctx, i) => ({ id: (await saveFaq(ctx, i)).id }),
  }),
  'ai.deleteFaq': branchOp({ kind: 'command', permission: 'settings.ai.edit', input: z.object({ id }), refs: { id: 'faq' }, run: (ctx, i) => deleteFaq(ctx, i.id) }),

  'import.list': branchOp({ kind: 'query', permission: 'ai.menu_import', module: 'menu_import', input: none, run: (ctx) => listImportJobs(ctx) }),
  'import.get': branchOp({
    kind: 'query',
    permission: 'ai.menu_import',
    module: 'menu_import',
    input: z.object({ jobId: id }),
    refs: { jobId: 'importJob' },
    run: async (ctx, i) => {
      const [job, stations] = await Promise.all([getImportJob(ctx, i.jobId), listStations(ctx)]);
      return { id: job.id, status: job.status, error: job.error, rows: (job.extracted ?? []) as ImportRow[], stations: stations.map((s) => ({ id: s.id, name: s.name })) };
    },
  }),
  'import.start': branchOp({
    kind: 'command',
    permission: 'ai.menu_import',
    module: 'menu_import',
    input: z.object({ paths: z.array(z.string().max(300)).min(1).max(10) }),
    run: async (ctx, i) => {
      await rateLimit('menuImportPerOrg', ctx.orgId);
      return startMenuImport(ctx, i.paths);
    },
  }),
  'import.apply': branchOp({
    kind: 'command',
    permission: 'ai.menu_import',
    module: 'menu_import',
    input: z.object({ jobId: id, rows: z.array(importRow).min(1).max(500) }),
    refs: { jobId: 'importJob' },
    run: (ctx, i) => applyMenuImport(ctx, i.jobId, i.rows),
  }),

  'push.key': branchOp({ kind: 'query', permission: 'task.view', flag: 'service.web_push', input: none, run: async () => ({ key: pushPublicKey() }) }),
  'push.subscribe': branchOp({
    kind: 'command',
    permission: 'task.view',
    flag: 'service.web_push',
    input: z.object({ endpoint: z.url().max(600).refine((u) => u.startsWith('https://'), 'https only'), keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }) }),
    run: (ctx, i) => subscribePush(ctx, i),
  }),
};
