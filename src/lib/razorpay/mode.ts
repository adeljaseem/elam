import { FormError } from '../form-error';
import type { PaymentMode } from '../payment-config';

/** Existing orders keep their original provider/mode. Check before calling the
 * claim RPC; the database still enforces the same rule under its own lock. */
export function assertGatewayMode(order: { payment_provider: string; gateway_mode: string | null }, mode: PaymentMode) {
  if (order.payment_provider === 'razorpay' && order.gateway_mode === mode) return;
  const message = order.payment_provider === 'razorpay' && order.gateway_mode === 'test' && mode === 'live'
    ? 'This is an earlier test order and cannot accept a live payment. Return to the shop for a new order. Contact ELAM if you have already paid.'
    : 'This order uses a different payment setup. Contact ELAM with your order reference; do not pay again.';
  throw new FormError(message + ' Reference: ELAM-RAZORPAY-MODE.', 409, 'ELAM-RAZORPAY-MODE');
}
