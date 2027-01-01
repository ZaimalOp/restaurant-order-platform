import 'server-only';

import { env } from '../env';
import { log } from '../logging';
import { mobileNumber, type CountryCode } from '../region';

/** A mobile number as WhatsApp wants it: 03xx… or +92 3xx… in Pakistan → 923xx…; null when it is not one. */
export const whatsAppNumber = (phone: string | null | undefined, country: CountryCode): string | null => mobileNumber(phone, country)?.slice(1) ?? null;

/** Whether the restaurant owner's WhatsApp messages can go out (D-76): the WhatsApp Business Cloud API is set up. */
export const canSendWhatsApp = (): boolean => Boolean(env().WHATSAPP_TOKEN && env().WHATSAPP_PHONE_ID && env().WHATSAPP_SUMMARY_TEMPLATE);

/**
 * Sends an approved template message (business-initiated messages must use one). The template's body has three
 * parameters: {{1}} title, {{2}} the summary, {{3}} the link. Without the API set up nothing is sent.
 */
export async function sendWhatsAppSummary(to: string, params: [string, string, string], language: 'en' | 'ur' = 'en'): Promise<boolean> {
  const { WHATSAPP_TOKEN, WHATSAPP_PHONE_ID, WHATSAPP_SUMMARY_TEMPLATE } = env();
  if (!WHATSAPP_TOKEN || !WHATSAPP_PHONE_ID || !WHATSAPP_SUMMARY_TEMPLATE) return false;
  const res = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(WHATSAPP_PHONE_ID)}/messages`, {
    method: 'POST',
    headers: { authorization: `Bearer ${WHATSAPP_TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to,
      type: 'template',
      template: {
        name: WHATSAPP_SUMMARY_TEMPLATE,
        language: { code: language === 'ur' ? 'ur' : 'en' },
        // WhatsApp refuses new lines and long runs of spaces inside template parameters.
        components: [{ type: 'body', parameters: params.map((text) => ({ type: 'text', text: text.replace(/\s+/g, ' ').slice(0, 1000) })) }],
      },
    }),
    signal: AbortSignal.timeout(10_000),
  }).catch((e: unknown) => {
    log.error('whatsapp send failed', { error: e });
    return null;
  });
  if (!res?.ok) {
    log.error('whatsapp refused', { status: res?.status ?? 0 });
    return false;
  }
  return true;
}
