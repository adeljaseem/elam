import { requireOrigin, FormError } from '@/lib/http';
import { paymentBody, paymentFailure, paymentJson } from '@/lib/payment-http';
import { uuidPattern } from '@/lib/checkout-proof';
import { paymentOrder, razorpayConfiguration, applyProviderPayment, publicPaymentStatus } from '@/lib/razorpay/server';
import { validCheckoutSignature } from '@/lib/razorpay/protocol';
import { assertGatewayMode } from '@/lib/razorpay/mode';
import { scheduleNotificationDispatch } from '@/lib/notifications/server';

export async function POST(req: Request) {
  try {
    requireOrigin(req);
    const body = await paymentBody(req);
    if (typeof body.ticket !== 'string' || !uuidPattern.test(body.ticket)) throw new FormError('Invalid order.', 404);
    const order = await paymentOrder(body.ticket);
    const config = razorpayConfiguration();
    assertGatewayMode(order, config.mode);
    if (typeof body.razorpay_payment_id !== 'string' || typeof body.razorpay_signature !== 'string' ||
      body.razorpay_order_id !== order.gateway_order_id || !order.gateway_order_id ||
      !validCheckoutSignature(order.gateway_order_id, body.razorpay_payment_id, body.razorpay_signature, config.keySecret)) {
      throw new FormError('The payment response could not be verified. Use Check payment status; do not pay again.', 400);
    }
    const payment = await config.api.getPayment(body.razorpay_payment_id);
    if (payment.id !== body.razorpay_payment_id) throw new FormError('The payment could not be matched. Please check its status again.', 503);
    await applyProviderPayment(order, payment, config);
    scheduleNotificationDispatch(req, order.id);
    return paymentJson(publicPaymentStatus(await paymentOrder(body.ticket)));
  } catch (error) { return paymentFailure(error, 'verify'); }
}
