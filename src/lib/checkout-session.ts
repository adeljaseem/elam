/** This is a per-tab recovery record, never a source of trusted prices or paid
 * status. The server verifies the signed attempt and reuses its operation ID. */
export const pendingCheckoutKey = 'elam.checkout.pending.v1';
export const checkoutDetailsLifetimeMs = 24 * 60 * 60 * 1000;
const recoveryLifetimeMs = 7 * 24 * 60 * 60 * 1000;
export type CheckoutQuote = { subtotal: number; postage: number; total: number; attempt: string };
export const checkoutFieldLimits = { name: 100, phone: 10, email: 254, address1: 200, address2: 200, city: 80, state: 30, pin: 6 } as const;
export type CheckoutDetails = Record<keyof typeof checkoutFieldLimits, string> & { whatsapp_updates?: '' | 'on' };
export type PendingCheckout = { version: 1; createdAt: number; quote: CheckoutQuote; details: CheckoutDetails };
export type PendingCheckoutState =
  | { kind: 'retry'; pending: PendingCheckout; attempt: string }
  | { kind: 'recover'; attempt: string; createdAt: number }
  | { kind: 'invalid' }
  | { kind: 'none' };

export function validCheckoutQuote(value: unknown): value is CheckoutQuote {
  if (!value || typeof value !== 'object') return false;
  const q = value as CheckoutQuote;
  return typeof q.attempt === 'string' && /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(q.attempt) && q.attempt.length <= 5000 &&
    [q.subtotal, q.postage, q.total].every(n => Number.isSafeInteger(n) && n >= 0 && n <= 10_000_000) &&
    q.total >= 100 && q.subtotal + q.postage === q.total;
}

export function checkoutDetails(form: FormData): CheckoutDetails {
  return { ...Object.fromEntries(Object.keys(checkoutFieldLimits).map(key => [key, String(form.get(key) || '')])),
    whatsapp_updates: form.get('whatsapp_updates') === 'on' ? 'on' : '' } as CheckoutDetails;
}

export function pendingCheckoutForm(pending: PendingCheckout): FormData {
  const form = new FormData();
  for (const [key, value] of Object.entries(pending.details)) if (typeof value === 'string') form.set(key, value);
  form.set('attempt', pending.quote.attempt);
  form.set('expected_total', String(pending.quote.total));
  return form;
}

export function readPendingCheckout(raw: string | null, now = Date.now()): PendingCheckoutState {
  if (raw === null) return { kind: 'none' };
  if (raw.length > 15_000) return { kind: 'invalid' };
  try {
    const saved = JSON.parse(raw) as PendingCheckout & { attempt?: string; recoveryOnly?: boolean };
    if (!saved || saved.version !== 1 || !Number.isSafeInteger(saved.createdAt) || saved.createdAt > now + 60_000) return { kind: 'invalid' };
    const attempt = saved.recoveryOnly ? saved.attempt : saved.quote?.attempt;
    if (typeof attempt !== 'string' || attempt.length > 5000 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(attempt)) return { kind: 'invalid' };
    // Do not make a fresh checkout available just because an uncertain record
    // aged out. Retain only its reference so the customer can check/contact us.
    if (now - saved.createdAt > recoveryLifetimeMs) return { kind: 'recover', attempt: '', createdAt: saved.createdAt };
    if (saved.recoveryOnly || now - saved.createdAt > checkoutDetailsLifetimeMs) return { kind: 'recover', attempt, createdAt: saved.createdAt };
    if (!validCheckoutQuote(saved.quote) || !saved.details || typeof saved.details !== 'object' ||
      !Object.entries(checkoutFieldLimits).every(([key, limit]) => typeof saved.details[key as keyof typeof checkoutFieldLimits] === 'string' && saved.details[key as keyof typeof checkoutFieldLimits].length <= limit) ||
      (saved.details.whatsapp_updates !== undefined && !['', 'on'].includes(saved.details.whatsapp_updates)) ||
      saved.details.state !== 'Kerala' || !/^[1-9][0-9]{5}$/.test(saved.details.pin)) return { kind: 'invalid' };
    return { kind: 'retry', pending: saved, attempt };
  } catch { return { kind: 'invalid' }; }
}

/** Call when reading an expired record to remove the saved delivery address. */
export function recoveryOnlyRecord(state: Extract<PendingCheckoutState, { kind: 'recover' }>): string {
  return JSON.stringify({ version: 1, createdAt: state.createdAt, attempt: state.attempt, recoveryOnly: true });
}

export function clearPendingCheckout(attempt: string) {
  try {
    const saved = readPendingCheckout(sessionStorage.getItem(pendingCheckoutKey));
    if ((saved.kind === 'retry' || saved.kind === 'recover') && saved.attempt === attempt) sessionStorage.removeItem(pendingCheckoutKey);
  } catch { /* Private/storage-blocked browsers must still show the order link. */ }
}
