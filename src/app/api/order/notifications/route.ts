import { revalidatePath } from 'next/cache';
import { eventDb } from '@/lib/supabase';
import { field, limitedForm, requireOrigin, reply, failure, FormError } from '@/lib/http';
import { uuidPattern } from '@/lib/checkout-proof';

/** The private order URL is already a bearer capability for this guest order.
 * This route can only WITHDRAW WhatsApp consent; it cannot change the buyer's
 * contacts, opt them in, expose a proof hash or alter payment/fulfilment. */
export async function POST(req: Request) {
  let back = '/contact';
  try {
    requireOrigin(req);
    const form = await limitedForm(req, 2_000);
    const ticket = field(form, 'ticket', 36);
    if (!uuidPattern.test(ticket) || field(form, 'action', 30) !== 'stop-whatsapp') throw new FormError('Invalid preference request.');
    const { data: order, error } = await eventDb().from('elam_upi_orders')
      .select('checkout_proof_hash,whatsapp_opt_in').eq('ticket', ticket).maybeSingle();
    if (error) throw new FormError('Your preference could not be saved. Please try again.', 503);
    if (!order) throw new FormError('Order not found.', 404);
    back = '/track/' + ticket;
    if (order.whatsapp_opt_in) {
      const saved = await eventDb().rpc('elam_notification_set_preferences', {
        p_ticket: ticket, p_proof_hash: order.checkout_proof_hash, p_whatsapp: false,
      });
      if (saved.error) throw new FormError('Your preference could not be saved. Please try again.', 503);
    }
    revalidatePath(back); revalidatePath('/pay/' + ticket);
    return reply(req, { next: back, message: 'WhatsApp updates are off for this order. Your private order link remains available. A message already being sent may still arrive.' });
  } catch (error) { return failure(req, error, back); }
}
