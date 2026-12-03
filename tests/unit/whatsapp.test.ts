import { describe, expect, it } from 'vitest';

import { canSendWhatsApp, pkWhatsAppNumber } from '@/core/whatsapp';

describe('WhatsApp numbers (D-76)', () => {
  it('turns Pakistani mobiles into the international form and refuses anything else', () => {
    expect(pkWhatsAppNumber('0300 1234567')).toBe('923001234567');
    expect(pkWhatsAppNumber('+92 300-1234567')).toBe('923001234567');
    expect(pkWhatsAppNumber('042 35712345')).toBeNull(); // a landline
    expect(pkWhatsAppNumber(null)).toBeNull();
  });
  it('sends nothing until the WhatsApp Business API is set up', () => {
    expect(canSendWhatsApp()).toBe(false);
  });
});
