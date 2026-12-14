import Link from '@/components/pending-link';
import { OrderSearch } from '@/components/order-search';
import { releaseExpiredReservations } from '@/lib/reservations';
import { AdminTop, needAdmin } from '@/components/admin-tools';
import { eventDb } from '@/lib/supabase';
import { rupees } from '@/lib/catalog';
import { timeInKerala, stageLabels, knownStage } from '@/lib/order-stages';
export default async function Orders({searchParams}:{searchParams:Promise<{q?:string;before?:string;notice?:string}>}){
 await needAdmin();const {q,before,notice}=await searchParams;
 await releaseExpiredReservations();
 const search=(q||'').trim().slice(0,60);
 let query=eventDb().from('elam_upi_orders').select('id,order_no,customer_name,total_paise,payment_status,stage,created_at').order('order_no',{ascending:false}).limit(51);
 if(search){const n=Number(search.replace(/^EL-/i,''));if(!Number.isSafeInteger(n)||n<1)query=query.eq('order_no',-1);else query=query.eq('order_no',n);}
 else if(before && /^[1-9][0-9]{0,15}$/.test(before)) query=query.lt('order_no',before);
 const {data:orders,error}=await query;if(error)throw Error('Order desk unavailable. Check your connection and the included database migrations.');
 const rows=(orders||[]).slice(0,50),more=(orders||[]).length>50;
 return <><AdminTop title="Orders" tab="orders"/>{notice&&<p className="feedback">{notice}</p>}<section className="admin-card"><h2>Order book</h2><p className="help">Start kitchen work only when payment is verified. Razorpay payments update automatically; direct UPI payments need a bank-credit check. Pending payments expire after 30 minutes; check late credits before asking a customer to pay again.</p>
 <OrderSearch search={search}/>
 {!rows.length&&<p>No orders on this page.</p>}<ul className="order-list">{rows.map(o=><li key={o.id}><Link href={'/admin/orders/'+o.id}><span><strong>EL-{String(o.order_no).padStart(6,'0')}</strong> · {o.customer_name}<small> {timeInKerala(o.created_at)}</small></span><span>{rupees(String(o.total_paise/100))} · {o.payment_status==='pending'?'Payment to verify':o.payment_status} · {stageLabels[knownStage(o.stage)]}</span></Link></li>)}</ul>
 {more&&<Link className="button outline" href={'/admin/orders?before='+rows[rows.length-1].order_no}>Older orders</Link>}
 </section></>;
}
