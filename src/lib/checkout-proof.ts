import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

export const checkoutCookie = 'elam_checkout_attempt';
export const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export type CheckoutProof = {
  v: 1; operation: string; lines: { pack: string; quantity: number }[];
  pin: string; total: number; issued: number; expires: number;
};
const recoverySeconds = 7 * 24 * 60 * 60;
function secret(key: string) { if (key.length < 32) throw Error('Checkout signing is not configured.'); return key; }
function tag(body: string, key: string) {
  return createHmac('sha256', secret(key)).update('elam-checkout-v1.' + body).digest('base64url');
}
export function issueCheckoutProof(input: Omit<CheckoutProof, 'v' | 'issued' | 'expires'>, key: string, now = Date.now()) {
  const issued = Math.floor(now / 1000);
  const document: CheckoutProof = { ...input, v: 1, issued, expires: issued + recoverySeconds };
  const body = Buffer.from(JSON.stringify(document)).toString('base64url');
  return body + '.' + tag(body, key);
}
export function readCheckoutProof(value: string, key: string, now = Date.now()): CheckoutProof | null {
  if (!value || value.length > 5000) return null;
  const parts = value.split('.');
  if (parts.length !== 2) return null;
  const [body, received] = parts;
  if (!body || !/^[A-Za-z0-9_-]+$/.test(body) || !/^[A-Za-z0-9_-]{43}$/.test(received)) return null;
  const expected = tag(body, key);
  if (received.length !== expected.length || !timingSafeEqual(Buffer.from(received), Buffer.from(expected))) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as CheckoutProof;
    const seconds = Math.floor(now / 1000);
    if (p.v !== 1 || typeof p.operation !== 'string' || !uuidPattern.test(p.operation) || typeof p.pin !== 'string' || !/^[1-9][0-9]{5}$/.test(p.pin) ||
      !Number.isSafeInteger(p.total) || p.total < 100 || p.total > 10_000_000 ||
      !Number.isSafeInteger(p.issued) || !Number.isSafeInteger(p.expires) || p.issued > seconds + 60 ||
      p.expires !== p.issued + recoverySeconds || p.expires <= seconds ||
      !Array.isArray(p.lines) || p.lines.length < 1 || p.lines.length > 20 ||
      !p.lines.every(l => l && typeof l.pack === 'string' && uuidPattern.test(l.pack) && Number.isInteger(l.quantity) && l.quantity >= 1 && l.quantity <= 10) ||
      new Set(p.lines.map(l => l.pack.toLowerCase())).size !== p.lines.length) return null;
    return p;
  } catch { return null; }
}
export function checkoutProofHash(value: string) { return createHash('sha256').update(value).digest('hex'); }
export function canStartCheckout(proof: CheckoutProof, now = Date.now()) { return now / 1000 - proof.issued < 30 * 60; }
