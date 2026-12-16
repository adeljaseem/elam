import { after } from 'next/server';
import { FormError, readLimited } from '@/lib/http';
import { eventDb } from '@/lib/supabase';
import { paymentFailure, paymentJson } from '@/lib/payment-http';
import { razorpayConfiguration } from '@/lib/razorpay/server';
import { drainPaymentInbox } from '@/lib/razorpay/inbox';
import { validSignature, digest, providerPaymentPattern } from '@/lib/razorpay/protocol';
import { dispatchOrderNotifications, isNotificationRequest } from '@/lib/notifications/server';

export const runtime = 'nodejs';
export const maxDuration = 60;
const supported = new Set(['payment.captured', 'payment.authorized', 'payment.failed', 'order.paid', 'refund.created', 'refund.processed', 'refund.failed']);
export async function POST(req: Request) {
  try {
    // Razorpay expects a response within five seconds. Bound the durable write
    // with headroom for parsing and transport instead of inheriting the normal
    // fifteen-second upstream timeout. A timed-out commit is uncertain: return
    // 503 and let redelivery reuse the same durable event key, never fake a 2xx.
    const acknowledgementDeadline = AbortSignal.timeout(3500);
    const config = razorpayConfiguration();
    const raw = await readLimited(req, 1024 * 1024);
    if (!validSignature(raw, req.headers.get('x-razorpay-signature') || '', config.webhookSecret)) throw new FormError('Invalid webhook signature.', 401);
    let event: any;
    try { event = JSON.parse(raw.toString('utf8')); } catch { throw new FormError('Invalid webhook payload.'); }
    if (!event || typeof event.event !== 'string') throw new FormError('Invalid webhook event.');
    if (!supported.has(event.event)) return paymentJson({ received: true, ignored: true });
    const paymentId = event.payload?.payment?.entity?.id || event.payload?.refund?.entity?.payment_id;
    if (typeof paymentId !== 'string' || !providerPaymentPattern.test(paymentId)) throw new FormError('A payment reference is required.');
    const eventId = req.headers.get('x-razorpay-event-id');
    if (eventId && !/^[A-Za-z0-9_:-]{1,180}$/.test(eventId)) throw new FormError('Invalid event reference.');
    const key = 'webhook:' + config.mode + ':' + (eventId || digest(raw));
    const { error } = await eventDb().rpc('elam_gateway_enqueue', {
      p_event_key: key, p_payload_hash: digest(raw), p_payment_id: paymentId, p_event_type: event.event, p_mode: config.mode,
    }).abortSignal(acknowledgementDeadline);
    if (error) throw new FormError('The payment notification could not be saved. Please retry.', 503);
    after(async () => {
      try {
        await drainPaymentInbox(1, key);
        if (isNotificationRequest(req)) await dispatchOrderNotifications();
      }
      catch { console.warn('Payment notification processing deferred; the maintenance job will retry.'); }
    });
    return paymentJson({ received: true });
  } catch (error) { return paymentFailure(error, 'webhook'); }
}
