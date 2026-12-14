import { requireOrigin } from '@/lib/http';
import { paymentBody, paymentFailure, paymentJson } from '@/lib/payment-http';
import { recoverCheckoutAttempt } from '@/lib/checkout-server';

export async function POST(req: Request) {
  try {
    requireOrigin(req);
    const body = await paymentBody(req);
    const next = await recoverCheckoutAttempt(typeof body.attempt === 'string' ? body.attempt : '');
    return paymentJson({ found: Boolean(next), ...(next ? { next } : {}), message: next ? 'Your order was found.' : 'No order has been recorded for this attempt.' });
  } catch (error) { return paymentFailure(error); }
}
