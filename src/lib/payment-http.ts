import 'server-only';
import { NextResponse } from 'next/server';
import { FormError, readLimited } from './http';

export function paymentJson(body: Record<string, unknown>, status = 200) {
  return NextResponse.json({ ...body, ok: status < 400 }, { status, headers: {
    'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex, nofollow',
  } });
}
export function paymentFailure(error: unknown) {
  return paymentJson({ message: error instanceof FormError ? error.message : 'We could not confirm the payment status. Please check again; do not pay twice.',
    ...(error instanceof FormError && error.code ? { code: error.code } : {}),
  }, error instanceof FormError ? error.status : 503);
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
