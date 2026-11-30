import { check, index, integer, pgTable, primaryKey, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

import { branchId, createdAt, oneOf, orgId, paisa, pk, tenantKey, ts, updatedAt, version } from '@/core/db/columns';

export const STOCK_UNITS = ['g', 'ml', 'pc'] as const;
export const STOCK_MOVES = ['sale', 'sale_undo', 'item_undo', 'receive', 'waste', 'count'] as const;

/**
 * Ingredients and packaging (D-62), shared by the restaurant's branches. Quantities are whole base units
 * (grams, millilitres, pieces); cost is paisa per 1,000 units (per kg, per litre, per 1,000 pieces).
 */
export const stockItems = pgTable(
  'stock_items',
  {
    id: pk(),
    orgId: orgId(),
    nameEn: text('name_en').notNull(),
    nameUr: text('name_ur'),
    unit: text('unit').$type<(typeof STOCK_UNITS)[number]>().notNull(),
    costPer1000Paisa: paisa('cost_per_1000_paisa').notNull().default(0),
    archivedAt: ts('archived_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [tenantKey('stock_items', t), index('stock_items_org_idx').on(t.orgId, t.nameEn), oneOf('stock_items_unit_check', t.unit, STOCK_UNITS), check('stock_items_cost_check', sql`${t.costPer1000Paisa} >= 0`)],
);

/** How much of each item a branch has. May go below zero: sales are never blocked by a count that is wrong. */
export const stockLevels = pgTable(
  'stock_levels',
  {
    orgId: orgId(),
    branchId: branchId(),
    stockItemId: uuid('stock_item_id').notNull(),
    onHand: integer('on_hand').notNull().default(0),
    lowAt: integer('low_at').notNull().default(0),
    version: version(),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.branchId, t.stockItemId] }), index('stock_levels_org_idx').on(t.orgId, t.branchId)],
);

/** What one dish uses. A line with a size applies to that size only; lines without one apply to every size. */
export const recipeLines = pgTable(
  'recipe_lines',
  {
    id: pk(),
    orgId: orgId(),
    menuItemId: uuid('menu_item_id').notNull(),
    variantId: uuid('variant_id'),
    stockItemId: uuid('stock_item_id').notNull(),
    quantity: integer('quantity').notNull(),
  },
  (t) => [tenantKey('recipe_lines', t), index('recipe_lines_item_idx').on(t.orgId, t.menuItemId), check('recipe_lines_quantity_check', sql`${t.quantity} > 0`)],
);

/** Every change to stock, append-only. An order is taken off stock once and put back at most once. */
export const stockMoves = pgTable(
  'stock_moves',
  {
    id: pk(),
    orgId: orgId(),
    branchId: branchId(),
    stockItemId: uuid('stock_item_id').notNull(),
    kind: text('kind').$type<(typeof STOCK_MOVES)[number]>().notNull(),
    quantity: integer('quantity').notNull(),
    /** Cost of this move at the time, for food-cost reports. */
    costPaisa: paisa('cost_paisa').notNull().default(0),
    orderId: uuid('order_id'),
    /** For 'item_undo': the one cancelled line whose share came back. */
    orderItemId: uuid('order_item_id'),
    note: text('note'),
    actorId: uuid('actor_id'),
    createdAt: createdAt(),
  },
  (t) => [
    tenantKey('stock_moves', t),
    index('stock_moves_branch_idx').on(t.orgId, t.branchId, t.createdAt),
    uniqueIndex('stock_moves_order_once_key')
      .on(t.orgId, t.orderId, t.stockItemId, t.kind)
      .where(sql`${t.kind} in ('sale', 'sale_undo')`),
    uniqueIndex('stock_moves_item_once_key')
      .on(t.orgId, t.orderItemId, t.stockItemId)
      .where(sql`${t.kind} = 'item_undo'`),
    oneOf('stock_moves_kind_check', t.kind, STOCK_MOVES),
  ],
);

/** What one extra (a modifier option such as "extra cheese") uses, per portion it is added to (D-65). */
export const optionRecipeLines = pgTable(
  'option_recipe_lines',
  {
    id: pk(),
    orgId: orgId(),
    modifierOptionId: uuid('modifier_option_id').notNull(),
    stockItemId: uuid('stock_item_id').notNull(),
    quantity: integer('quantity').notNull(),
  },
  (t) => [tenantKey('option_recipe_lines', t), index('option_recipe_lines_option_idx').on(t.orgId, t.modifierOptionId), check('option_recipe_lines_quantity_check', sql`${t.quantity} > 0`)],
);
