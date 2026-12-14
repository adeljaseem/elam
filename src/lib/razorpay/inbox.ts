import 'server-only';
import { eventDb } from '../supabase';
import { razorpayConfiguration } from './server';
import { drainPaymentInboxCore } from './inbox-core';

/** Keep Next's client-bundle guard at the application boundary. The worker core
 * is also used by the authenticated native Netlify background function. */
export async function drainPaymentInbox(limit = 3, eventKey: string | null = null) {
  return drainPaymentInboxCore({ database: eventDb, configuration: razorpayConfiguration }, limit, eventKey);
}
