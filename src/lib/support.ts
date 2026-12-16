/** Public contact links accept contact details, never arbitrary destinations. */
export function supportPhoneDigits(value: string): string | null {
  const text = value.trim();
  if (!text || text.length > 40 || !/^\+?[0-9 ()-]+$/.test(text)) return null;
  const digits = text.replace(/[^0-9]/g, '');
  // A local ten-digit number is Indian. An explicit + always keeps its country code.
  if (!text.startsWith('+') && /^[1-9][0-9]{9}$/.test(digits)) return '91' + digits;
  if (text.startsWith('+') && /^[1-9][0-9]{7,14}$/.test(digits)) return digits;
  // WhatsApp stores international numbers without the +.
  if (/^[1-9][0-9]{10,14}$/.test(digits)) return digits;
  return null;
}

export function supportPhoneLabel(value: string): string | null {
  const digits = supportPhoneDigits(value);
  if (!digits) return null;
  if (/^91[0-9]{10}$/.test(digits)) return '+91 ' + digits.slice(2, 7) + ' ' + digits.slice(7);
  return '+' + digits;
}

export function supportTelephoneHref(value: string): string | null {
  const digits = supportPhoneDigits(value);
  return digits ? 'tel:+' + digits : null;
}

export function supportWhatsAppHref(value: string, message = ''): string | null {
  const digits = supportPhoneDigits(value);
  if (!digits) return null;
  return 'https://wa.me/' + digits + (message ? '?text=' + encodeURIComponent(message) : '');
}

export function validSupportEmail(value: string): boolean {
  const email = value.trim();
  return email.length <= 254 && /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/.test(email);
}

export function supportEmailHref(value: string, subject = ''): string | null {
  const email = value.trim();
  if (!validSupportEmail(email)) return null;
  // Encoding prevents contact details from injecting extra mailto headers.
  return 'mailto:' + encodeURIComponent(email) + (subject ? '?subject=' + encodeURIComponent(subject) : '');
}

export const supportChatMessage = 'Hello ELAM! I have a question about your pickles or an order.';
export const wholesaleChatMessage = 'Hello ELAM! I would like to ask about wholesale orders.\nVarieties:\nQuantity:\nDelivery PIN:\nRequired date:';
