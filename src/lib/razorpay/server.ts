import 'server-only';
import { randomUUID } from 'node:crypto';
import { eventDb } from '../supabase';
import { FormError } from '../http';
import { razorpayMode, razorpayConfigured, type PaymentMode } from '../payment-config';
import { assertGatewayMode } from './mode';
import { RazorpayClient, GatewayError } from './client';
import { assertProviderOrder, gatewayReceipt, providerPaymentPattern, type RazorpayPayment } from './protocol';

export type { PaymentOrder } from './types';
import type { PaymentOrder } from './types';
import { applyPaymentObservation } from './observation';

export function razorpayConfiguration() {
  const mode = razorpayMode();
  const keyId = process.env.RAZORPAY_KEY_ID || '';
  const keySecret = process.env.RAZORPAY_KEY_SECRET || '';
  const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET || '';
  if (!mode || !razorpayConfigured()) throw new FormError('This Razorpay order is awaiting its original payment configuration. Please contact ELAM; do not pay through another method. Reference: ELAM-RAZORPAY-CONFIG.', 503, 'ELAM-RAZORPAY-CONFIG');
  if (keySecret !== keySecret.trim()) throw new FormError('Secure payment needs a shop configuration update. Please contact ELAM; do not pay through another method. Reference: ELAM-RAZORPAY-CONFIG.', 503, 'ELAM-RAZORPAY-CONFIG');
  return { mode, keyId, keySecret, webhookSecret, api: new RazorpayClient(keyId, keySecret) };
}

export async function paymentOrder(ticket: string): Promise<PaymentOrder> {
  const { data, error } = await eventDb().from('elam_upi_orders').select('*').eq('ticket', ticket).maybeSingle();
  if (error) throw new FormError('Your order could not be loaded. Please check again.', 503);
  if (!data) throw new FormError('Order not found.', 404);
  return data as PaymentOrder;
}

async function bindOrder(order: PaymentOrder, provider: Awaited<ReturnType<RazorpayClient['getOrder']>>, mode: PaymentMode) {
  assertProviderOrder(provider, order);
  const { error } = await eventDb().rpc('elam_gateway_bind', {
    p_id: order.id, p_provider_order: provider.id, p_mode: mode, p_amount: provider.amount,
    p_currency: provider.currency, p_receipt: provider.receipt,
  });
  if (error) throw new FormError('Payment setup is being checked. Please check this same order again.', 503);
  return provider;
}

/** A creation timeout is recovered by receipt lookup, never a blind second POST. */
export async function ensureGatewayOrder(ticket: string) {
  const config = razorpayConfiguration();
  assertGatewayMode(await paymentOrder(ticket), config.mode);
  const lease = randomUUID();
  const { data, error } = await eventDb().rpc('elam_gateway_claim', { p_ticket: ticket, p_mode: config.mode, p_lease: lease });
  if (error || !data?.order) throw new FormError('Payment instructions could not be prepared. Refresh this order and try again.', 409);
  const order = data.order as PaymentOrder;
  assertGatewayMode(order, config.mode);
  if (data.action === 'resolved') return { order, next: '/track/' + ticket };
  if (data.action === 'expired') throw new FormError('The reservation has ended. Check payment status if you already paid; otherwise contact ELAM before paying.', 409);
  if (data.action === 'wait') throw new FormError('Payment instructions are being prepared. Please wait a moment and try again.', 409);
  if (data.action === 'ready' && order.gateway_order_id) {
    const provider = await config.api.getOrder(order.gateway_order_id);
    assertProviderOrder(provider, order);
    if (provider.status === 'paid') {
      await reconcileGatewayOrder(order, config);
      return { order: await paymentOrder(ticket), next: '/track/' + ticket };
    }
    return { order, keyId: config.keyId, mode: config.mode, providerOrder: provider.id };
  }
  if (data.action === 'reconcile') {
    const found = await config.api.findOrders(gatewayReceipt(order.id));
    if (found.length !== 1) throw new FormError('We are checking the earlier payment setup. Use Check payment status or contact ELAM with this order reference. Please do not start another payment.', 409);
    const provider = await bindOrder(order, found[0], config.mode);
    if (provider.status === 'paid') {
      await reconcileGatewayOrder({ ...order, gateway_order_id: provider.id }, config);
      return { order: await paymentOrder(ticket), next: '/track/' + ticket };
    }
    return { order, keyId: config.keyId, mode: config.mode, providerOrder: provider.id };
  }
  if (data.action !== 'create') throw new FormError('Payment setup is not available.', 409);
  try {
    const provider = await config.api.createOrder({
      amount: order.total_paise, currency: 'INR', receipt: gatewayReceipt(order.id),
      notes: { elam_order_id: order.id, elam_reference: 'EL-' + String(order.order_no).padStart(6, '0') },
    });
    await bindOrder(order, provider, config.mode);
    return { order, keyId: config.keyId, mode: config.mode, providerOrder: provider.id };
  } catch (caught) {
    await eventDb().rpc('elam_gateway_mark_uncertain', {
      p_id: order.id, p_lease: lease, p_retry_safe: caught instanceof GatewayError && caught.retrySafe,
    });
    throw caught;
  }
}

