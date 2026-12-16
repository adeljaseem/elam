import Link from '@/components/pending-link';
import { ActionForm, Submit } from '@/components/action-form';
import { notificationCapabilities, validNotificationEmail } from '@/lib/notifications/config';

export function OrderNotificationStatus({ ticket, email, whatsappOptIn, notificationVersion }: {
  ticket: string; email?: string; whatsappOptIn?: boolean; notificationVersion?: number;
}) {
  const capabilities = notificationCapabilities();
  const emailEnabled = notificationVersion === 1 && capabilities.customerEmail && validNotificationEmail(email || '');
  const whatsappEnabled = notificationVersion === 1 && capabilities.customerWhatsApp && whatsappOptIn;
  return <section className="panel stack">
    <h2>Your order updates</h2>
    <p>Keep your private order link. It shows the latest payment, kitchen and dispatch updates, without an account.</p>
    {emailEnabled && <p>We’ll send order updates to the email address you entered at checkout. Check your spam folder if an update is missing.</p>}
    {whatsappEnabled && <p>WhatsApp updates are enabled for this order at the phone number you entered at checkout.</p>}
    {whatsappOptIn && <ActionForm action="/api/order/notifications">
      <input type="hidden" name="ticket" value={ticket}/>
      <input type="hidden" name="action" value="stop-whatsapp"/>
      <Submit className="button outline" busyText="Updating your preference…">Stop WhatsApp updates for this order</Submit>
    </ActionForm>}
    <p className="help">Need help or want to correct your contact details? <Link href="/contact" className="text-link">Contact ELAM</Link> with your order reference.</p>
  </section>;
}
