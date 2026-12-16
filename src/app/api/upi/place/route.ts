import { saveEntries } from '@/lib/commerce';
import { orderingOpen } from '@/lib/sales';
import { eventDb } from '@/lib/supabase';
import { field, limitedForm, requireOrigin, FormError } from '@/lib/http';
import { canStartCheckout, checkoutProofHash } from '@/lib/checkout-proof';
import { recoverCheckoutAttempt, verifiedCheckoutAttempt, rememberCheckoutAttempt } from '@/lib/checkout-server';
import { paymentProvider, razorpayMode } from '@/lib/payment-config';
import { paymentJson, paymentFailure } from '@/lib/payment-http';
import { checkoutStorageError } from '@/lib/checkout-storage-error';
import { notificationCapabilities, validNotificationEmail } from '@/lib/notifications/config';
import { scheduleNotificationDispatch } from '@/lib/notifications/server';

export async function POST(req: Request) {
  try {
    requireOrigin(req);
    const f = await limitedForm(req, 12_000);
    const token = field(f, 'attempt', 5000);
    const proof = verifiedCheckoutAttempt(token);
    // Recover before checking the bag/open switch: the first request may already
    // have committed and cleared the bag before its response was lost.
    const existing = await recoverCheckoutAttempt(token);
    if (existing) { scheduleNotificationDispatch(req); return paymentJson({ next: existing }); }
    if (!canStartCheckout(proof)) throw new FormError('This reviewed total has expired. Review your order again to check the current total.', 409, 'ELAM-CHECKOUT-EXPIRED');
    if (!(await orderingOpen())) throw new FormError('Ordering is closed. Your order has not been placed.', 409);
    if (field(f, 'pin', 6) !== proof.pin) throw new FormError('The delivery PIN changed. Review the total again.', 409);
    const details = { name: field(f, 'name', 100), phone: field(f, 'phone', 10), email: field(f, 'email', 254),
      address1: field(f, 'address1', 200), address2: field(f, 'address2', 200), city: field(f, 'city', 80), state: 'Kerala',
      whatsapp_opt_in: notificationCapabilities().customerWhatsApp && f.get('whatsapp_updates') === 'on' };
    if (details.email && !validNotificationEmail(details.email)) throw new FormError('Enter a valid email address, or leave the email field blank.');
    const provider = paymentProvider();
    const { data, error, status } = await eventDb().rpc('elam_checkout_place_with_notifications', {
      p_lines: proof.lines, p_details: details, p_pin: proof.pin, p_expected_total: proof.total,
      p_op: proof.operation, p_proof_hash: checkoutProofHash(token), p_provider: provider,
      p_mode: provider === 'razorpay' ? razorpayMode() : null,
    });
    if (error) {
      if (error.code === 'P0001' && error.message === 'This checkout was closed. Review your bag again.') {
        throw new FormError('This checkout has been closed. Review your details and check the current total.', 409, 'ELAM-CHECKOUT-RETIRED');
      }
      // Only explicit business-rule exceptions are customer rejections. A
      // PostgREST schema error can contain argument names such as p_pin; matching
      // that text must not turn an infrastructure failure into a delivery error.
      const knownRejection = error.code === 'P0001' && /parcel|weight|limit|pack|total changed|PIN|address|closed|earlier order/i.test(error.message);
      if (!knownRejection) throw checkoutStorageError({ ...error, status }, 'placement');
      throw new FormError(/parcel|weight|limit/i.test(error.message) ? 'This order exceeds the parcel limit. Reduce the quantity.'
        : /pack/i.test(error.message) ? 'A size is unavailable. Please review your bag.'
        : /total changed/i.test(error.message) ? 'Price or postage changed. Please check the total again.'
        : /earlier order/i.test(error.message) ? 'Please finish an earlier order or wait for its reservation to expire.'
        : 'The order was not placed. Check the delivery details, PIN and shop availability.', 409);
    }
    if (!data?.ticket) throw checkoutStorageError(null, 'result');
    await rememberCheckoutAttempt(token);
    await saveEntries([]);
    scheduleNotificationDispatch(req, data.order_id);
    return paymentJson({ next: '/pay/' + data.ticket });
  } catch (error) { return paymentFailure(error); }
}
