import 'server-only';
import { cookies } from 'next/headers';
import { eventDb } from './supabase';
import { checkoutCookie, checkoutProofHash, readCheckoutProof } from './checkout-proof';
import { FormError } from './http';
import { siteOrigin } from './config';
import { checkoutStorageError } from './checkout-storage-error';

export function verifiedCheckoutAttempt(token: string) {
  const proof = readCheckoutProof(token, process.env.ELAM_BAG_SECRET || '');
  if (!proof) throw new FormError('This checkout link has expired. Review your bag again.', 409);
  return proof;
}
export async function rememberCheckoutAttempt(token: string) {
  (await cookies()).set(checkoutCookie, token, { httpOnly: true, sameSite: 'lax', secure: siteOrigin()?.startsWith('https://') || false,
    path: '/', maxAge: 7 * 24 * 60 * 60 });
}
export async function recoverCheckoutAttempt(token: string) {
  const proof = verifiedCheckoutAttempt(token);
  const { data, error, status } = await eventDb().from('elam_upi_orders').select('ticket,checkout_proof_hash')
    .eq('client_operation', proof.operation).maybeSingle();
  if (error) throw checkoutStorageError({ ...error, status }, 'recovery');
  if (!data) return null;
  if (data.checkout_proof_hash !== checkoutProofHash(token)) throw new FormError('This checkout attempt could not be verified.', 403);
  return '/pay/' + data.ticket;
}
