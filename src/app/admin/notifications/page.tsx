import Link from '@/components/pending-link';
import { AdminTop, needAdmin } from '@/components/admin-tools';
import { ActionForm, Submit } from '@/components/action-form';
import { RefreshButton } from '@/components/refresh-button';
import { eventDb } from '@/lib/supabase';
import { notificationCapabilities } from '@/lib/notifications/config';
import { orderEventLabel, timeInKerala } from '@/lib/order-stages';
import { uuidPattern } from '@/lib/checkout-proof';
import '@/app/notifications.css';

const stateLabels: Record<string, string> = {
  pending: 'Waiting to send', processing: 'Sending', sent: 'Accepted by provider',
  skipped: 'Not sent', failed: 'Needs attention', unknown: 'Acceptance unknown',
};
type EventRow = { order_id: string; event: string; snapshot: { reference?: string } };
type DeliveryRow = {
  id: string; audience: string; channel: string; state: string; attempts: number;
  next_attempt: string; created_at: string; completed_at: string | null; last_error: string | null;
  elam_notification_events: EventRow | EventRow[];
};

export default async function Notifications({ searchParams }: {
  searchParams: Promise<{ order?: string; notice?: string }>;
}) {
  await needAdmin();
  const params = await searchParams;
  const order = typeof params.order === 'string' && uuidPattern.test(params.order) ? params.order : '';
  const capabilities = notificationCapabilities();
  const db = eventDb();
  let list = db.from('elam_notification_deliveries')
    .select('id,audience,channel,state,attempts,next_attempt,created_at,completed_at,last_error,elam_notification_events!inner(order_id,event,snapshot)')
    .order('created_at', { ascending: false }).limit(60);
  if (order) list = list.eq('elam_notification_events.order_id', order);
  const [recent, pending, attention, unexpanded] = await Promise.all([
    list,
    db.from('elam_notification_deliveries').select('id', { count: 'exact', head: true }).in('state', ['pending', 'processing']),
    db.from('elam_notification_deliveries').select('id', { count: 'exact', head: true }).in('state', ['failed', 'unknown']),
    db.from('elam_notification_events').select('id', { count: 'exact', head: true }).is('expanded_at', null),
  ]);
  const unavailable = Boolean(recent.error || pending.error || attention.error || unexpanded.error);
  const rows = (recent.data || []) as unknown as DeliveryRow[];
  return <>
    <AdminTop title="Order notifications" tab="notifications"/>
    {params.notice && <p className="feedback">{params.notice}</p>}
    <section className="admin-card stack">
      <h2>{capabilities.active ? 'Automatic updates are enabled' : 'Finish notification setup'}</h2>
      <p>Order changes are saved first, then sent in the background. The Netlify schedule checks saved jobs every five minutes. Device and email delivery times depend on the provider.</p>
      <p>Owner channels: <strong>{capabilities.ownerChannels.join(', ') || 'none configured'}</strong>. Customer channels: <strong>{capabilities.customerChannels.join(', ') || 'private order link only'}</strong>.</p>
      <details><summary>Connection checklist</summary><ul className="notification-checks">{capabilities.checks.map(check => <li key={check.key}><strong>{check.ready ? 'Configured' : 'To set up'}:</strong> {check.help}</li>)}</ul><p className="help">Configuration checks do not contact a provider or prove delivery. Keep tokens in Netlify environment variables with Functions access and Production values only.</p></details>
      <p className="help">Customer WhatsApp requires consent at checkout. A public WhatsApp support button opens a chat and does not activate automatic messages.</p>
      <Link href="/admin?tab=business" className="text-link">Edit public support contacts</Link>
    </section>
    {unavailable ? <section className="admin-card"><h2>Notification queue is unavailable</h2><p>Apply migration <code>015_order_notifications.sql</code> to this site’s Supabase project, then refresh. If it is already installed, check the database connection.</p></section> : <>
      <section className="admin-card stack">
        <h2>Saved notifications</h2>
        <p><strong>{pending.count ?? 0}</strong> waiting or sending · <strong>{attention.count ?? 0}</strong> need attention · <strong>{unexpanded.count ?? 0}</strong> events waiting for channel setup or processing.</p>
        <p className="help">“Accepted by provider” is an API acknowledgement. This page does not claim an email reached the inbox or a WhatsApp message was delivered or read. An uncertain send is held for review to avoid automatic duplicates.</p>
        <ActionForm action="/api/admin/notifications"><input type="hidden" name="action" value="dispatch"/>{order && <input type="hidden" name="order" value={order}/>}<Submit disabled={!capabilities.active || (!capabilities.ownerChannels.length && !capabilities.customerChannels.length)} busyText="Requesting a queue check…">Process due updates now</Submit></ActionForm>
        <RefreshButton busyText="Checking notifications…">Refresh notification status</RefreshButton>
      </section>
      <section className="admin-card">
        <h2>{order ? 'Recent updates for this order' : 'Most recent 60 notifications'}</h2>
        {order && <p><Link href={'/admin/orders/' + order} className="text-link">Back to order</Link> · <Link href="/admin/notifications" className="text-link">All notifications</Link></p>}
        {!rows.length && <p>No notification deliveries yet. Only orders created after this update enter the notification system.</p>}
        <ul className="notification-list">{rows.map(row => {
          const event = Array.isArray(row.elam_notification_events) ? row.elam_notification_events[0] : row.elam_notification_events;
          if (!event) return null;
          const reference = event.snapshot?.reference || 'Order';
          return <li key={row.id}>
            <div className="stack"><strong><Link href={'/admin/orders/' + event.order_id}>{reference}</Link> · {orderEventLabel(event.event)}</strong><p>{row.audience === 'owner' ? 'Shop alert' : 'Customer update'} · {row.channel} · <strong>{stateLabels[row.state] || row.state}</strong></p><p className="help">Created {timeInKerala(row.created_at)} · Attempts: {row.attempts}{row.state === 'pending' && <> · Next check after {timeInKerala(row.next_attempt)}</>}</p>{row.last_error && <p className="help">Reason: <code>{row.last_error}</code></p>}</div>
            {['failed', 'unknown'].includes(row.state) && <ActionForm action="/api/admin/notifications" className="stack">
              <input type="hidden" name="action" value="retry"/><input type="hidden" name="id" value={row.id}/>{order && <input type="hidden" name="order" value={order}/>}
              <label className="check-label"><input type="checkbox" name="confirm_duplicate_risk" required/>I checked the provider and want to retry. A message that was already accepted may be sent twice.</label>
              <Submit className="button outline" disabled={!capabilities.active}>Retry this notification</Submit>
            </ActionForm>}
          </li>;
        })}</ul>
      </section>
    </>}
  </>;
}
