import { z } from 'zod';

import sharp from 'sharp';

import { AppError, notFound } from '@/core/errors';
import { canSendEmail } from '@/core/email';
import { rateLimit } from '@/core/ratelimit';
import { canSendWhatsApp } from '@/core/whatsapp';
import { assertOrgPath, storage } from '@/core/storage';
import { storeReceiptImage } from '@/core/storage/images';
import { readReceipt, readSupplierBill } from '@/modules/ai';
import { addDays, businessDayRange } from '@/core/time';
import { env } from '@/core/env';
import { staffId } from '@/core/tenant';
import { alertsFor, dailyDigest, forecast, menuCoach, priceHistory, profit } from '@/modules/analytics';
import { summaryRecipients } from '@/modules/identity';
import { digestText, sendDigestTo, summaryDay } from '@/pipeline/digest';
import {
  addExpense,
  expenseCategoryList,
  getExpense,
  listExpenses,
  listRecurring,
  PAY_WAY_KEYS,
  postDueRecurring,
  saveExpenseCategory,
  saveRecurring,
  setExpenseCategoryArchived,
  updateExpense,
  voidExpense,
} from '@/modules/expenses';
import {
  addPurchase,
  addSupplierPayment,
  countStock,
  listPurchases,
  purchaseReceipt,
  listSuppliers,
  saveSupplier,
  setSupplierArchived,
  STOCK_MOVES,
  stockLedger,
  stockOverview,
  supplierBalances,
  supplierStatement,
  voidPurchase,
  voidSupplierPayment,
} from '@/modules/inventory';
import { branchOp } from '../../_lib/op';

const id = z.uuid();
const day = z.iso.date();
const range = z
  .object({ from: day, to: day })
  .refine((r) => r.from <= r.to, 'From must be before to')
  .refine((r) => Date.parse(r.to) - Date.parse(r.from) <= 400 * 86_400_000, 'At most 400 days');
const amount = z.number().int().min(1).max(1_000_000_000);
const optText = (n: number) => z.string().trim().max(n).nullish();
const reason = z.string().trim().min(1).max(200);
const key = z.string().min(8).max(80);
const payWay = z.enum(PAY_WAY_KEYS);
const expense = z.object({
  categoryId: id,
  amountPaisa: amount,
  spentOn: day,
  payWay,
  payee: optText(120),
  note: optText(300),
});
/** A raw upload (from upload.start with purpose "receipt") to keep as this record's receipt photo (D-69). */
const upload = z
  .string()
  .max(200)
  .regex(/^org\/[0-9a-f-]{36}\/uploads\/receipt\/[A-Za-z0-9_-]+$/)
  .nullish();
const keep = async (orgId: string, raw: string | null | undefined) => (raw ? storeReceiptImage(orgId, raw) : undefined);
/** A short-lived link to a receipt photo: private storage, never a public address. */
const receiptLink = async (path: string | null) => {
  if (!path) throw notFound('No receipt photo');
  return { url: await storage().signedUrl(path, 300) };
};

/** A receipt or bill photo the person just uploaded, checked and made small enough for the AI to read. */
async function receiptPhoto(ctx: { orgId: string }, path: string): Promise<{ data: Buffer; mediaType: 'image/jpeg' }> {
  assertOrgPath(path, ctx.orgId);
  if (!path.startsWith(`org/${ctx.orgId}/uploads/receipt/`)) throw new AppError('FORBIDDEN', 'Not a receipt upload');
  await rateLimit('receiptReadPerOrg', ctx.orgId);
  const raw = await storage().read('private', path);
  const data = await sharp(raw, { limitInputPixels: 60_000_000 })
    .rotate()
    .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 85 })
    .toBuffer()
    .catch(() => {
      throw new AppError('UPLOAD_REJECTED', 'This file is not a photo we can read');
    });
  return { data, mediaType: 'image/jpeg' };
}

