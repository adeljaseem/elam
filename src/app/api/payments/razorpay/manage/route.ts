import { revalidatePath } from 'next/cache';
import { adminSession, eventDb } from '@/lib/supabase';
import { field, limitedForm, requireOrigin, reply, failure, FormError } from '@/lib/http';
import { uuidPattern } from '@/lib/checkout-proof';
import { gatewayReceipt } from '@/lib/razorpay/protocol';
import { paymentOrder, razorpayConfiguration, reconcileGatewayOrder } from '@/lib/razorpay/server';
import { scheduleNotificationDispatch } from '@/lib/notifications/server';

export async function POST(req: Request) {
  let back = '/admin/orders';
  try {
    requireOrigin(req);
    const staff = await adminSession();
    if (!staff) throw new FormError('Administrator sign-in required.', 403);
    const form = await limitedForm(req, 4000);
    const id = field(form, 'id', 36), action = field(form, 'action', 20), operation = field(form, 'operation', 36);
    if (!uuidPattern.test(id) || !['sync', 'resume', 'reset'].includes(action)) throw new FormError('Invalid order action.');
    back = '/admin/orders/' + id;
    const { data, error } = await eventDb().from('elam_upi_orders').select('ticket').eq('id', id).maybeSingle();
    if (error || !data) throw new FormError('Order unavailable.', 404);
    let order = await paymentOrder(data.ticket);
    const config = razorpayConfiguration();
    order = await reconcileGatewayOrder(order, config);
    let message = 'Latest Razorpay payment and refund status checked.';
    if (action === 'resume') {
      if (!uuidPattern.test(operation) || form.get('confirmed') !== 'on') throw new FormError('Confirm the customer agreement and available stock first.');
      const result = await eventDb().rpc('elam_gateway_resume', { p_id: id, p_actor: staff.user.id, p_op: operation });
      if (result.error) throw new FormError('This payment cannot be resumed. Check for pending refunds and available stock, then refresh.', 409);
      message = 'Verified order reopened for fulfilment. Stock was committed once.';
    } else if (action === 'reset') {
      if (form.get('confirmed') !== 'on') throw new FormError('Confirm that you want to retry setting up this checkout.');
      if (order.gateway_order_id || (await config.api.findOrders(gatewayReceipt(id))).length) {
        throw new FormError('Razorpay already has an order for this checkout. Refresh and use its existing payment instructions.', 409);
      }
      const result = await eventDb().rpc('elam_gateway_reset_creation', { p_ticket: order.ticket, p_mode: config.mode, p_actor: staff.user.id });
      if (result.error) throw new FormError('Wait at least two minutes after the earlier setup attempt, then check this active order again.', 409);
      message = 'No matching Razorpay order was found. The customer can retry payment setup on the same payment page.';
    }
    scheduleNotificationDispatch(req, id);
    revalidatePath(back); revalidatePath('/admin/orders'); revalidatePath('/shop');
    revalidatePath('/pay/' + order.ticket); revalidatePath('/track/' + order.ticket);
    return reply(req, { next: back, message });
  } catch (error) { return failure(req, error, back); }
}
