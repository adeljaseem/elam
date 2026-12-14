import { randomUUID } from 'node:crypto';
import { entries } from '@/lib/commerce';
import { orderingOpen } from '@/lib/sales';
import { eventDb } from '@/lib/supabase';
import { field, limitedForm, requireOrigin, FormError } from '@/lib/http';
import { issueCheckoutProof } from '@/lib/checkout-proof';
import { rememberCheckoutAttempt } from '@/lib/checkout-server';
import { paymentJson, paymentFailure } from '@/lib/payment-http';

export async function POST(req: Request) {
  try {
    requireOrigin(req);
    if (!(await orderingOpen())) throw new FormError('Ordering is closed. Please try later.', 409);
    const lines = await entries();
    if (!lines.length) throw new FormError('Your bag is empty.', 409);
    const f = await limitedForm(req, 2000);
    const pin = field(f, 'pin', 6);
    if (!/^[1-9][0-9]{5}$/.test(pin)) throw new FormError('Enter your six-digit PIN.');
    const { data, error } = await eventDb().rpc('elam_upi_quote', { p_lines: lines, p_pin: pin });
    if (error || !data) throw new FormError(error?.message.includes('sold out') ? 'A size is unavailable. Please review your bag.'
      : /weight|quantity|parcel/i.test(error?.message || '') ? 'This bag exceeds the parcel limit. Please reduce the quantity.'
      : 'We could not quote delivery for this PIN. Check your bag and PIN, then try again.', 409);
    if (![data.subtotal, data.postage, data.total].every(n => Number.isSafeInteger(n) && n >= 0)) throw new FormError('The total could not be checked.', 503);
    const attempt = issueCheckoutProof({ operation: randomUUID(), lines, pin, total: data.total }, process.env.ELAM_BAG_SECRET || '');
    await rememberCheckoutAttempt(attempt);
    return paymentJson({ subtotal: data.subtotal, postage: data.postage, total: data.total, attempt });
  } catch (error) { return paymentFailure(error); }
}