/** A CSV cell: quoted, with formula characters neutralised so a spreadsheet never runs it. */
const cell = (v: unknown) => {
  const s = String(v ?? '');
  return `"${(/^[=+\-@]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
};

/** The back office (D-68): profit, expenses, suppliers, supplier bills and stock counts. */
export const officeOps = {
  /** Advice per dish: raise a costly price, promote, rework or keep (D-75). */
  'office.coach': branchOp({
    kind: 'query',
    permission: 'finance.manage',
    input: range,
    run: (ctx, i) => menuCoach(ctx, i.from, i.to),
  }),
  /** What a coming day will probably sell and need, and what to buy for it (D-73). */
  'office.forecast': branchOp({
    kind: 'query',
    permission: 'finance.manage',
    module: 'inventory',
    input: z.object({ date: day, days: z.number().int().min(1).max(7).default(1) }),
    run: async (ctx, i) => forecast(ctx, i.date, i.days),
  }),
  /** Anything that looks wrong in a period (D-71): unpaid tables closed, voids, discounts, refunds, missing stock. */
  'office.alerts': branchOp({
    kind: 'query',
    permission: 'finance.manage',
    input: range,
    run: async (ctx, i) => ({ alerts: await alertsFor(ctx, i.from, i.to) }),
  }),
  /** One day's morning summary, as the owner gets it (D-71). */
  'office.digest': branchOp({
    kind: 'query',
    permission: 'finance.manage',
    // Without a date: the day the morning summary is about (yesterday's business day, not the calendar's).
    input: z.object({ date: day.nullish() }),
    run: async (ctx, i) => {
      const d = await dailyDigest(ctx, i.date ?? summaryDay(ctx));
      return {
        digest: d,
        text: await digestText(d, {
          restaurant: ctx.org.name,
          branch: ctx.branch.name,
          product: env().NEXT_PUBLIC_PRODUCT_NAME,
          currency: ctx.org.currency,
        }),
        // Which ways out this site has (D-70, D-76): the screen says when one still needs setting up.
        channels: { email: canSendEmail(), whatsapp: canSendWhatsApp() },
      };
    },
  }),
  /** Sends a day's summary to the person asking, to see how it arrives; it does not count as the day's summary. */
  'office.digestTest': branchOp({
    kind: 'command',
    permission: 'finance.manage',
    input: z.object({ date: day }),
    run: async (ctx, i) => {
      const me = staffId(ctx);
      if (!me) throw new AppError('FORBIDDEN');
      const mine = (await summaryRecipients(ctx.orgId, ctx.branchId)).find((p) => p.userId === me);
      return sendDigestTo(ctx, i.date, { userId: me, email: mine?.email ?? null, phone: mine?.phone ?? null });
    },
  }),
  'office.summary': branchOp({
    kind: 'query',
    permission: 'finance.manage',
    input: range,
    run: (ctx, i) => profit(ctx, i.from, i.to),
  }),

  // ── Expenses ─────────────────────────────────────────────────────────────
  'expenses.list': branchOp({
    kind: 'query',
    permission: 'finance.manage',
    input: range,
    run: async (ctx, i) => {
      const [expenses, categories, recurring] = await Promise.all([
        listExpenses(ctx, i.from, i.to),
        expenseCategoryList(ctx),
        listRecurring(ctx),
      ]);
      return { expenses: expenses.map(({ idempotencyKey: _, ...e }) => e), categories, recurring };
    },
  }),
  'expenses.add': branchOp({
    kind: 'command',
    permission: 'finance.manage',
    input: expense.extend({ idempotencyKey: key, receiptUpload: upload }),
    refs: { categoryId: 'expenseCategory' },
    run: async (ctx, i) => ({
      id: (await addExpense(ctx, { ...i, receiptPath: await keep(ctx.orgId, i.receiptUpload) })).id,
    }),
  }),
  'expenses.update': branchOp({
    kind: 'command',
    permission: 'finance.manage',
    input: expense.extend({ id, receiptUpload: upload, removeReceipt: z.boolean().optional() }),
    refs: { id: 'expense', categoryId: 'expenseCategory' },
    run: async (ctx, i) => {
      const before = await getExpense(ctx, i.id);
      const receiptPath = i.receiptUpload ? await keep(ctx.orgId, i.receiptUpload) : i.removeReceipt ? null : undefined;
      const row = await updateExpense(ctx, i.id, { ...i, receiptPath });
      // The photo it replaced goes; a failed clean-up never fails the save.
      if (receiptPath !== undefined && before.receiptPath)
        await storage()
          .remove('private', [before.receiptPath])
          .catch(() => {});
      return { id: row.id };
    },
  }),
  'expenses.receipt': branchOp({
    kind: 'query',
    permission: 'finance.manage',
    input: z.object({ id }),
    refs: { id: 'expense' },
    run: async (ctx, i) => receiptLink((await getExpense(ctx, i.id)).receiptPath),
  }),
  /** Reads the amount, date and payee off a receipt photo with AI (D-69); it only fills the form. */
  'expenses.readReceipt': branchOp({
    kind: 'command',
    permission: 'finance.manage',
    input: z.object({ path: z.string().max(200) }),
    run: async (ctx, i) => readReceipt(ctx, await receiptPhoto(ctx, i.path)),
  }),
  /** Reads a supplier's bill line by line against this restaurant's ingredients (D-74); it only fills the form. */
  'purchases.readBill': branchOp({
    kind: 'command',
    permission: 'finance.manage',
    module: 'inventory',
    input: z.object({ path: z.string().max(200) }),
    run: async (ctx, i) => {
      const photo = await receiptPhoto(ctx, i.path);
      const items = (await stockOverview(ctx)).items.map((x) => ({ id: x.id, name: x.nameEn, unit: x.unit }));
      return readSupplierBill(ctx, photo, items);
    },
  }),
  /** What each ingredient cost on supplier bills, and who sells it cheapest (D-74). */
  'office.prices': branchOp({
    kind: 'query',
    permission: 'finance.manage',
    module: 'inventory',
    input: z.object({ days: z.number().int().min(7).max(400).default(90) }),
    run: async (ctx, i) => ({ items: await priceHistory(ctx, i.days) }),
  }),
  'expenses.void': branchOp({
    kind: 'command',
    permission: 'finance.manage',
    input: z.object({ id, reason }),
    refs: { id: 'expense' },
    run: (ctx, i) => voidExpense(ctx, i.id, i.reason),
  }),
  'expenses.saveCategory': branchOp({
    kind: 'command',
    permission: 'finance.manage',
    input: z.object({
      id: id.optional(),
      nameEn: z.string().trim().min(1).max(80),
      nameUr: optText(80),
      budgetPaisa: z.number().int().min(0).max(1_000_000_000),
    }),
    refs: { id: 'expenseCategory' },
    run: async (ctx, i) => ({ id: (await saveExpenseCategory(ctx, i)).id }),
  }),
  'expenses.archiveCategory': branchOp({
    kind: 'command',
    permission: 'finance.manage',
    input: z.object({ id, archived: z.boolean() }),
    refs: { id: 'expenseCategory' },
    run: (ctx, i) => setExpenseCategoryArchived(ctx, i.id, i.archived),
  }),
  'expenses.saveRecurring': branchOp({
    kind: 'command',
    permission: 'finance.manage',
    input: z.object({
      id: id.optional(),
      categoryId: id,
      amountPaisa: amount,
      dayOfMonth: z.number().int().min(1).max(28),
      payWay,
      payee: optText(120),
      note: optText(300),
      startsOn: day,
      active: z.boolean(),
    }),
    refs: { id: 'recurringExpense', categoryId: 'expenseCategory' },
    run: async (ctx, i) => {
      const row = await saveRecurring(ctx, i);
      // A bill already due (this month or last) is posted at once, not at the next sweep.
      const posted = await postDueRecurring(ctx);
      return { id: row.id, posted };
    },
  }),
  'expenses.export': branchOp({
    kind: 'query',
    permission: 'finance.manage',
    input: range,
    run: async (ctx, i) => {
      const [rows, categories] = await Promise.all([listExpenses(ctx, i.from, i.to), expenseCategoryList(ctx)]);
      const name = new Map(categories.map((c) => [c.id, c.nameEn]));
      const lines = [
        ['date', 'category', 'amount_rs', 'paid_by', 'paid_to', 'note', 'monthly', 'voided', 'void_reason'].join(','),
      ];
      for (const e of [...rows].reverse())
        lines.push(
          [
            e.spentOn,
            name.get(e.categoryId),
            (e.amountPaisa / 100).toFixed(2),
            e.payWay,
            e.payee,
            e.note,
            e.recurringId ? 'yes' : '',
            e.voidedAt ? 'yes' : '',
            e.voidReason,
          ]
            .map(cell)
            .join(','),
        );
      return { csv: lines.join('\r\n') };
    },
  }),

  // ── Suppliers ────────────────────────────────────────────────────────────
  'suppliers.list': branchOp({
    kind: 'query',
    permission: 'finance.manage',
    input: z.object({}).optional(),
    run: async (ctx) => {
      const [list, balances, stock] = await Promise.all([
        listSuppliers(ctx),
        supplierBalances(ctx),
        stockOverview(ctx),
      ]);
      return {
        suppliers: list.map((s) => ({
          ...s,
          ...(balances.get(s.id) ?? { billedPaisa: 0, paidPaisa: 0, owedPaisa: 0, lastBoughtOn: null }),
          items: stock.items.filter((x) => x.supplierId === s.id).map((x) => x.id),
        })),
      };
    },
  }),
  'suppliers.save': branchOp({
    kind: 'command',
    permission: 'finance.manage',
    input: z.object({
      id: id.optional(),
      name: z.string().trim().min(1).max(120),
      phone: z.string().trim().max(30).nullish(),
      note: optText(300),
    }),
    refs: { id: 'supplier' },
    run: async (ctx, i) => ({ id: (await saveSupplier(ctx, i)).id }),
  }),
  'suppliers.archive': branchOp({
    kind: 'command',
    permission: 'finance.manage',
    input: z.object({ id, archived: z.boolean() }),
    refs: { id: 'supplier' },
    run: (ctx, i) => setSupplierArchived(ctx, i.id, i.archived),
  }),
  'suppliers.statement': branchOp({
    kind: 'query',
    permission: 'finance.manage',
    input: z.object({ supplierId: id }),
    refs: { supplierId: 'supplier' },
    run: (ctx, i) => supplierStatement(ctx, i.supplierId),
  }),
  'suppliers.pay': branchOp({
    kind: 'command',
    permission: 'finance.manage',
    input: z.object({
      supplierId: id,
      amountPaisa: amount,
      paidOn: day,
      payWay,
      note: optText(300),
      idempotencyKey: key,
    }),
    refs: { supplierId: 'supplier' },
    run: (ctx, i) => addSupplierPayment(ctx, i),
  }),
  'suppliers.voidPayment': branchOp({
    kind: 'command',
    permission: 'finance.manage',
    input: z.object({ id, reason }),
    refs: { id: 'supplierPayment' },
    run: (ctx, i) => voidSupplierPayment(ctx, i.id, i.reason),
  }),

  // ── Supplier bills ───────────────────────────────────────────────────────
  'purchases.list': branchOp({
    kind: 'query',
    permission: 'finance.manage',
    module: 'inventory',
    input: range,
    run: async (ctx, i) => ({
      purchases: (await listPurchases(ctx, i.from, i.to)).map(({ idempotencyKey: _, ...p }) => p),
    }),
  }),
  'purchases.add': branchOp({
    kind: 'command',
    permission: 'finance.manage',
    module: 'inventory',
    input: z.object({
      supplierId: id.nullable(),
      billNo: z.string().trim().max(40).nullish(),
      purchasedOn: day,
      lines: z
        .array(
          z.object({
            stockItemId: id,
            quantity: z.number().int().min(1).max(100_000_000),
            costPaisa: z.number().int().min(0).max(1_000_000_000),
          }),
        )
        .min(1)
        .max(60),
      paidPaisa: z.number().int().min(0).max(60_000_000_000),
      payWay: payWay.nullish(),
      note: optText(300),
      idempotencyKey: key,
      receiptUpload: upload,
    }),
    refs: { supplierId: 'supplier' },
    run: async (ctx, i) => addPurchase(ctx, { ...i, receiptPath: await keep(ctx.orgId, i.receiptUpload) }),
  }),
  'purchases.receipt': branchOp({
    kind: 'query',
    permission: 'finance.manage',
    module: 'inventory',
    input: z.object({ id }),
    refs: { id: 'purchase' },
    run: async (ctx, i) => receiptLink(await purchaseReceipt(ctx, i.id)),
  }),
  'purchases.void': branchOp({
    kind: 'command',
    permission: 'finance.manage',
    module: 'inventory',
    input: z.object({ id, reason }),
    refs: { id: 'purchase' },
    run: (ctx, i) => voidPurchase(ctx, i.id, i.reason),
  }),

  // ── Counting and history ─────────────────────────────────────────────────
  'stock.count': branchOp({
    kind: 'command',
    permission: 'menu.availability',
    module: 'inventory',
    input: z.object({
      counts: z
        .array(z.object({ stockItemId: id, counted: z.number().int().min(0).max(100_000_000) }))
        .min(1)
        .max(400),
      note: optText(200),
    }),
    run: async (ctx, i) => ({ changes: await countStock(ctx, i.counts, i.note) }),
  }),
  'stock.ledger': branchOp({
    kind: 'query',
    permission: 'finance.manage',
    module: 'inventory',
    input: z
      .object({ from: day, to: day, stockItemId: id.nullish(), kinds: z.array(z.enum(STOCK_MOVES)).max(6).nullish() })
      .refine((r) => r.from <= r.to && Date.parse(r.to) - Date.parse(r.from) <= 400 * 86_400_000, 'Bad range'),
    refs: { stockItemId: 'stockItem' },
    run: async (ctx, i) => {
      if (i.stockItemId && !(await stockOverview(ctx)).items.some((x) => x.id === i.stockItemId))
        throw notFound('Stock item not found');
      const from = businessDayRange(i.from, ctx.branch.businessDayStartsAt, ctx.branch.timezone).from;
      const to = businessDayRange(addDays(i.to, 0), ctx.branch.businessDayStartsAt, ctx.branch.timezone).to;
      return { moves: await stockLedger(ctx, { from, to, stockItemId: i.stockItemId, kinds: i.kinds }) };
    },
  }),
};
