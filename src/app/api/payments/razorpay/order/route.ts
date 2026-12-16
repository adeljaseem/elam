import { requireOrigin, FormError } from '@/lib/http';
import { paymentBody, paymentFailure, paymentJson } from '@/lib/payment-http';
import { uuidPattern } from '@/lib/checkout-proof';
import { ensureGatewayOrder } from '@/lib/razorpay/server';
import { scheduleNotificationDispatch } from '@/lib/notifications/server';

export async function POST(req: Request) {
  try {
    requireOrigin(req);
    const { ticket } = await paymentBody(req);
    if (typeof ticket !== 'string' || !uuidPattern.test(ticket)) throw new FormError('Invalid order.', 404);
    const result = await ensureGatewayOrder(ticket);
    scheduleNotificationDispatch(req, result.order.id);
    if (result.next) return paymentJson({ next: result.next });
    return paymentJson({ keyId: result.keyId, mode: result.mode, orderId: result.providerOrder,
      amount: result.order.total_paise, currency: 'INR', reference: 'EL-' + String(result.order.order_no).padStart(6, '0'),
      prefill: { name: result.order.customer_name, contact: result.order.phone, ...(result.order.email ? { email: result.order.email } : {}) } });
  } catch (error) { return paymentFailure(error, 'order'); }
}