export async function applyProviderPayment(order: PaymentOrder, payment: RazorpayPayment, config = razorpayConfiguration(), event?: { key: string; hash: string }) {
  return applyPaymentObservation(order, payment, { db: eventDb(), mode: config.mode, api: config.api }, event);
}

export async function reconcileGatewayOrder(order: PaymentOrder, config = razorpayConfiguration()) {
  assertGatewayMode(order, config.mode);
  if (!order.gateway_order_id) {
    if (order.gateway_create_state === 'idle') return order;
    const found = await config.api.findOrders(gatewayReceipt(order.id));
    if (found.length === 0) return order;
    if (found.length !== 1) throw new FormError('Payment setup needs shop review. Do not pay again.', 409);
    const provider = await bindOrder(order, found[0], config.mode);
    order = { ...order, gateway_order_id: provider.id };
  }
  const payments = await config.api.getOrderPayments(order.gateway_order_id!);
  if (payments.length > 100) throw new GatewayError();
  // Failed/authorised attempts do not supersede a captured payment. Fetch each
  // entity again because collection/webhook snapshots can already be outdated.
  for (const snapshot of payments) {
    if (!providerPaymentPattern.test(snapshot.id)) throw new GatewayError();
    if (!['authorized', 'captured', 'refunded'].includes(snapshot.status)) continue;
    const payment = await config.api.getPayment(snapshot.id);
    if (payment.id !== snapshot.id) throw new GatewayError();
    await applyProviderPayment(order, payment, config);
  }
  return paymentOrder(order.ticket);
}

export function publicPaymentStatus(order: PaymentOrder) {
  const elapsed = new Date(order.expires_at).getTime() <= Date.now();
  const status = order.payment_status === 'pending' && elapsed ? 'expired' : order.payment_status;
  const message = status === 'paid' && order.stage === 'cancelled' ? 'This order was cancelled after payment. Contact ELAM about its resolution; do not pay again.'
    : status === 'paid' ? 'Payment confirmed. Thank you!'
    : status === 'refunded' ? 'The refund has been confirmed.'
    : status === 'review' ? 'Your payment needs our attention. Please do not pay again. Contact ELAM with your order reference.'
    : order.stage === 'cancelled' ? 'This order was cancelled. If money left your account, check the status or contact ELAM.'
    : status === 'expired' ? 'The reservation has ended. If you paid, check again or contact ELAM. Do not pay twice.'
    : order.payment_provider === 'razorpay' ? 'Payment has not been confirmed yet. If your bank shows a debit, please wait and check again.'
    : 'Waiting for ELAM to verify the bank credit. Please do not pay twice.';
  return { status, stage: order.stage, message, refundedPaise: order.gateway_refunded_paise || 0,
    refundPending: order.gateway_refund_pending || false,
    ...(status === 'paid' || status === 'refunded' || status === 'review' ? { next: '/track/' + order.ticket } : {}) };
}
