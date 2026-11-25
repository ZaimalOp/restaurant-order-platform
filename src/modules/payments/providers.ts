import 'server-only';
import { z } from 'zod';

import { env } from '@/core/env';
import { hmac, randomToken, safeEqual } from '@/core/ids';
import type { TenantContext } from '@/core/tenant';
import { clock } from '@/core/time';

/** Payment provider adapter (§15.1). Amounts are integer paisa (see DECISIONS D-39). */
export interface ProviderEvent {
  eventId: string;
  providerRef: string;
  status: 'SUCCEEDED' | 'FAILED' | 'EXPIRED';
  amountPaisa: number;
  currency: string;
  reference: string;
}
export interface PaymentProvider {
  key: string;
  capabilities: { dynamicQr: boolean; webhook: boolean; statusInquiry: boolean; refund: boolean };
  createPayment(
    ctx: TenantContext,
    req: { billId: string; amountPaisa: number; currency: 'PKR'; reference: string; returnUrl?: string },
  ): Promise<{ providerRef: string; display: { type: 'qr' | 'redirect' | 'instructions'; qrPayload?: string; url?: string; text?: string }; expiresAt?: Date }>;
  verifyWebhook(headers: Headers, rawBody: string): Promise<{ valid: boolean; event?: ProviderEvent }>;
  getStatus?(providerRef: string): Promise<'PENDING' | 'SUCCEEDED' | 'FAILED' | 'EXPIRED'>;
  refund?(providerRef: string, amountPaisa: number): Promise<{ ok: boolean; reference?: string }>;
}

const secret = () => env().PAYMENT_MOCK_SECRET ?? hmac(env().GUEST_COOKIE_SECRET, 'mock-payments');
const bodySchema = z.object({
  eventId: z.string().min(6),
  providerRef: z.string(),
  status: z.enum(['SUCCEEDED', 'FAILED', 'EXPIRED']),
  amountPaisa: z.number().int(),
  currency: z.string(),
  reference: z.string(),
  at: z.number(),
});

export const signMock = (rawBody: string): string => hmac(secret(), rawBody);

/** Simulated provider for the demo and tests. Its webhook is signed and checked exactly like a real one. */
export const mockProvider: PaymentProvider = {
  key: 'mock',
  capabilities: { dynamicQr: true, webhook: true, statusInquiry: false, refund: false },
  async createPayment(_ctx, req) {
    const providerRef = `mock_${randomToken(12)}`;
    return { providerRef, display: { type: 'qr', qrPayload: `DEMO-PAYMENT|${providerRef}|${req.amountPaisa}|${req.reference}` }, expiresAt: new Date(clock.now().getTime() + 15 * 60_000) };
  },
  async verifyWebhook(headers, rawBody) {
    const sig = headers.get('x-mock-signature') ?? '';
    if (!safeEqual(sig, signMock(rawBody))) return { valid: false };
    const parsed = bodySchema.safeParse(JSON.parse(rawBody));
    if (!parsed.success) return { valid: false };
    // Old messages are refused, so a captured webhook cannot be replayed later.
    if (Math.abs(clock.now().getTime() - parsed.data.at) > 10 * 60_000) return { valid: false };
    return { valid: true, event: parsed.data };
  },
};

const registry = new Map<string, PaymentProvider>([[mockProvider.key, mockProvider]]);
export const registerPaymentProvider = (p: PaymentProvider): void => void registry.set(p.key, p);
export const paymentProvider = (key: string): PaymentProvider | undefined => registry.get(key);
