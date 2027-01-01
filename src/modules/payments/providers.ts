import 'server-only';
import { z } from 'zod';

import { env } from '@/core/env';
import { hmac, randomToken, safeEqual } from '@/core/ids';
import type { CurrencyCode } from '@/core/money';
import type { CountryCode } from '@/core/region';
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

/** The restaurant's own merchant account at this provider (D-61): the platform never holds the money. */
export interface MerchantAccount {
  creds: Record<string, string>;
  /** The provider's test system: no real money moves. */
  sandbox: boolean;
}

export interface CreateInput {
  billId: string;
  amountPaisa: number;
  currency: CurrencyCode;
  reference: string;
  /** Where the provider sends the guest back, and where it posts its notification. */
  returnUrl: string;
  notifyUrl: string;
}

/** What the guest's phone does next: show a QR, or post a form to the provider's own payment page. */
export interface PaymentDisplay {
  type: 'qr' | 'redirect' | 'instructions' | 'form';
  qrPayload?: string;
  url?: string;
  text?: string;
  fields?: Record<string, string>;
}

export interface PaymentProvider {
  key: string;
  capabilities: { dynamicQr: boolean; webhook: boolean; statusInquiry: boolean; refund: boolean };
  /** Credential fields the owner fills in; secret ones are never shown again. */
  fields: { key: string; secret: boolean }[];
  /** Only for restaurants in these countries; everywhere when left out (D-89). */
  countries?: readonly CountryCode[];
  /** Not yet tried against the provider's sandbox: the owner is told before switching it on. */
  unverified?: boolean;
  createPayment(ctx: TenantContext, req: CreateInput, account: MerchantAccount | null): Promise<{ providerRef: string; display: PaymentDisplay; expiresAt?: Date }>;
  /** `accountFor` finds the merchant account behind a provider reference, so a notification is checked with that restaurant's keys. */
  verifyWebhook(headers: Headers, rawBody: string, accountFor: (providerRef: string) => Promise<MerchantAccount | null>): Promise<{ valid: boolean; event?: ProviderEvent }>;
  /** Server-to-server status check. Only an explicit success counts; anything unclear stays PENDING. */
  getStatus?(providerRef: string, account: MerchantAccount | null): Promise<{ status: 'PENDING' | 'SUCCEEDED' | 'FAILED'; amountPaisa?: number }>;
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
  fields: [],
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
/** The providers a restaurant in this country can use. */
export const paymentProviders = (country: CountryCode): PaymentProvider[] => [...registry.values()].filter((p) => !p.countries || p.countries.includes(country));
