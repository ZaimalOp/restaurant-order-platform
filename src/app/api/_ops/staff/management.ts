import { z } from 'zod';

import { ROLE_KEYS } from '@/core/auth/permissions';
import { writeAudit } from '@/core/audit';
import { openSecret, sealSecret } from '@/core/auth/totp';
import { env } from '@/core/env';
import { withTx } from '@/core/db';
import { AppError, invalid, notFound } from '@/core/errors';
import { FLAG_KEYS, flagsFor } from '@/core/flags';
import { randomToken } from '@/core/ids';
import { storage } from '@/core/storage';
import { logoColors, publishMenuImage, storePrivateImage } from '@/core/storage/images';
import {
  branchConfigSchema,
  getConfig,
  getOrgConfig,
  listPaymentMethods,
  listTaxProfiles,
  METHOD_TYPES,
  PRESETS,
  savePaymentMethod,
  saveOrgConfig,
  saveTaxProfile,
  settingsHistory,
  type BranchConfig,
  type PresetKey,
  type MethodDetails,
} from '@/modules/config';
import {
  activeTokens,
  archiveArea,
  createTables,
  ensureTakeawayPoint,
  listAreas,
  listTables,
  revokeToken,
  rotateToken,
  saveArea,
  updateTable,
} from '@/modules/floor';
import { countStaff, createStaff, listStaff, resetStaffPassword, resetTwoStep, setStaffActive, updateStaff } from '@/modules/identity';
import {
  archiveStockItem,
  dishCosts,
  moveStock,
  saveOptionRecipe,
  saveRecipe,
  saveStockItem,
  STOCK_UNITS,
  stockOverview,
  WASTE_REASONS,
} from '@/modules/inventory';
import {
  archiveCategory,
  archiveDeal,
  archiveGroup,
  archiveItem,
  archiveStation,
  bulkPrices,
  currentMenu,
  getItem,
  ITEM_TAGS,
  listVersions,
  loadCatalogue,
  publishPreview,
  saveCategory,
  saveDeal,
  saveGroup,
  saveItem,
  saveOverride,
  saveStation,
  setItemImage,
  setRoute,
  soldOutIds,
} from '@/modules/menu';
import {
  assertWithinLimit,
  entitlements,
  findOrg,
  getSubscription,
  listBranches,
  monthlyFor,
  priceIn,
  setupFor,
  updateBranch,
  updateBranding,
} from '@/modules/platform';
import { paymentProvider, paymentProviders } from '@/modules/payments';
import { imageUrls } from '@/pipeline/guest';
import {
  applyPreset,
  createBranch,
  patchBranchConfig,
  publishMenu,
  resetConfigSection,
  saveBranchConfig,
} from '@/pipeline/setup';
import { branchOp, orgOp } from '../../_lib/op';

const id = z.uuid();
const none = z.object({}).optional();
const name = z.string().trim().min(1).max(120);
const optText = (n: number) => z.string().trim().max(n).nullish();
const paisa = z.number().int().nonnegative().max(1_000_000_00);
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const slug = z.string().trim().min(3).max(40);
const section = z.enum(Object.keys(branchConfigSchema.shape) as [keyof BranchConfig, ...(keyof BranchConfig)[]]);

/**
 * A provider method's merchant credentials (D-61): fields typed now replace saved ones, the rest are kept,
 * and the whole set is sealed with AES-GCM. A provider that needs fields cannot be switched on without them.
 */
function providerSecrets(
  i: {
    methodType: string;
    providerKey?: string | null;
    credentials?: Record<string, string> | null;
    sandbox?: boolean | null;
    enabled: boolean;
  },
  before?: MethodDetails,
): Pick<MethodDetails, 'sealedCredentials' | 'sandbox'> {
  if (i.methodType !== 'provider') return {};
  const provider = paymentProvider(i.providerKey ?? 'mock');
  if (!provider) throw invalid('Unknown payment provider');
  const old = before?.sealedCredentials
    ? (JSON.parse(openSecret(env().GUEST_COOKIE_SECRET, before.sealedCredentials)) as Record<string, string>)
    : {};
  const typed = Object.fromEntries(
    Object.entries(i.credentials ?? {}).filter(([k, v]) => v && provider.fields.some((f) => f.key === k)),
  );
  const creds = { ...old, ...typed };
  const missing = provider.fields.filter((f) => !creds[f.key]).map((f) => f.key);
  if (i.enabled && missing.length) throw invalid(`Fill in: ${missing.join(', ')}`);
  return {
    sealedCredentials:
      provider.fields.length && Object.keys(creds).length
        ? sealSecret(env().GUEST_COOKIE_SECRET, JSON.stringify(creds))
        : undefined,
    sandbox: i.sandbox ?? before?.sandbox ?? true,
  };
}

