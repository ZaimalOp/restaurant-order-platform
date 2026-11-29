import { boolean, check, index, integer, jsonb, pgTable, primaryKey, smallint, text, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

import { branchId, branchIdNull, branchKey, createdAt, orgId, paisa, pk, tenantKey, ts, updatedAt } from '@/core/db/columns';

export interface CategorySchedule {
  /** Local branch time, HH:MM. */
  from: string;
  to: string;
}

export const menuCategories = pgTable(
  'menu_categories',
  {
    id: pk(),
    orgId: orgId(),
    branchId: branchIdNull(),
    nameEn: text('name_en').notNull(),
    nameUr: text('name_ur'),
    sortOrder: integer('sort_order').notNull().default(0),
    schedule: jsonb('schedule').$type<CategorySchedule | null>(),
    archivedAt: ts('archived_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [tenantKey('menu_categories', t), index('menu_categories_org_idx').on(t.orgId, t.sortOrder)],
);

export const menuItems = pgTable(
  'menu_items',
  {
    id: pk(),
    orgId: orgId(),
    branchId: branchIdNull(),
    categoryId: uuid('category_id').notNull(),
    nameEn: text('name_en').notNull(),
    nameUr: text('name_ur'),
    descriptionEn: text('description_en'),
    descriptionUr: text('description_ur'),
    basePricePaisa: paisa('base_price_paisa').notNull(),
    /** "Normal price" of a meal deal, shown struck through with the saving (D-58). Null when not a deal. */
    compareAtPaisa: paisa('compare_at_paisa'),
    imagePath: text('image_path'),
    spiceLevel: smallint('spice_level'),
    isVegetarian: boolean('is_vegetarian'),
    containsEn: text('contains_en'),
    containsUr: text('contains_ur'),
    tags: text('tags').array().notNull().default(sql`'{}'::text[]`),
    aliases: text('aliases').array().notNull().default(sql`'{}'::text[]`),
    prepMinutesEstimate: integer('prep_minutes_estimate'),
    sortOrder: integer('sort_order').notNull().default(0),
    urduIsDraft: boolean('urdu_is_draft').notNull().default(false),
    archivedAt: ts('archived_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    tenantKey('menu_items', t),
    index('menu_items_org_category_idx').on(t.orgId, t.categoryId, t.sortOrder),
    check('menu_items_price_check', sql`${t.basePricePaisa} >= 0`),
    check('menu_items_spice_check', sql`${t.spiceLevel} is null or ${t.spiceLevel} between 0 and 3`),
    check('menu_items_compare_at_check', sql`${t.compareAtPaisa} is null or ${t.compareAtPaisa} > 0`),
  ],
);

export const menuItemVariants = pgTable(
  'menu_item_variants',
  {
    id: pk(),
    orgId: orgId(),
    itemId: uuid('item_id').notNull(),
    nameEn: text('name_en').notNull(),
    nameUr: text('name_ur'),
    pricePaisa: paisa('price_paisa').notNull(),
    isDefault: boolean('is_default').notNull().default(false),
    sortOrder: integer('sort_order').notNull().default(0),
    archivedAt: ts('archived_at'),
  },
  (t) => [
    tenantKey('menu_item_variants', t),
    index('menu_item_variants_item_idx').on(t.orgId, t.itemId),
    check('menu_item_variants_price_check', sql`${t.pricePaisa} >= 0`),
  ],
);

export const modifierGroups = pgTable(
  'modifier_groups',
  {
    id: pk(),
    orgId: orgId(),
    nameEn: text('name_en').notNull(),
    nameUr: text('name_ur'),
    minSelect: integer('min_select').notNull().default(0),
    maxSelect: integer('max_select').notNull().default(1),
    required: boolean('required').notNull().default(false),
    archivedAt: ts('archived_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    tenantKey('modifier_groups', t),
    check('modifier_groups_range_check', sql`${t.minSelect} >= 0 and ${t.maxSelect} >= 1 and ${t.maxSelect} >= ${t.minSelect}`),
  ],
);

export const modifierOptions = pgTable(
  'modifier_options',
  {
    id: pk(),
    orgId: orgId(),
    groupId: uuid('group_id').notNull(),
    nameEn: text('name_en').notNull(),
    nameUr: text('name_ur'),
    priceDeltaPaisa: paisa('price_delta_paisa').notNull().default(0),
    isDefault: boolean('is_default').notNull().default(false),
    sortOrder: integer('sort_order').notNull().default(0),
    archivedAt: ts('archived_at'),
  },
  (t) => [tenantKey('modifier_options', t), index('modifier_options_group_idx').on(t.orgId, t.groupId)],
);

export const itemModifierGroups = pgTable(
  'item_modifier_groups',
  { orgId: orgId(), itemId: uuid('item_id').notNull(), groupId: uuid('group_id').notNull(), sortOrder: integer('sort_order').notNull().default(0) },
  (t) => [primaryKey({ columns: [t.orgId, t.itemId, t.groupId] })],
);

export const branchItemOverrides = pgTable(
  'branch_item_overrides',
  {
    orgId: orgId(),
    branchId: branchId(),
    itemId: uuid('item_id').notNull(),
    pricePaisa: paisa('price_paisa'),
    variantPrices: jsonb('variant_prices').$type<Record<string, number> | null>(),
    hidden: boolean('hidden').notNull().default(false),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.branchId, t.itemId] }), index('branch_item_overrides_org_idx').on(t.orgId, t.branchId)],
);

/** Live sold-out state. Not part of the published snapshot. */
export const itemAvailability = pgTable(
  'item_availability',
  {
    orgId: orgId(),
    branchId: branchId(),
    itemId: uuid('item_id').notNull(),
    isAvailable: boolean('is_available').notNull().default(true),
    unavailableUntil: ts('unavailable_until'),
    updatedBy: uuid('updated_by'),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.branchId, t.itemId] }), index('item_availability_org_idx').on(t.orgId, t.branchId)],
);

