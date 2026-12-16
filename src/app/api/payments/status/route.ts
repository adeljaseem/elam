import { requireOrigin, FormError } from '@/lib/http';
import { eventDb } from '@/lib/supabase';
import { uuidPattern } from '@/lib/checkout-proof';
import { paymentBody, paymentFailure, paymentJson } from '@/lib/payment-http';
import { paymentOrder, publicPaymentStatus, razorpayConfiguration, reconcileGatewayOrder } from '@/lib/razorpay/server';
import { releaseExpiredReservations } from '@/lib/reservations';
import { assertGatewayMode } from '@/lib/razorpay/mode';
import { scheduleNotificationDispatch } from '@/lib/notifications/server';

export async function POST(req: Request) {
  try {
    requireOrigin(req);
    const { ticket } = await paymentBody(req);
    if (typeof ticket !== 'string' || !uuidPattern.test(ticket)) throw new FormError('Invalid order.', 404);
    await releaseExpiredReservations();
    let order = await paymentOrder(ticket);
    if (order.payment_provider === 'razorpay') {
      const config = razorpayConfiguration();
      assertGatewayMode(order, config.mode);
      const { data: claimed, error } = await eventDb().rpc('elam_gateway_check_claim', { p_ticket: ticket, p_mode: config.mode });
      if (error) throw new FormError('Payment status could not be checked. Please try again.', 503);
      if (claimed) order = await reconcileGatewayOrder(order, config);
    }
    scheduleNotificationDispatch(req, order.id);
    return paymentJson(publicPaymentStatus(order));
  } catch (error) { return paymentFailure(error); }
}
