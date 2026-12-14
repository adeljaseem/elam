import { cookies } from 'next/headers';
import { requireOrigin } from '@/lib/http';
import { paymentBody, paymentFailure, paymentJson } from '@/lib/payment-http';
import { verifiedCheckoutAttempt } from '@/lib/checkout-server';
import { checkoutCookie, checkoutProofHash, uuidPattern } from '@/lib/checkout-proof';
import { checkoutStorageError } from '@/lib/checkout-storage-error';
import { eventDb } from '@/lib/supabase';

export async function POST(req: Request) {
  try {
    requireOrigin(req);
    const body = await paymentBody(req);
    const token = typeof body.attempt === 'string' ? body.attempt : '';
    const proof = verifiedCheckoutAttempt(token);
    // The database serializes retirement with placement. It either recovers the
    // existing order or fences late requests before the browser forgets a proof.
    const { data, error, status } = await eventDb().rpc('elam_checkout_retire', {
      p_op: proof.operation, p_proof_hash: checkoutProofHash(token),
    });
    if (error) throw checkoutStorageError({ ...error, status }, 'review');
    if (data?.retired === false && typeof data.ticket === 'string' && uuidPattern.test(data.ticket)) {
      return paymentJson({ found: true, retired: false, next: '/pay/' + data.ticket });
    }
    if (data?.retired !== true || data.ticket !== undefined) throw checkoutStorageError(null, 'review');
    const jar = await cookies();
    if (jar.get(checkoutCookie)?.value === token) jar.delete(checkoutCookie);
    return paymentJson({ found: false, retired: true });
  } catch (error) { return paymentFailure(error); }
}