/** Setting up and running the restaurant: menu, floor, settings, team. */
export const managementOps = {
  // ── Uploads: the browser sends files straight to storage (D-18) ───────────
  'upload.start': orgOp({
    kind: 'command',
    permission: 'menu.edit',
    input: z.object({
      contentType: z.enum(['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/avif', 'application/pdf']),
      purpose: z.enum(['menu', 'import', 'payment_qr', 'logo', 'receipt']),
    }),
    run: async (ctx, i) =>
      storage().createUpload(`org/${ctx.orgId}/uploads/${i.purpose}/${randomToken(14)}`, i.contentType),
  }),

  // ── Menu catalogue ────────────────────────────────────────────────────────
  'menu.catalogue': branchOp({
    kind: 'query',
    permission: 'menu.view',
    input: none,
    run: async (ctx) => {
      const [c, off, versions] = await Promise.all([loadCatalogue(ctx), soldOutIds(ctx), listVersions(ctx, 5)]);
      return {
        ...c,
        items: c.items.map((i) => ({ ...i, images: imageUrls(i.imagePath) })),
        stations: c.stations.map((s) => ({ ...s, name: s.name ?? '' })),
        pairings: c.pairings ?? [],
        deals: c.deals ?? [],
        dealTargets: c.dealTargets ?? [],
        soldOut: [...off],
        versions,
      };
    },
  }),
  'menu.saveCategory': branchOp({
    kind: 'command',
    permission: 'menu.edit',
    input: z.object({
      id: id.optional(),
      branchOnly: z.boolean().default(false),
      nameEn: name,
      nameUr: optText(120),
      sortOrder: z.number().int().optional(),
      schedule: z.object({ from: hhmm, to: hhmm }).nullish(),
    }),
    refs: { id: 'category' },
    run: async (ctx, { branchOnly, ...i }) => ({
      id: (await saveCategory(ctx, { ...i, branchId: branchOnly ? ctx.branchId : null })).id,
    }),
  }),
  'menu.archiveCategory': branchOp({
    kind: 'command',
    permission: 'menu.edit',
    input: z.object({ id }),
    refs: { id: 'category' },
    run: async (ctx, i) => void (await archiveCategory(ctx, i.id)),
  }),
  'menu.saveItem': branchOp({
    kind: 'command',
    permission: 'menu.edit',
    input: z.object({
      id: id.optional(),
      branchOnly: z.boolean().default(false),
      categoryId: id,
      nameEn: name,
      nameUr: optText(120),
      descriptionEn: optText(500),
      descriptionUr: optText(500),
      basePricePaisa: paisa,
      spiceLevel: z.number().int().min(0).max(3).nullish(),
      isVegetarian: z.boolean().nullish(),
      containsEn: optText(200),
      containsUr: optText(200),
      tags: z.array(z.enum(ITEM_TAGS)).max(4).default([]),
      aliases: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
      prepMinutesEstimate: z.number().int().min(1).max(180).nullish(),
      sortOrder: z.number().int().optional(),
      variants: z
        .array(
          z.object({
            id: id.optional(),
            nameEn: name,
            nameUr: optText(120),
            pricePaisa: paisa,
            isDefault: z.boolean().optional(),
          }),
        )
        .max(12)
        .default([]),
      modifierGroupIds: z.array(id).max(12).default([]),
      compareAtPaisa: paisa.positive().nullish(),
      pairedItemIds: z.array(id).max(3).optional(),
    }),
    refs: { id: 'item', categoryId: 'category' },
    run: async (ctx, { branchOnly, ...i }) => ({
      id: (await saveItem(ctx, { ...i, branchId: branchOnly ? ctx.branchId : null, urduIsDraft: false })).id,
    }),
  }),
  'menu.archiveItem': branchOp({
    kind: 'command',
    permission: 'menu.edit',
    input: z.object({ id }),
    refs: { id: 'item' },
    run: async (ctx, i) => void (await archiveItem(ctx, i.id)),
  }),
  'menu.saveDeal': branchOp({
    kind: 'command',
    permission: 'menu.edit',
    module: 'deals',
    input: z.object({
      id: id.optional(),
      branchOnly: z.boolean().default(false),
      nameEn: name,
      nameUr: optText(120),
      rateBps: z.number().int().min(100).max(9000),
      days: z
        .array(z.enum(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']))
        .max(7)
        .default([]),
      fromTime: hhmm.nullable(),
      toTime: hhmm.nullable(),
      active: z.boolean(),
      itemIds: z.array(id).max(200).default([]),
      categoryIds: z.array(id).max(50).default([]),
    }),
    refs: { id: 'deal' },
    run: async (ctx, { branchOnly, ...i }) => ({
      id: (await saveDeal(ctx, { ...i, branchId: branchOnly ? ctx.branchId : null })).id,
    }),
  }),
  'menu.archiveDeal': branchOp({
    kind: 'command',
    permission: 'menu.edit',
    module: 'deals',
    input: z.object({ id }),
    refs: { id: 'deal' },
    run: async (ctx, i) => void (await archiveDeal(ctx, i.id)),
  }),
  'menu.itemImage': branchOp({
    kind: 'command',
    permission: 'menu.edit',
    input: z.object({ itemId: id, rawPath: z.string().max(300).nullable() }),
    refs: { itemId: 'item' },
    run: async (ctx, i) => {
      const path = i.rawPath ? await publishMenuImage(ctx.orgId, i.rawPath) : null;
      await setItemImage(ctx, i.itemId, path);
      return { path };
    },
  }),
  'menu.bulkPrices': branchOp({
    kind: 'command',
    permission: 'menu.edit',
    input: z.object({
      changes: z
        .array(z.object({ itemId: id, basePricePaisa: paisa }))
        .min(1)
        .max(500),
    }),
    run: (ctx, i) => bulkPrices(ctx, i.changes),
  }),
  'menu.saveGroup': branchOp({
    kind: 'command',
    permission: 'menu.edit',
    input: z.object({
      id: id.optional(),
      nameEn: name,
      nameUr: optText(120),
      minSelect: z.number().int().min(0).max(20),
      maxSelect: z.number().int().min(1).max(20),
      required: z.boolean(),
      options: z
        .array(
          z.object({
            id: id.optional(),
            nameEn: name,
            nameUr: optText(120),
            priceDeltaPaisa: z.number().int().min(-1_000_000).max(10_000_000),
            isDefault: z.boolean().optional(),
          }),
        )
        .min(1)
        .max(40),
    }),
    refs: { id: 'modifierGroup' },
    run: async (ctx, i) => ({ id: (await saveGroup(ctx, i)).id }),
  }),
  'menu.archiveGroup': branchOp({
    kind: 'command',
    permission: 'menu.edit',
    input: z.object({ id }),
    refs: { id: 'modifierGroup' },
    run: async (ctx, i) => void (await archiveGroup(ctx, i.id)),
  }),
  'menu.override': branchOp({
    kind: 'command',
    permission: 'menu.edit',
    input: z.object({
      itemId: id,
      pricePaisa: paisa.nullable(),
      variantPrices: z.record(id, paisa).nullish(),
      hidden: z.boolean(),
    }),
    refs: { itemId: 'item' },
    run: async (ctx, i) => void (await saveOverride(ctx, i)),
  }),
  'menu.preview': branchOp({
    kind: 'query',
    permission: 'menu.publish',
    input: none,
    run: async (ctx) => {
      const p = await publishPreview(ctx);
      return { ...p, draft: { ...p.draft, items: p.draft.items.map((i) => ({ ...i, images: imageUrls(i.image) })) } };
    },
  }),
  'menu.publish': branchOp({
    kind: 'command',
    permission: 'menu.publish',
    input: none,
    run: (ctx) => publishMenu(ctx),
  }),
  'station.save': branchOp({
    kind: 'command',
    permission: 'menu.edit',
    input: z.object({
      id: id.optional(),
      name,
      isDefault: z.boolean().optional(),
      printEnabled: z.boolean().optional(),
    }),
    refs: { id: 'station' },
    run: async (ctx, i) => ({ id: (await saveStation(ctx, i)).id }),
  }),
  'station.archive': branchOp({
    kind: 'command',
    permission: 'menu.edit',
    input: z.object({ id }),
    refs: { id: 'station' },
    run: async (ctx, i) => void (await archiveStation(ctx, i.id)),
  }),
  'station.route': branchOp({
    kind: 'command',
    permission: 'menu.edit',
    input: z
      .object({ categoryId: id.nullish(), itemId: id.nullish(), stationId: id.nullable() })
      .refine((v) => Boolean(v.categoryId) !== Boolean(v.itemId), 'Choose a category or an item'),
    refs: { categoryId: 'category', stationId: 'station' },
    run: (ctx, i) => setRoute(ctx, i),
  }),

  // ── Floor ─────────────────────────────────────────────────────────────────
  'tables.list': branchOp({
    kind: 'query',
    permission: 'floor.manage',
    input: none,
    run: async (ctx) => {
      const [areas, tables, tokens] = await Promise.all([listAreas(ctx), listTables(ctx), activeTokens(ctx)]);
      const by = new Map(tokens.map((t) => [t.tableId, t.token]));
      return { areas, tables: tables.map((t) => ({ ...t, token: by.get(t.id) ?? null })) };
    },
  }),
  'floor.takeaway': branchOp({
    kind: 'command',
    permission: 'floor.manage',
    input: none,
    run: async (ctx) => {
      const { table, token } = await ensureTakeawayPoint(ctx);
      return { tableId: table.id, token };
    },
  }),
  // ── Stock and recipe costing (D-62) ──────────────────────────────────────
  'stock.overview': branchOp({
    kind: 'query',
    permission: 'menu.edit',
    module: 'inventory',
    input: none,
    run: async (ctx) => {
      const [overview, costs, menu] = await Promise.all([stockOverview(ctx), dishCosts(ctx), currentMenu(ctx)]);
      const dishes = (menu?.snapshot.items ?? []).map((i) => ({
        id: i.id,
        nameEn: i.nameEn,
        nameUr: i.nameUr,
        pricePaisa: i.pricePaisa,
        costPaisa: costs.get(`${i.id}|`) ?? null,
        variants: i.variants.map((v) => ({
          id: v.id,
          nameEn: v.nameEn,
          nameUr: v.nameUr,
          pricePaisa: v.pricePaisa,
          costPaisa: costs.get(`${i.id}|${v.id}`) ?? costs.get(`${i.id}|`) ?? null,
        })),
      }));
      // Extras that cost ingredients (D-65): each option once, with its group's name.
      const seen = new Set<string>();
      const extras = (menu?.snapshot.items ?? [])
        .flatMap((i) =>
          i.groups.flatMap((g) =>
            g.options.map((o) => ({
              id: o.id,
              nameEn: o.nameEn,
              nameUr: o.nameUr,
              groupEn: g.nameEn,
              groupUr: g.nameUr,
            })),
          ),
        )
        .filter((o) => !seen.has(o.id) && seen.add(o.id));
      return { ...overview, dishes, extras };
    },
  }),
  'stock.saveOptionRecipe': branchOp({
    kind: 'command',
    permission: 'menu.edit',
    module: 'inventory',
    input: z.object({
      modifierOptionId: id,
      lines: z.array(z.object({ stockItemId: id, quantity: z.number().int().min(1).max(1_000_000) })).max(20),
    }),
    refs: { modifierOptionId: 'modifierOption' },
    run: async (ctx, i) => {
      const { groups, options } = await loadCatalogue(ctx);
      const option = options.find((o) => o.id === i.modifierOptionId);
      if (!option || !groups.some((g) => g.id === option.groupId)) throw notFound('Option not found');
      await saveOptionRecipe(ctx, i.modifierOptionId, i.lines);
    },
  }),
  'stock.saveItem': branchOp({
    kind: 'command',
    permission: 'menu.edit',
    module: 'inventory',
    input: z.object({
      id: id.optional(),
      nameEn: name,
      nameUr: optText(120),
      unit: z.enum(STOCK_UNITS),
      costPer1000Paisa: z.number().int().min(0).max(1_000_000_00),
      lowAt: z.number().int().min(0).max(100_000_000).nullish(),
      parLevel: z.number().int().min(0).max(100_000_000).nullish(),
      supplierId: id.nullish(),
    }),
    refs: { id: 'stockItem', supplierId: 'supplier' },
    run: async (ctx, i) => ({ id: (await saveStockItem(ctx, i)).id }),
  }),
  'stock.archiveItem': branchOp({
    kind: 'command',
    permission: 'menu.edit',
    module: 'inventory',
    input: z.object({ id }),
    refs: { id: 'stockItem' },
    run: (ctx, i) => archiveStockItem(ctx, i.id),
  }),
  'stock.move': branchOp({
    kind: 'command',
    permission: 'menu.availability',
    module: 'inventory',
    input: z.object({
      stockItemId: id,
      kind: z.enum(['receive', 'waste', 'count']),
      quantity: z.number().int().min(0).max(100_000_000),
      paidPaisa: paisa.nullish(),
      reason: z.enum(WASTE_REASONS).nullish(),
      note: optText(200),
    }),
    refs: { stockItemId: 'stockItem' },
    run: (ctx, i) => moveStock(ctx, i),
  }),
  'stock.saveRecipe': branchOp({
    kind: 'command',
    permission: 'menu.edit',
    module: 'inventory',
    input: z.object({
      menuItemId: id,
      lines: z
        .array(
          z.object({ variantId: id.nullable(), stockItemId: id, quantity: z.number().int().min(1).max(1_000_000) }),
        )
        .max(40),
    }),
    refs: { menuItemId: 'item' },
    run: async (ctx, i) => {
      await getItem(ctx, i.menuItemId);
      await saveRecipe(ctx, i.menuItemId, i.lines);
    },
  }),
  'area.save': branchOp({
    kind: 'command',
    permission: 'floor.manage',
    input: z.object({ id: id.optional(), nameEn: name, nameUr: optText(120), sortOrder: z.number().int().optional() }),
    refs: { id: 'area' },
    run: async (ctx, i) => ({ id: (await saveArea(ctx, i)).id }),
  }),
  'area.archive': branchOp({
    kind: 'command',
    permission: 'floor.manage',
    input: z.object({ id }),
    refs: { id: 'area' },
    run: (ctx, i) => archiveArea(ctx, i.id),
  }),
  'table.create': branchOp({
    kind: 'command',
    permission: 'floor.manage',
    input: z.object({
      areaId: id,
      prefix: z.string().trim().max(6).default(''),
      from: z.number().int().min(0).max(9999),
      count: z.number().int().min(1).max(60),
      seats: z.number().int().min(1).max(40),
    }),
    refs: { areaId: 'area' },
    run: async (ctx, i) => ({ created: (await createTables(ctx, i)).length }),
  }),
  'table.update': branchOp({
    kind: 'command',
    permission: 'floor.manage',
    input: z.object({
      id,
      label: z.string().trim().min(1).max(12).optional(),
      seats: z.number().int().min(1).max(40).optional(),
      areaId: id.optional(),
      isActive: z.boolean().optional(),
    }),
    refs: { id: 'table', areaId: 'area' },
    run: async (ctx, i) => void (await updateTable(ctx, i)),
  }),
  'table.rotateQr': branchOp({
    kind: 'command',
    permission: 'floor.manage',
    input: z.object({ tableId: id }),
    refs: { tableId: 'table' },
    run: async (ctx, i) => ({ token: await rotateToken(ctx, i.tableId) }),
  }),
  'table.revokeQr': branchOp({
    kind: 'command',
    permission: 'floor.manage',
    input: z.object({ tableId: id }),
    refs: { tableId: 'table' },
    run: (ctx, i) => revokeToken(ctx, i.tableId),
  }),

  // ── Branch settings ───────────────────────────────────────────────────────
  'settings.get': branchOp({
    kind: 'query',
    permission: 'settings.workflow.edit',
    input: none,
    run: async (ctx) => {
      const [{ version, config }, history, taxProfiles, methods, flags] = await Promise.all([
        getConfig(ctx),
        settingsHistory(ctx),
        listTaxProfiles(ctx),
        listPaymentMethods(ctx),
        flagsFor(ctx),
      ]);
      // Merchant credentials never leave the server: the owner sees only that they are set (D-61).
      const withQr = await Promise.all(
        methods.map(async ({ details: { sealedCredentials, ...details }, ...m }) => ({
          ...m,
          details,
          hasCredentials: Boolean(sealedCredentials),
          qrUrl: details.qrImagePath ? await storage().signedUrl(details.qrImagePath, 600) : null,
        })),
      );
      const providers = paymentProviders(ctx.org.country).map((p) => ({
        key: p.key,
        fields: p.fields,
        unverified: Boolean(p.unverified),
      }));
      return { version, config, history, taxProfiles, methods: withQr, providers, flags };
    },
  }),
  'settings.save': branchOp({
    kind: 'command',
    permission: 'settings.workflow.edit',
    input: z.object({ section, value: z.unknown() }),
    run: async (ctx, i) => {
      // Tax and payment sections need their own permissions (Appendix B).
      if (i.section === 'billing' && !ctx.permissions.has('settings.tax.edit')) throw new AppError('FORBIDDEN');
      if (i.section === 'payments' && !ctx.permissions.has('settings.payments.edit')) throw new AppError('FORBIDDEN');
      if (i.section === 'ai' && !ctx.permissions.has('settings.ai.edit')) throw new AppError('FORBIDDEN');
      const { config } = await getConfig(ctx);
      return { version: (await saveBranchConfig(ctx, { ...config, [i.section]: i.value })).version };
    },
  }),
  'settings.preset': branchOp({
    kind: 'command',
    permission: 'settings.workflow.edit',
    input: z.object({ preset: z.enum(Object.keys(PRESETS) as [PresetKey, ...PresetKey[]]) }),
    run: async (ctx, i) => ({ version: (await applyPreset(ctx, i.preset)).version }),
  }),
  'settings.reset': branchOp({
    kind: 'command',
    permission: 'settings.workflow.edit',
    input: z.object({ section }),
    run: async (ctx, i) => {
      if (
        (i.section === 'billing' && !ctx.permissions.has('settings.tax.edit')) ||
        (i.section === 'payments' && !ctx.permissions.has('settings.payments.edit'))
      )
        throw new AppError('FORBIDDEN');
      return { version: (await resetConfigSection(ctx, i.section)).version };
    },
  }),
  'tax.save': branchOp({
    kind: 'command',
    permission: 'settings.tax.edit',
    input: z.object({
      id: id.optional(),
      name,
      rules: z.object({
        ratesBps: z.object({ default: z.number().int().min(0).max(5000) }).catchall(z.number().int().min(0).max(5000)),
        inclusive: z.boolean(),
        baseIncludesServiceCharge: z.boolean(),
      }),
      use: z.boolean().default(true),
    }),
    refs: { id: 'taxProfile' },
    run: async (ctx, i) => {
      const saved = await withTx(async (tx) => {
        const row = await saveTaxProfile(tx, ctx, { id: i.id, name: i.name, rules: i.rules as never });
        await writeAudit(tx, ctx, { action: 'tax.save', entityType: 'tax_profile', entityId: row.id, after: row });
        return row;
      });
      if (i.use) await patchBranchConfig(ctx, { billing: { taxProfileId: saved.id } });
      return { id: saved.id };
    },
  }),
  'payments.saveMethod': branchOp({
    kind: 'command',
    permission: 'settings.payments.edit',
    input: z.object({
      id: id.optional(),
      methodType: z.enum(METHOD_TYPES),
      labelEn: name,
      labelUr: optText(120),
      accountTitle: optText(120),
      displayId: optText(120),
      rawQrPath: z.string().max(300).nullish(),
      providerKey: z.enum(['mock', 'jazzcash', 'easypaisa']).nullish(),
      /** Only the fields typed now; the others keep their saved value. */
      credentials: z.record(z.string().max(40), z.string().trim().max(300)).nullish(),
      sandbox: z.boolean().nullish(),
      enabled: z.boolean(),
    }),
    refs: { id: 'paymentMethod' },
    run: async (ctx, i) => {
      const before = i.id ? (await listPaymentMethods(ctx)).find((m) => m.id === i.id) : undefined;
      if (i.id && !before) throw notFound('Payment method not found');
      // The simulated provider is for the demo restaurant only: a real one must never take pretend payments (rule 7).
      if (i.methodType === 'provider' && (i.providerKey ?? 'mock') === 'mock' && i.enabled && !ctx.org.isDemo)
        throw invalid('Choose JazzCash or Easypaisa; the demo payment provider is only for the demo restaurant');
      if (i.methodType === 'provider' && i.enabled && !paymentProviders(ctx.org.country).some((p) => p.key === (i.providerKey ?? 'mock')))
        throw invalid('This payment provider does not work in the restaurant’s country');
      const qrImagePath = i.rawQrPath
        ? await storePrivateImage(ctx.orgId, i.rawQrPath, 'payment-qr')
        : before?.details.qrImagePath;
      if (i.methodType === 'static_qr' && i.enabled && (!qrImagePath || !i.accountTitle))
        throw invalid('Upload your QR image and enter the account title');
      const row = await withTx(async (tx) => {
        const r = await savePaymentMethod(tx, ctx, {
          id: i.id,
          methodType: i.methodType,
          labelEn: i.labelEn,
          labelUr: i.labelUr,
          details: {
            accountTitle: i.accountTitle ?? undefined,
            displayId: i.displayId ?? undefined,
            qrImagePath,
            ...providerSecrets(i, before?.details),
          },
          providerKey: i.methodType === 'provider' ? (i.providerKey ?? 'mock') : null,
          enabled: i.enabled,
        });
        const scrub = <T extends { details: { sealedCredentials?: string } }>(x: T) => ({
          ...x,
          details: { ...x.details, sealedCredentials: x.details.sealedCredentials ? '(set)' : undefined },
        });
        await writeAudit(tx, ctx, {
          action: 'payment_method.save',
          entityType: 'payment_method',
          entityId: r.id,
          before: before ? scrub(before) : null,
          after: scrub(r),
        });
        return r;
      });
      // The config decides which methods are offered (D-29): keep it in step with the switch.
      const { config } = await getConfig(ctx);
      const others = config.payments.methods.filter(
        (m) => m.configId !== row.id && !(m.type === row.methodType && !m.configId),
      );
      await patchBranchConfig(ctx, {
        payments: { methods: i.enabled ? [...others, { type: row.methodType, configId: row.id }] : others },
      });
      return { id: row.id };
    },
  }),

  // ── Org: branding, branches, team, subscription ───────────────────────────
  'org.get': orgOp({
    kind: 'query',
    permission: null,
    input: none,
    run: async (ctx) => {
      const [org, branches, ent, modules] = await Promise.all([
        findOrg(ctx.orgId),
        listBranches(ctx.orgId),
        entitlements(ctx.orgId),
        getOrgConfig(ctx.orgId),
      ]);
      if (!org) throw notFound();
      return {
        org: {
          id: org.id,
          slug: org.slug,
          name: org.name,
          brandColor: org.brandColor,
          accentColor: org.accentColor,
          surface: org.surface,
          staffTheme: org.staffTheme,
          logoUrl: org.logoPath ? storage().publicUrl(`${org.logoPath}-320.webp`) : null,
          defaultLocale: org.defaultLocale,
          status: org.status,
          trialEndsAt: org.trialEndsAt,
          isDemo: org.isDemo,
        },
        branches: branches.map((b) => ({
          id: b.id,
          slug: b.slug,
          name: b.name,
          address: b.address,
          phone: b.phone,
          status: b.status,
          hasMenu: Boolean(b.currentMenuVersionId),
        })),
        limits: ent.limits,
        planFlags: ent.flags,
        modules: modules.modules,
      };
    },
  }),
  'org.branding': orgOp({
    kind: 'command',
    permission: 'org.settings.edit',
    input: z.object({
      name: name.optional(),
      brandColor: z
        .string()
        .regex(/^#[0-9a-fA-F]{6}$/)
        .optional(),
      accentColor: z
        .string()
        .regex(/^#[0-9a-fA-F]{6}$/)
        .optional(),
      surface: z.enum(['light', 'warm', 'cool', 'dark']).optional(),
      staffTheme: z.boolean().optional(),
      rawLogoPath: z.string().max(300).nullish(),
      defaultLocale: z.enum(['en', 'ur']).optional(),
    }),
    run: async (ctx, i) => {
      const logoPath = i.rawLogoPath ? await publishMenuImage(ctx.orgId, i.rawLogoPath) : undefined;
      await withTx((tx) =>
        updateBranding(tx, ctx, {
          name: i.name,
          brandColor: i.brandColor,
          accentColor: i.accentColor,
          surface: i.surface,
          staffTheme: i.staffTheme,
          defaultLocale: i.defaultLocale,
          ...(logoPath ? { logoPath } : {}),
        }),
      );
    },
  }),
  /** Colours read from the restaurant's logo (D-86): the two strongest, to start the brand scheme from. */
  'org.logoColors': orgOp({
    kind: 'command',
    permission: 'org.settings.edit',
    input: z.object({ rawLogoPath: z.string().max(300).nullish() }),
    run: async (ctx, i) => {
      const org = await findOrg(ctx.orgId);
      const path = i.rawLogoPath ?? (org?.logoPath ? `${org.logoPath}-320.webp` : null);
      if (!path) throw notFound('Upload your logo first');
      return { colors: await logoColors(ctx.orgId, path, !i.rawLogoPath) };
    },
  }),
  'org.modules': orgOp({
    kind: 'command',
    permission: 'org.settings.edit',
    input: z.object({ modules: z.partialRecord(z.enum(FLAG_KEYS), z.boolean()) }),
    run: (ctx, i) => withTx((tx) => saveOrgConfig(tx, ctx, { modules: i.modules })),
  }),
  'branch.create': orgOp({
    kind: 'command',
    permission: 'org.branches.manage',
    flag: 'branches.multi',
    input: z.object({
      slug,
      name,
      address: optText(200),
      phone: optText(40),
      timeZone: z.string().trim().max(60).optional(),
      preset: z.enum(Object.keys(PRESETS) as [PresetKey, ...PresetKey[]]).optional(),
    }),
    run: async (ctx, i) => ({ slug: (await createBranch(ctx, i)).slug }),
  }),
  'branch.update': orgOp({
    kind: 'command',
    permission: 'org.branches.manage',
    input: z.object({
      id,
      name: name.optional(),
      address: optText(200),
      phone: optText(40),
      status: z.enum(['active', 'paused', 'closed']).optional(),
    }),
    refs: { id: 'branch' },
    run: async (ctx, { id: branchId, ...patch }) => void (await withTx((tx) => updateBranch(tx, ctx, branchId, patch))),
  }),
  'staff.list': branchOp({ kind: 'query', permission: 'org.staff.manage', input: none, run: (ctx) => listStaff(ctx) }),
  'staff.create': branchOp({
    kind: 'command',
    permission: 'org.staff.manage',
    input: z.object({
      displayName: name,
      roleKey: z.enum(ROLE_KEYS),
      allBranches: z.boolean().default(false),
      email: z.email().nullish(),
      username: z.string().trim().min(2).max(32).nullish(),
      password: z.string().min(8).max(200),
      pin: z
        .string()
        .regex(/^\d{4,6}$/)
        .nullish(),
    }),
    run: async (ctx, { allBranches, ...i }) => {
      await assertWithinLimit(ctx.orgId, 'staff', await countStaff(ctx.orgId));
      const orgWide = i.roleKey === 'org_owner' || i.roleKey === 'org_admin' || allBranches;
      return { membershipId: (await createStaff(ctx, { ...i, branchId: orgWide ? null : ctx.branchId })).membershipId };
    },
  }),
  'staff.update': branchOp({
    kind: 'command',
    permission: 'org.staff.manage',
    input: z.object({ membershipId: id, displayName: name.optional(), roleKey: z.enum(ROLE_KEYS).optional() }),
    refs: { membershipId: 'membership' },
    run: (ctx, { membershipId, ...patch }) => updateStaff(ctx, membershipId, patch),
  }),
  'staff.active': branchOp({
    kind: 'command',
    permission: 'org.staff.manage',
    input: z.object({ membershipId: id, active: z.boolean() }),
    refs: { membershipId: 'membership' },
    run: (ctx, i) => setStaffActive(ctx, i.membershipId, i.active),
  }),
  /** Someone lost the phone with their authenticator app: turn their two-step login off (D-83). */
  'staff.resetTwoStep': branchOp({
    kind: 'command',
    permission: 'org.staff.manage',
    input: z.object({ membershipId: id }),
    refs: { membershipId: 'membership' },
    run: async (ctx, i) => (await resetTwoStep(ctx, i.membershipId), { ok: true }),
  }),
  'staff.password': branchOp({
    kind: 'command',
    permission: 'org.staff.manage',
    input: z.object({ membershipId: id, password: z.string().min(8).max(200) }),
    refs: { membershipId: 'membership' },
    run: (ctx, i) => resetStaffPassword(ctx, i.membershipId, i.password),
  }),
  'org.subscription': orgOp({
    kind: 'query',
    permission: 'org.subscription.view',
    input: none,
    run: async (ctx) => {
      const s = await getSubscription(ctx.orgId);
      const price = s && priceIn(s.plan, ctx.org.currency);
      const branchCount = (await listBranches(ctx.orgId)).filter((b) => b.status !== 'closed').length;
      return s
        ? {
            status: s.status,
            plan: s.plan.name,
            // What this restaurant pays, for its branches today (D-81).
            // No price in this restaurant's currency yet: agreed by hand (D-89).
            monthlyFeePaisa: price && monthlyFor(price, branchCount),
            setupFeePaisa: price && setupFor(price, branchCount),
            branches: branchCount,
            currentPeriodEnd: s.currentPeriodEnd,
            limits: s.plan.entitlements.limits,
            payments: s.payments.map((p) => ({
              kind: p.kind,
              amountPaisa: p.amountPaisa,
              currency: p.currency,
              receivedAt: p.receivedAt,
              method: p.method,
            })),
          }
        : null;
    },
  }),
};
