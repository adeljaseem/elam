import Link from '@/components/pending-link';
import { notFound } from 'next/navigation';
import { eventDb } from '@/lib/supabase';
import { orderStatusLabel, orderEventLabel, timeInKerala } from '@/lib/order-stages';
import { RefreshButton } from '@/components/refresh-button';
import { OrderNotificationStatus } from '@/components/order-notification-status';
export const dynamic='force-dynamic';
export const metadata={title:'Your order updates',robots:{index:false,follow:false,archive:false},referrer:'no-referrer' as const};
export default async function Track({params}:{params:Promise<{ticket:string}>}) {
 const {ticket}=await params;
 if(!/^[0-9a-f-]{36}$/.test(ticket)) notFound();
 const {data:o,error}=await eventDb().from('elam_upi_orders').select('id,order_no,payment_status,stage,article,created_at,expires_at,email,whatsapp_opt_in,notification_version').eq('ticket',ticket).maybeSingle();
 if(error || !o) notFound();
 const {data:events,error:historyError}=await eventDb().from('elam_upi_events').select('event,note,created_at').eq('order_id',o.id).order('created_at',{ascending:false});
 const canPay=o.payment_status==='pending'&&o.stage!=='cancelled'&&Date.parse(o.expires_at)>Date.now();
 return <article className="narrow page-pad"><header className="page-intro"><p className="eyebrow">Order · EL-{String(o.order_no).padStart(6,'0')}</p>
  <h1>{orderStatusLabel(o.payment_status,o.stage,o.expires_at)}<em>.</em></h1><p>Updates from our family in Kodur.</p></header>
  {o.payment_status!=='paid' && o.payment_status!=='refunded' && <p className="feedback">{canPay?'Your order is awaiting payment confirmation. ':o.payment_status==='review'?'We are checking the payment and will update this order. Please do not pay again. ':'Please do not send another payment for this order. Contact us if money left your account. '}{canPay?<Link href={'/pay/'+ticket}>Payment details</Link>:<Link href="/contact">Contact ELAM</Link>}</p>}
  {o.article && <section className="panel"><h2>India Post</h2><p>Article number: <strong>{o.article}</strong></p><a href="https://www.indiapost.gov.in/" rel="noreferrer" className="text-link">Track with India Post</a></section>}
  <section className="panel"><h2>Order updates</h2>{historyError?<p role="alert" className="feedback problem">The timeline could not be loaded. Please refresh the updates.</p>:<ol className="order-timeline">{(events||[]).filter(e=>e.event!=='created').map((e,i)=><li key={i}><strong>{orderEventLabel(e.event)}</strong><time>{timeInKerala(e.created_at)}</time>{e.note&&<p>{e.note}</p>}</li>)}<li><strong>Order placed</strong><time>{timeInKerala(o.created_at)}</time></li></ol>}<RefreshButton busyText="Checking order updates…">Refresh updates</RefreshButton></section>
  <OrderNotificationStatus ticket={ticket} email={o.email} whatsappOptIn={o.whatsapp_opt_in} notificationVersion={o.notification_version}/>
 </article>;
}
