import { describe, expect, it } from 'vitest';

import { canSendWhatsApp, whatsAppNumber } from '@/core/whatsapp';

describe('WhatsApp numbers (D-76)', () => {
  it('turns Pakistani mobiles into the international form and refuses anything else', () => {
    expect(whatsAppNumber('0300 1234567', 'PK')).toBe('923001234567');
    expect(whatsAppNumber('+92 300-1234567', 'PK')).toBe('923001234567');
    expect(whatsAppNumber('042 35712345', 'PK')).toBeNull(); // a landline
    expect(whatsAppNumber(null, 'PK')).toBeNull();
  });
  it('sends nothing until the WhatsApp Business API is set up', () => {
    expect(canSendWhatsApp()).toBe(false);
  });
});
