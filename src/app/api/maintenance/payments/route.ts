import { timingSafeEqual } from 'node:crypto';
import { drainPaymentInbox } from '@/lib/razorpay/inbox';
import { releaseExpiredReservations } from '@/lib/reservations';
import { paymentJson } from '@/lib/payment-http';

export const runtime = 'nodejs';
export const maxDuration = 60;
export async function POST(req: Request) {
  const expected = process.env.ELAM_MAINTENANCE_SECRET || '';
  if (expected.length < 32) return paymentJson({ message: 'Maintenance is not configured.' }, 503);
  const provided = Buffer.from(req.headers.get('authorization') || '');
  const correct = Buffer.from('Bearer ' + expected);
  if (provided.length !== correct.length || !timingSafeEqual(provided, correct)) return paymentJson({ message: 'Authentication required.' }, 401);
  try {
    const released = await releaseExpiredReservations();
    const result = await drainPaymentInbox();
    return paymentJson({ released, ...result }, result.failed ? 503 : 200);
  } catch { return paymentJson({ message: 'Maintenance could not complete. The saved jobs remain available for retry.' }, 503); }
}
