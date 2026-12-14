import 'server-only';
import { NextResponse } from 'next/server';
import { FormError, readLimited } from './http';
import { razorpayMode } from './payment-config';
import { paymentErrorReply, paymentDiagnostic, type PaymentOperation } from './razorpay/diagnostics';

export function paymentJson(body: Record<string, unknown>, status = 200) {
  return NextResponse.json({ ...body, ok: status < 400 }, { status, headers: {
    'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex, nofollow',
  } });
}
export function paymentFailure(error: unknown, operation: PaymentOperation = 'status') {
  const result = paymentErrorReply(error, operation);
  if (!(error instanceof FormError) || error.status >= 500) {
    console.warn('[ELAM payment]', paymentDiagnostic(error, operation, razorpayMode()));
  }
  return paymentJson(result.body, result.status);
}
export async function paymentBody(req: Request) {
  if (!req.headers.get('content-type')?.startsWith('application/json')) throw new FormError('Send a JSON request.', 415);
  const raw = await readLimited(req, 10_000);
  try {
    const value: unknown = JSON.parse(raw.toString('utf8'));
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error();
    return value as Record<string, unknown>;
  } catch { throw new FormError('The payment request could not be read.'); }
}