export const kitchenStations = pgTable(
  'kitchen_stations',
  {
    id: pk(),
    orgId: orgId(),
    branchId: branchId(),
    name: text('name').notNull(),
    sortOrder: integer('sort_order').notNull().default(0),
    isDefault: boolean('is_default').notNull().default(false),
    printEnabled: boolean('print_enabled').notNull().default(false),
    archivedAt: ts('archived_at'),
    createdAt: createdAt(),
  },
  (t) => [
    tenantKey('kitchen_stations', t),
    branchKey('kitchen_stations', t),
    uniqueIndex('kitchen_stations_one_default')
      .on(t.branchId)
      .where(sql`${t.isDefault} and ${t.archivedAt} is null`),
  ],
);

export const stationRoutes = pgTable(
  'station_routes',
  {
    id: pk(),
    orgId: orgId(),
    branchId: branchId(),
    categoryId: uuid('category_id'),
    itemId: uuid('item_id'),
    stationId: uuid('station_id').notNull(),
  },
  (t) => [
    tenantKey('station_routes', t),
    uniqueIndex('station_routes_category_key')
      .on(t.branchId, t.categoryId)
      .where(sql`${t.categoryId} is not null`),
    uniqueIndex('station_routes_item_key')
      .on(t.branchId, t.itemId)
      .where(sql`${t.itemId} is not null`),
    check('station_routes_target_check', sql`(${t.categoryId} is null) <> (${t.itemId} is null)`),
  ],
);

export const menuVersions = pgTable(
  'menu_versions',
  {
    id: pk(),
    orgId: orgId(),
    branchId: branchId(),
    version: integer('version').notNull(),
    snapshot: jsonb('snapshot').$type<unknown>().notNull(),
    publishedAt: ts('published_at').notNull().defaultNow(),
    publishedBy: uuid('published_by'),
  },
  (t) => [tenantKey('menu_versions', t), branchKey('menu_versions', t), unique('menu_versions_version_key').on(t.branchId, t.version)],
);

/** "Goes well with" (D-58): up to three other items suggested on the item and in the cart. */
export const menuItemPairings = pgTable(
  'menu_item_pairings',
  {
    orgId: orgId(),
    itemId: uuid('item_id').notNull(),
    pairedItemId: uuid('paired_item_id').notNull(),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.orgId, t.itemId, t.pairedItemId] }), check('menu_item_pairings_self_check', sql`${t.itemId} <> ${t.pairedItemId}`)],
);

/**
 * Timed deals such as a happy hour (D-58): a percentage off some items or categories on chosen days and hours,
 * in branch time. Published with the menu, applied by the server when the order is placed.
 */
export const menuDeals = pgTable(
  'menu_deals',
  {
    id: pk(),
    orgId: orgId(),
    branchId: branchIdNull(),
    nameEn: text('name_en').notNull(),
    nameUr: text('name_ur'),
    rateBps: integer('rate_bps').notNull(),
    /** mon … sun; empty means every day. */
    days: text('days').array().notNull().default(sql`'{}'::text[]`),
    /** Local HH:MM; both null means all day. A window may run past midnight. */
    fromTime: text('from_time'),
    toTime: text('to_time'),
    active: boolean('active').notNull().default(true),
    sortOrder: integer('sort_order').notNull().default(0),
    archivedAt: ts('archived_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    tenantKey('menu_deals', t),
    index('menu_deals_org_idx').on(t.orgId, t.sortOrder),
    check('menu_deals_rate_check', sql`${t.rateBps} between 100 and 9000`),
    check('menu_deals_window_check', sql`(${t.fromTime} is null) = (${t.toTime} is null)`),
  ],
);

/** What a deal applies to: each row is one item or one whole category. */
export const menuDealTargets = pgTable(
  'menu_deal_targets',
  {
    id: pk(),
    orgId: orgId(),
    dealId: uuid('deal_id').notNull(),
    itemId: uuid('item_id'),
    categoryId: uuid('category_id'),
  },
  (t) => [
    tenantKey('menu_deal_targets', t),
    index('menu_deal_targets_deal_idx').on(t.orgId, t.dealId),
    check('menu_deal_targets_one_check', sql`(${t.itemId} is null) <> (${t.categoryId} is null)`),
  ],
);
