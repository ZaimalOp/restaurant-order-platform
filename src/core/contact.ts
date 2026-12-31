/** A WhatsApp chat with us, the message already typed (D-88). Null when no number is set. Safe in the browser. */
export function whatsappHref(text: string): string | null {
  const number = (process.env.NEXT_PUBLIC_CONTACT_WHATSAPP ?? '').replace(/\D/g, '');
  return number ? `https://wa.me/${number}?text=${encodeURIComponent(text)}` : null;
}
