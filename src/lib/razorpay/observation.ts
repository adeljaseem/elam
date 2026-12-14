import type { SupabaseClient } from '@supabase/supabase-js';
import { FormError } from '../form-error';
import type { PaymentMode } from '../payment-config';
import { GatewayError, type RazorpayClient } from './client';
import { assertProviderPayment, digest, type RazorpayPayment } from './protocol';
import type { PaymentOrder } from './types';

/** Shared payment invariants; all credentials and database access are injected
 * by a protected Next server entry or a native background function. */
export type ObservationContext = { db: SupabaseClient; mode: PaymentMode; api: RazorpayClient };

export async function applyPaymentObservation(order: PaymentOrder, payment: RazorpayPayment, config: ObservationContext, event?: { key: string; hash: string }) {
  if (order.payment_provider !== 'razorpay' || order.gateway_mode !== config.mode) {
    throw new FormError('This order belongs to a different payment mode. Contact ELAM with your order reference.', 409);
  }
  assertProviderPayment(payment, order);
  if (payment.status === 'created') return order.payment_status;
  let refunded = 0;
  let refundPending = false;
  if (['captured', 'refunded'].includes(payment.status)) {
    const refunds = await config.api.getRefunds(payment.id);
    const seen = new Set<string>();
    for (const refund of refunds) {
      if (seen.has(refund.id)) continue;
      seen.add(refund.id);
      if (refund.payment_id !== payment.id || !Number.isSafeInteger(refund.amount) || refund.amount < 1 || !['pending', 'processed', 'failed'].includes(refund.status)) {
        throw new GatewayError();
      }
      if (refund.status === 'processed') refunded += refund.amount;
      if (refund.status === 'pending') refundPending = true;
    }
    if (refunded > order.total_paise) throw new GatewayError();
    const reportedRefund = payment.amount_refunded ?? 0;
    if (!Number.isSafeInteger(reportedRefund) || reportedRefund < 0 || reportedRefund > order.total_paise) throw new GatewayError();
    if (reportedRefund > refunded) refundPending = true;
    // A provider that reports refunded but has not exposed the processed records
    // yet must not cause an order to become dispatchable in the interim.
    if (payment.status === 'refunded' && refunded < order.total_paise) refundPending = true;
  }
  const observation = JSON.stringify({ payment: payment.id, order: payment.order_id, mode: config.mode,
    amount: payment.amount, currency: payment.currency, status: payment.status, refunded, refundPending });
  const hash = event?.hash || digest(observation);
  const { data, error } = await config.db.rpc('elam_gateway_apply', {
    p_provider_order: payment.order_id, p_payment: payment.id, p_mode: config.mode,
    p_amount: payment.amount, p_currency: payment.currency, p_status: payment.status,
    p_refunded: refunded, p_refund_pending: refundPending,
    // A refund can fail after being pending, returning the provider observation
    // to an earlier value. Scope sync deduplication to the current local revision
    // so that legitimate state reversal is still applied. Webhook IDs stay stable.
    p_event_key: event?.key || 'sync:' + config.mode + ':' + order.revision + ':' + digest(observation), p_payload_hash: hash,
  });
  if (error) throw new FormError('The payment needs another status check. Please do not pay twice.', 503);
  return data as string;
}
