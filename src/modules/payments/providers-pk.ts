import 'server-only';
import { createCipheriv, createHmac } from 'node:crypto';

import { randomToken, safeEqual } from '@/core/ids';
import { clock } from '@/core/time';
import type { PaymentProvider, ProviderEvent } from './providers';

/**
 * JazzCash and Easypaisa (D-61). Written from the hosted-checkout patterns their merchant guides describe;
 * neither publishes its guide openly, so both are marked unverified until a restaurant's sandbox account
 * has been tried. Nothing here can mark a bill paid on its own: the pipeline still needs a correctly signed
 * notification or an explicit success from the provider's status service, and the amount must match.
 */

const pad = (n: number) => String(n).padStart(2, '0');
/** yyyyMMddHHmmss in Pakistan time, as both providers expect. */
export function pkStamp(d: Date): string {
  const p = new Date(d.getTime() + 5 * 3_600_000);
  return `${p.getUTCFullYear()}${pad(p.getUTCMonth() + 1)}${pad(p.getUTCDate())}${pad(p.getUTCHours())}${pad(p.getUTCMinutes())}${pad(p.getUTCSeconds())}`;
}
const alnum = (s: string, max: number) => s.replace(/[^A-Za-z0-9]/g, '').slice(0, max);

function parseBody(raw: string): Record<string, string> {
  const t = raw.trim();
  if (t.startsWith('{')) {
    const o = JSON.parse(t) as Record<string, unknown>;
    return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v == null ? '' : String(v)]));
  }
  return Object.fromEntries(new URLSearchParams(t));
}

// ── JazzCash ────────────────────────────────────────────────────────────────
/** pp_SecureHash: HMAC-SHA256 keyed with the integrity salt over "salt&v1&v2…" (non-empty pp_ fields, sorted by name). */
export function jazzcashHash(fields: Record<string, string>, salt: string): string {
  const values = Object.keys(fields)
    .filter((k) => k.startsWith('pp') && k !== 'pp_SecureHash' && fields[k] !== '')
    .sort()
    .map((k) => fields[k]);
  return createHmac('sha256', salt)
    .update([salt, ...values].join('&'))
    .digest('hex')
    .toUpperCase();
}
const JAZZ = {
  live: 'https://payments.jazzcash.com.pk',
  sandbox: 'https://sandbox.jazzcash.com.pk',
  form: '/CustomerPortal/transactionmanagement/merchantform/',
  inquiry: '/ApplicationAPI/API/PaymentInquiry/Inquire',
};

