import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { PaymentMode } from '../payment-config';
import type { RazorpayClient } from './client';
import { applyPaymentObservation } from './observation';
import type { PaymentOrder } from './types';
import { assertProviderOrder, providerOrderPattern } from './protocol';

export type InboxDependencies = { database: () => SupabaseClient; configuration: () => { mode: PaymentMode; api: RazorpayClient } };

type InboxEvent = { event_key: string; payload_hash: string; payment_id: string; mode: string };

async function processEvent(event: InboxEvent, dependencies: InboxDependencies) {
  const config = dependencies.configuration();
  if (event.mode !== config.mode) throw Error('mode_mismatch');
  const payment = await config.api.getPayment(event.payment_id);
  if (!payment || payment.id !== event.payment_id) throw Error('provider_unavailable');
  if (!payment.order_id) return; // A payment belonging to another checkout product.
  if (!providerOrderPattern.test(payment.order_id)) throw Error('provider_unavailable');
  let { data: order, error } = await dependencies.database().from('elam_upi_orders').select('*').eq('gateway_order_id', payment.order_id).maybeSingle();
  if (error) throw Error('database_unavailable');
  if (!order) {
    const provider = await config.api.getOrder(payment.order_id);
    const id = provider?.notes?.elam_order_id;
    if (!id) return;
    const lookup = await dependencies.database().from('elam_upi_orders').select('*').eq('id', id).maybeSingle();
    if (lookup.error) throw Error('database_unavailable');
    if (!lookup.data || lookup.data.payment_provider !== 'razorpay') return;
    assertProviderOrder(provider, lookup.data as PaymentOrder);
    const binding = await dependencies.database().rpc('elam_gateway_bind', { p_id: id, p_provider_order: provider.id,
      p_mode: config.mode, p_amount: provider.amount, p_currency: provider.currency, p_receipt: provider.receipt });
    if (binding.error) throw Error('database_unavailable');
    order = { ...lookup.data, gateway_order_id: provider.id };
  }
  await applyPaymentObservation(order as PaymentOrder, payment, { ...config, db: dependencies.database() }, { key: event.event_key, hash: event.payload_hash });
}

/** The verified event is durable before the webhook is acknowledged. A leased
 * job can be recovered by the scheduled endpoint if this process stops. */
export async function drainPaymentInboxCore(dependencies: InboxDependencies, limit = 3, eventKey: string | null = null) {
  let processed = 0, failed = 0;
  const started = Date.now();
  for (let count = 0; count < Math.min(limit, 3) && Date.now() - started < 40_000; count++) {
    const lease = randomUUID();
    const { data, error } = await dependencies.database().rpc('elam_gateway_inbox_claim', { p_event_key: eventKey, p_lease: lease });
    if (error) throw Error('Payment queue could not be loaded.');
    if (!data) break;
    let success = false;
    let reason = 'payment_verification_unavailable';
    try { await processEvent(data as InboxEvent, dependencies); success = true; }
    catch (caught) { if (caught instanceof Error && ['mode_mismatch', 'provider_unavailable', 'database_unavailable'].includes(caught.message)) reason = caught.message; }
    const finish = await dependencies.database().rpc('elam_gateway_inbox_finish', { p_event_key: data.event_key,
      p_lease: lease, p_success: success, p_error: success ? null : reason });
    if (finish.error) throw Error('Payment queue completion could not be recorded.');
    if (success) processed++; else failed++;
    if (eventKey) break;
  }
  return { processed, failed };
}
