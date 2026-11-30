import { z } from 'zod';

export * from './domain/order';

/** One cart submission. Prices are sent only so a change can be noticed; the server never charges them. */
export const cartLineSchema = z.object({
  itemId: z.uuid(),
  variantId: z.uuid().nullish(),
  optionIds: z.array(z.uuid()).max(40).default([]),
  quantity: z.number().int().min(1).max(100),
  note: z.string().trim().max(500).nullish(),
  seenUnitPaisa: z.number().int().nonnegative(),
});
export type CartLine = z.infer<typeof cartLineSchema>;

export const placeOrderSchema = z.object({
  idempotencyKey: z.string().min(8).max(80),
  lines: z.array(cartLineSchema).min(1).max(100),
  note: z.string().trim().max(500).nullish(),
  /** At a takeaway point, the first order says who collects it and when (D-60). Null time: as soon as it is ready. */
  pickup: z.object({ name: z.string().trim().min(1).max(40), at: z.iso.datetime({ offset: true }).nullish() }).nullish(),
});
export type PlaceOrderInput = z.infer<typeof placeOrderSchema>;
