import 'server-only';
import type { Tx } from '@/core/db';
import type { BranchContext } from '@/core/tenant';
import { getConfig } from '@/modules/config';
import { dishesUsing, returnForItem, returnForOrder, takeForOrder } from '@/modules/inventory';
import { setAvailabilityTx } from '@/modules/menu';
import { getOrder } from '@/modules/ordering';

/**
 * An order went to the kitchen: its ingredients come off stock, once (D-62). With "sold out at zero" on,
 * every dish that needs an ingredient that has just run out is marked sold out for guests and staff.
 */
export async function takeStockForOrder(tx: Tx, ctx: BranchContext, orderId: string): Promise<void> {
  const order = await getOrder(ctx, orderId, tx);
  if (order.status === 'CANCELLED' || order.status === 'REJECTED' || order.isWastage) return;
  const uses = order.items.filter((i) => i.status === 'active').map((i) => ({ menuItemId: i.menuItemId, variantId: i.variantId, optionIds: i.modifiers.map((m) => m.modifierOptionId), quantity: i.quantity }));
  const ranOut = await takeForOrder(tx, ctx, order.id, uses);
  if (!ranOut.length) return;
  const { config } = await getConfig(ctx, tx);
  if (!config.inventory.autoSoldOut) return;
  for (const id of await dishesUsing(tx, ctx, ranOut)) await setAvailabilityTx(tx, ctx, id, false, null);
}

/** Food already made is waste, not stock: only an order cancelled before cooking gives its ingredients back. */
export async function returnStockForOrder(tx: Tx, ctx: BranchContext, orderId: string): Promise<void> {
  const order = await getOrder(ctx, orderId, tx);
  if (order.isWastage) return;
  await returnForOrder(tx, ctx, orderId);
}

/** One line cancelled before cooking (D-65): its share of the ingredients comes back. */
export async function returnStockForItem(tx: Tx, ctx: BranchContext, orderId: string, orderItemId: string): Promise<void> {
  const order = await getOrder(ctx, orderId, tx);
  const item = order.items.find((i) => i.id === orderItemId);
  if (!item) return;
  await returnForItem(tx, ctx, orderId, orderItemId, { menuItemId: item.menuItemId, variantId: item.variantId, optionIds: item.modifiers.map((m) => m.modifierOptionId), quantity: item.quantity });
}
