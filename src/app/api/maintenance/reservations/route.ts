import { timingSafeEqual } from 'node:crypto';
import { releaseExpiredReservations } from '@/lib/reservations';

export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'private, no-store' };

/** A server scheduler may call this; never publish the token in a URL. */
export async function POST(request: Request) {
  const expected = process.env.ELAM_MAINTENANCE_SECRET || '';
  const provided = request.headers.get('authorization') || '';
  const bearer = 'Bearer ' + expected;
  if (expected.length < 32)
    return Response.json({ ok: false, message: 'Maintenance is not configured.' }, { status: 503, headers });
  const left = Buffer.from(provided), right = Buffer.from(bearer);
  if (left.length !== right.length || !timingSafeEqual(left, right))
    return Response.json({ ok: false, message: 'Authentication required.' }, { status: 401, headers });
  try {
    const released = await releaseExpiredReservations();
    return Response.json({ ok: true, released }, { headers });
  } catch {
    return Response.json({ ok: false, message: 'Reservation cleanup could not complete. Retry later.' }, { status: 503, headers });
  }
}
