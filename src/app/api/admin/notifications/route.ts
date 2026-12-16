import { revalidatePath } from 'next/cache';
import { adminSession, eventDb } from '@/lib/supabase';
import { field, limitedForm, requireOrigin, reply, failure, FormError } from '@/lib/http';
import { uuidPattern } from '@/lib/checkout-proof';
import { notificationCapabilities } from '@/lib/notifications/config';
import { scheduleNotificationDispatch } from '@/lib/notifications/server';

export async function POST(req: Request) {
  let back = '/admin/notifications';
  try {
    requireOrigin(req);
    const staff = await adminSession();
    if (!staff) throw new FormError('Administrator sign-in required.', 403);
    const form = await limitedForm(req, 3_000);
    const action = field(form, 'action', 20);
    const order = field(form, 'order', 36);
    if (order && !uuidPattern.test(order)) throw new FormError('Invalid order.');
    if (order) back += '?order=' + order;
    const capabilities = notificationCapabilities();
    if (!capabilities.active || (!capabilities.ownerChannels.length && !capabilities.customerChannels.length)) {
      throw new FormError('Configure and enable a notification channel first.', 409);
    }
    if (action === 'retry') {
      const id = field(form, 'id', 36);
      if (!uuidPattern.test(id) || form.get('confirm_duplicate_risk') !== 'on') throw new FormError('Check the provider status and confirm the possible duplicate before retrying.');
      const retried = await eventDb().rpc('elam_notification_retry', {
        p_id: id, p_actor: staff.user.id, p_confirm_duplicate_risk: true,
      });
      if (retried.error) throw new FormError('This notification cannot be retried in its current state. Refresh and check its status.', 409);
    } else if (action !== 'dispatch') throw new FormError('Unknown notification action.');
    scheduleNotificationDispatch(req, order || null);
    revalidatePath('/admin/notifications');
    return reply(req, { next: back, message: action === 'retry'
      ? 'The notification is queued for another attempt. Refresh to check whether the provider accepted it.'
      : 'Due updates will be checked in the background. Refresh to see the latest status.' });
  } catch (error) { return failure(req, error, back); }
}