export const jazzcashProvider: PaymentProvider = {
  key: 'jazzcash',
  capabilities: { dynamicQr: false, webhook: true, statusInquiry: true, refund: false },
  fields: [
    { key: 'merchantId', secret: false },
    { key: 'password', secret: true },
    { key: 'integritySalt', secret: true },
  ],
  unverified: true,
  countries: ['PK'],
  async createPayment(_ctx, req, account) {
    if (!account) throw new Error('JazzCash is not set up for this branch');
    const now = clock.now();
    const providerRef = `T${pkStamp(now)}${randomToken(6).replace(/[^A-Za-z0-9]/g, '').slice(0, 5)}`.slice(0, 20);
    const fields: Record<string, string> = {
      pp_Version: '1.1',
      pp_TxnType: '',
      pp_Language: 'EN',
      pp_MerchantID: account.creds.merchantId,
      pp_SubMerchantID: '',
      pp_Password: account.creds.password,
      pp_BankID: '',
      pp_ProductID: '',
      pp_TxnRefNo: providerRef,
      pp_Amount: String(req.amountPaisa),
      pp_TxnCurrency: 'PKR',
      pp_TxnDateTime: pkStamp(now),
      pp_BillReference: alnum(req.reference, 20),
      pp_Description: `Bill ${alnum(req.reference, 30)}`,
      pp_TxnExpiryDateTime: pkStamp(new Date(now.getTime() + 15 * 60_000)),
      pp_ReturnURL: req.returnUrl,
      ppmpf_1: '',
      ppmpf_2: '',
      ppmpf_3: '',
      ppmpf_4: '',
      ppmpf_5: '',
    };
    fields.pp_SecureHash = jazzcashHash(fields, account.creds.integritySalt);
    return { providerRef, display: { type: 'form', url: `${account.sandbox ? JAZZ.sandbox : JAZZ.live}${JAZZ.form}`, fields }, expiresAt: new Date(now.getTime() + 15 * 60_000) };
  },
  async verifyWebhook(_headers, rawBody, accountFor) {
    const f = parseBody(rawBody);
    const ref = f.pp_TxnRefNo;
    if (!ref || !f.pp_SecureHash) return { valid: false };
    const account = await accountFor(ref);
    if (!account || !safeEqual(f.pp_SecureHash.toUpperCase(), jazzcashHash(f, account.creds.integritySalt))) return { valid: false };
    const ok = f.pp_ResponseCode === '000';
    const event: ProviderEvent = { eventId: `${ref}:${f.pp_ResponseCode ?? ''}:${f.pp_Amount ?? ''}`, providerRef: ref, status: ok ? 'SUCCEEDED' : 'FAILED', amountPaisa: Number(f.pp_Amount), currency: f.pp_TxnCurrency || 'PKR', reference: f.pp_BillReference ?? '' };
    return { valid: true, event };
  },
  async getStatus(providerRef, account) {
    if (!account) return { status: 'PENDING' };
    const body: Record<string, string> = { pp_TxnRefNo: providerRef, pp_MerchantID: account.creds.merchantId, pp_Password: account.creds.password };
    body.pp_SecureHash = jazzcashHash(body, account.creds.integritySalt);
    const r = await fetch(`${account.sandbox ? JAZZ.sandbox : JAZZ.live}${JAZZ.inquiry}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(10_000) });
    if (!r.ok) return { status: 'PENDING' };
    const f = parseBody(await r.text());
    // A signed answer only, and only an explicit success settles anything.
    if (f.pp_SecureHash && !safeEqual(f.pp_SecureHash.toUpperCase(), jazzcashHash(f, account.creds.integritySalt))) return { status: 'PENDING' };
    if (f.pp_ResponseCode === '000' && (f.pp_PaymentResponseCode === '000' || /complet|success/i.test(f.pp_Status ?? ''))) return { status: 'SUCCEEDED', amountPaisa: f.pp_Amount ? Number(f.pp_Amount) : undefined };
    return { status: 'PENDING' };
  },
};

// ── Easypaisa (Easypay hosted checkout) ─────────────────────────────────────
/** merchantHashedReq: AES-128-ECB with the hash key over the request's fields sorted by name, base64. */
export function easypaisaHash(fields: Record<string, string>, hashKey: string): string {
  const text = Object.keys(fields)
    .filter((k) => k !== 'merchantHashedReq')
    .sort()
    .map((k) => `${k}=${fields[k]}`)
    .join('&');
  const c = createCipheriv('aes-128-ecb', Buffer.from(hashKey.padEnd(16, '\0').slice(0, 16), 'utf8'), null);
  return Buffer.concat([c.update(text, 'utf8'), c.final()]).toString('base64');
}
const EASY = {
  live: 'https://easypay.easypaisa.com.pk',
  sandbox: 'https://easypaystg.easypaisa.com.pk',
  form: '/easypay/Index.jsf',
  inquiry: '/easypay-service/rest/v4/inquire-transaction',
};
const EASY_HOSTS = new Set(['easypay.easypaisa.com.pk', 'easypaystg.easypaisa.com.pk']);

export const easypaisaProvider: PaymentProvider = {
  key: 'easypaisa',
  capabilities: { dynamicQr: false, webhook: true, statusInquiry: true, refund: false },
  fields: [
    { key: 'storeId', secret: false },
    { key: 'accountNumber', secret: false },
    { key: 'username', secret: false },
    { key: 'password', secret: true },
    { key: 'hashKey', secret: true },
  ],
  unverified: true,
  countries: ['PK'],
  async createPayment(_ctx, req, account) {
    if (!account) throw new Error('Easypaisa is not set up for this branch');
    const now = clock.now();
    const providerRef = alnum(`E${pkStamp(now)}${randomToken(6)}`, 20);
    const exp = pkStamp(new Date(now.getTime() + 15 * 60_000));
    const fields: Record<string, string> = {
      amount: (req.amountPaisa / 100).toFixed(1),
      autoRedirect: '1',
      expiryDate: `${exp.slice(0, 8)} ${exp.slice(8)}`,
      orderRefNum: providerRef,
      paymentMethod: 'MA_PAYMENT_METHOD',
      postBackURL: req.returnUrl,
      storeId: account.creds.storeId,
    };
    fields.merchantHashedReq = easypaisaHash(fields, account.creds.hashKey);
    return { providerRef, display: { type: 'form', url: `${account.sandbox ? EASY.sandbox : EASY.live}${EASY.form}`, fields }, expiresAt: new Date(now.getTime() + 15 * 60_000) };
  },
  /**
   * Easypay's notification carries only a link to the result on its own server. The link is followed only to
   * Easypay's hosts, over HTTPS, so the answer comes from Easypay itself, not from whoever called us.
   */
  async verifyWebhook(headers, rawBody, accountFor) {
    const f = parseBody(rawBody);
    const link = f.url ?? '';
    let target: URL;
    try {
      target = new URL(link);
    } catch {
      return { valid: false };
    }
    if (target.protocol !== 'https:' || !EASY_HOSTS.has(target.hostname)) return { valid: false };
    // No redirects: the answer must come from the Easypay host checked above, not wherever it points.
    const r = await fetch(target, { redirect: 'error', signal: AbortSignal.timeout(10_000) }).catch(() => null);
    if (!r || !r.ok) return { valid: false };
    const d = parseBody(await r.text());
    const ref = d.order_id ?? d.orderId ?? '';
    if (!ref || !(await accountFor(ref))) return { valid: false };
    const paid = /^paid$/i.test(d.transaction_status ?? d.transactionStatus ?? '');
    const amount = Math.round(Number(d.transaction_amount ?? d.transactionAmount ?? 'NaN') * 100);
    return { valid: true, event: { eventId: `${ref}:${d.transaction_id ?? d.transactionId ?? ''}:${paid ? 'paid' : 'other'}`, providerRef: ref, status: paid ? 'SUCCEEDED' : 'FAILED', amountPaisa: amount, currency: 'PKR', reference: '' } };
  },
  async getStatus(providerRef, account) {
    if (!account) return { status: 'PENDING' };
    const r = await fetch(`${account.sandbox ? EASY.sandbox : EASY.live}${EASY.inquiry}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', credentials: Buffer.from(`${account.creds.username}:${account.creds.password}`).toString('base64') },
      body: JSON.stringify({ orderId: providerRef, storeId: account.creds.storeId, accountNum: account.creds.accountNumber }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!r.ok) return { status: 'PENDING' };
    const d = parseBody(await r.text());
    if (/^paid$/i.test(d.transactionStatus ?? '')) return { status: 'SUCCEEDED', amountPaisa: d.transactionAmount ? Math.round(Number(d.transactionAmount) * 100) : undefined };
    return { status: 'PENDING' };
  },
};

