import { check, date, index, integer, pgTable, primaryKey, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

import { branchId, createdAt, oneOf, orgId, paisa, pk, tenantKey, ts, updatedAt, version } from '@/core/db/columns';

export const STOCK_UNITS = ['g', 'ml', 'pc'] as const;
export const STOCK_MOVES = ['sale', 'sale_undo', 'item_undo', 'receive', 'waste', 'count'] as const;
export const WASTE_REASONS = ['expired', 'spoiled', 'damaged', 'overcooked', 'staff_meal', 'other'] as const;
/** How a supplier was paid (D-68); the same list as expenses, kept here so inventory reads no other module. */
export const SUPPLIER_PAY_WAYS = ['cash', 'bank', 'card', 'wallet', 'cheque'] as const;

/** Who the restaurant buys from (D-68), shared by its branches. */
export const suppliers = pgTable(
  'suppliers',
  {
    id: pk(),
    orgId: orgId(),
    name: text('name').notNull(),
    phone: text('phone'),
    note: text('note'),
    archivedAt: ts('archived_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [tenantKey('suppliers', t), index('suppliers_org_idx').on(t.orgId, t.name)],
);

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
    /** Who it is usually bought from, for the reorder list (D-68). */
    supplierId: uuid('supplier_id'),
    archivedAt: ts('archived_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    tenantKey('stock_items', t),
    index('stock_items_org_idx').on(t.orgId, t.nameEn),
    oneOf('stock_items_unit_check', t.unit, STOCK_UNITS),
    check('stock_items_cost_check', sql`${t.costPer1000Paisa} >= 0`),
  ],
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
    /** "Order up to": the reorder list suggests buying back to this level (D-68). */
    parLevel: integer('par_level').notNull().default(0),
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
  (t) => [
    tenantKey('recipe_lines', t),
    index('recipe_lines_item_idx').on(t.orgId, t.menuItemId),
    check('recipe_lines_quantity_check', sql`${t.quantity} > 0`),
  ],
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
    /** For a 'receive' from a supplier's bill (D-68). */
    purchaseId: uuid('purchase_id'),
    /** For 'waste': why (D-68). */
    reason: text('reason'),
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
    // Each of these three fits a foreign key. Without them, deleting or cancelling an order read the restaurant's whole
    // stock log (D-91). Partial, so a sale is written to one of them, as before.
    index('stock_moves_purchase_idx').on(t.orgId, t.purchaseId).where(sql`${t.purchaseId} is not null`),
    index('stock_moves_order_idx').on(t.orgId, t.orderId).where(sql`${t.orderId} is not null`),
    index('stock_moves_order_item_idx').on(t.orgId, t.orderItemId).where(sql`${t.orderItemId} is not null`),
    check(
      'stock_moves_reason_check',
      sql`${t.reason} is null or ${t.reason} in ('expired', 'spoiled', 'damaged', 'overcooked', 'staff_meal', 'other')`,
    ),
  ],
);

/**
 * A supplier's bill (D-68): what came in (as 'receive' moves carrying its id), what it cost, and how much was paid
 * on the spot. The rest is owed to the supplier until a supplier payment covers it. Voided, never deleted.
 */
export const stockPurchases = pgTable(
  'stock_purchases',
  {
    id: pk(),
    orgId: orgId(),
    branchId: branchId(),
    supplierId: uuid('supplier_id'),
    billNo: text('bill_no'),
    /** A photo of the supplier's bill, in private storage (D-69). */
    receiptPath: text('receipt_path'),
    purchasedOn: date('purchased_on', { mode: 'string' }).notNull(),
    totalPaisa: paisa('total_paisa').notNull(),
    paidPaisa: paisa('paid_paisa').notNull().default(0),
    payWay: text('pay_way').$type<(typeof SUPPLIER_PAY_WAYS)[number]>(),
    note: text('note'),
    actorId: uuid('actor_id'),
    idempotencyKey: text('idempotency_key').notNull(),
    voidedAt: ts('voided_at'),
    voidReason: text('void_reason'),
    createdAt: createdAt(),
  },
  (t) => [
    tenantKey('stock_purchases', t),
    index('stock_purchases_branch_idx').on(t.orgId, t.branchId, t.purchasedOn),
    index('stock_purchases_supplier_idx').on(t.orgId, t.supplierId),
    uniqueIndex('stock_purchases_idempotency_key').on(t.orgId, t.idempotencyKey),
    check(
      'stock_purchases_amounts_check',
      sql`${t.totalPaisa} >= 0 and ${t.paidPaisa} >= 0 and ${t.paidPaisa} <= ${t.totalPaisa}`,
    ),
    check(
      'stock_purchases_pay_way_check',
      sql`${t.payWay} is null or ${t.payWay} in ('cash', 'bank', 'card', 'wallet', 'cheque')`,
    ),
    check('stock_purchases_supplier_paid_check', sql`${t.supplierId} is not null or ${t.paidPaisa} = ${t.totalPaisa}`),
  ],
);

/** Money paid to a supplier against what is owed (D-68). Voided, never deleted. */
export const supplierPayments = pgTable(
  'supplier_payments',
  {
    id: pk(),
    orgId: orgId(),
    branchId: branchId(),
    supplierId: uuid('supplier_id').notNull(),
    amountPaisa: paisa('amount_paisa').notNull(),
    paidOn: date('paid_on', { mode: 'string' }).notNull(),
    payWay: text('pay_way').$type<(typeof SUPPLIER_PAY_WAYS)[number]>().notNull(),
    note: text('note'),
    actorId: uuid('actor_id'),
    idempotencyKey: text('idempotency_key').notNull(),
    voidedAt: ts('voided_at'),
    voidReason: text('void_reason'),
    createdAt: createdAt(),
  },
  (t) => [
    tenantKey('supplier_payments', t),
    index('supplier_payments_supplier_idx').on(t.orgId, t.supplierId),
    index('supplier_payments_branch_idx').on(t.orgId, t.branchId, t.paidOn),
    uniqueIndex('supplier_payments_idempotency_key').on(t.orgId, t.idempotencyKey),
    oneOf('supplier_payments_pay_way_check', t.payWay, SUPPLIER_PAY_WAYS),
    check('supplier_payments_amount_check', sql`${t.amountPaisa} > 0`),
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
  (t) => [
    tenantKey('option_recipe_lines', t),
    index('option_recipe_lines_option_idx').on(t.orgId, t.modifierOptionId),
    check('option_recipe_lines_quantity_check', sql`${t.quantity} > 0`),
  ],
);
