import Link from '@/components/pending-link';
import { notFound } from 'next/navigation';
import { AdminTop, ChangeId, needAdmin } from '@/components/admin-tools';
import { ActionForm, Submit } from '@/components/action-form';
import { CopyValue } from '@/components/copy-value';
import { eventDb } from '@/lib/supabase';
import { siteOrigin } from '@/lib/config';
import { rupees } from '@/lib/catalog';
import { stageLabels, knownStage, timeInKerala, orderStatusLabel } from '@/lib/order-stages';
import { GatewayAdmin } from '@/components/gateway-admin';
import { releaseExpiredReservations } from '@/lib/reservations';
import { supportWhatsAppHref } from '@/lib/support';
const steps=['confirmed','preparing','cooking','packing','on_hold','shipped','delivered'];
export default async function Order({params}:{params:Promise<{id:string}>}){
 await needAdmin();const {id}=await params;if(!/^[0-9a-f-]{36}$/.test(id))notFound();
 await releaseExpiredReservations();
 const {data:o,error}=await eventDb().from('elam_upi_orders').select('*,elam_upi_lines(*)').eq('id',id).maybeSingle();if(error||!o)notFound();
 const {data:history}=await eventDb().from('elam_upi_events').select('id,event,note,created_at').eq('order_id',id).order('created_at',{ascending:false});
 const number='EL-'+String(o.order_no).padStart(6,'0');
 const privateUrl=siteOrigin()?siteOrigin()+'/track/'+o.ticket:'';
 const customerChat=privateUrl&&o.whatsapp_opt_in?supportWhatsAppHref(o.phone,`Hello from ELAM. Your order ${number}: ${orderStatusLabel(o.payment_status,o.stage,o.expires_at)}. Follow updates using your private order link: ${privateUrl}\nPlease keep this link private. If you have already paid, please do not pay again.`):null;
 return <><AdminTop title={'Order '+number} tab="orders"/><Link className="text-link" href="/admin/orders">← All orders</Link>
 <div className="order-layout"><div className="stack"><section className="admin-card"><h2>{stageLabels[knownStage(o.stage)]}</h2><p>{timeInKerala(o.created_at)} · Payment: <strong>{o.payment_status}</strong></p>
 <ul className="order-lines">{(o.elam_upi_lines||[]).map((l: {id:string;product_name:string;pack_name:string;preparation:string;quantity:number;unit_paise:number})=><li key={l.id}><span><strong>{l.product_name}</strong> · {l.pack_name} · {l.preparation==='to_order'?'Cook after order':'Ready batch'}</span><span>×{l.quantity} · {rupees(String(l.unit_paise*l.quantity/100))}</span></li>)}</ul><p>Items {rupees(String(o.subtotal_paise/100))} · Postage {rupees(String(o.postage_paise/100))} · <strong>Total {rupees(String(o.total_paise/100))}</strong></p>
 </section>
 {o.payment_provider==='razorpay'&&<GatewayAdmin order={o}/>}
 {o.payment_provider!=='razorpay'&&['pending','expired','review'].includes(o.payment_status)&&<section className="admin-card"><h2>Verify the bank credit</h2><p>Expected amount: <strong>{rupees(String(o.total_paise/100))}</strong>. Compare the receiving merchant account, amount and actual bank transaction reference. A customer screenshot or UTR entry is not proof.</p>
 <ActionForm action="/api/pantry/admin/verify" className="stack"><ChangeId/><input name="id" value={id} type="hidden"/><label className="field">Bank transaction reference<input name="utr" required minLength={6} maxLength={64} pattern="[A-Za-z0-9/-]{6,64}"/></label><label className="check-label"><input type="checkbox" name="bank_checked" required/> I checked the credit in our receiving business bank account, including exact amount and payee.</label><Submit>Confirm received payment</Submit></ActionForm>
 {o.payment_status==='pending'&&<ActionForm action="/api/pantry/admin/cancel"><ChangeId/><input type="hidden" name="id" value={id}/><Submit className="button outline">Cancel unpaid order and release stock</Submit></ActionForm>}
 {o.payment_status!=='pending'&&<p className="feedback">If the reservation expired and stock was sold elsewhere, arrange fulfilment or a manual refund with the customer. Do not confirm a second payment.</p>}
 </section>}
 {o.payment_provider==='razorpay'&&o.payment_status==='pending'&&<section className="admin-card"><ActionForm action="/api/pantry/admin/cancel"><ChangeId/><input type="hidden" name="id" value={id}/><Submit className="button outline">Cancel unpaid order and release stock</Submit></ActionForm></section>}
 {o.payment_status==='paid'&&o.gateway_mode!=='test'&&<section className="admin-card"><h2>Kitchen and India Post</h2><p>Ready jars can go to packing. For made-to-order jars, update preparation and cooking first. Saving a stage updates the private customer link and queues messages for the configured channels. Enter the real postal article number when dispatched.</p>
 <ActionForm action="/api/pantry/admin/stage" className="stack"><ChangeId/><input type="hidden" name="id" value={id}/><input type="hidden" name="revision" value={o.revision}/><label className="field">Order stage<select name="stage" defaultValue={o.stage==='received'?'confirmed':o.stage}>{steps.map(s=><option key={s} value={s}>{stageLabels[knownStage(s)]}</option>)}</select></label><label className="field">Customer update<textarea name="note" maxLength={360} rows={3}/></label><label className="field">India Post article (required when shipped)<input name="article" maxLength={35} defaultValue={o.article||''}/></label><label className="check-label"><input name="booked" type="checkbox"/> If marking shipped, I checked the parcel and postal receipt.</label><Submit>Save update</Submit></ActionForm>
 </section>}
 {o.payment_provider!=='razorpay'&&['paid','review'].includes(o.payment_status)&&!['shipped','delivered'].includes(o.stage)&&<section className="admin-card"><h2>Refund already sent?</h2><p>First send and verify the refund in your business bank or UPI app. Then record its real bank reference here. The website cannot send money or reverse a UPI transfer.</p><ActionForm action="/api/pantry/admin/refund" className="stack"><ChangeId/><input name="id" value={id} type="hidden"/><label className="field">Bank refund reference<input name="reference" minLength={6} maxLength={100} required/></label><label className="check-label"><input name="refund_checked" type="checkbox" required/> The money has actually been refunded to this customer.</label><Submit className="button outline">Record completed refund</Submit></ActionForm></section>}
 </div><aside className="stack order-aside"><section className="admin-card"><h2>Post to</h2><address>{o.customer_name}<br/>{o.address1}<br/>{o.address2&&<>{o.address2}<br/></>}{o.city}, {o.state} {o.pin}<br/>{o.phone}</address>{o.email&&<p>{o.email}</p>}</section>
 <section className="admin-card"><h2>Customer update link</h2><p>Share privately with this buyer.</p>{privateUrl&&<CopyValue label="Private tracking link" value={privateUrl} buttonLabel="Copy link"/>}{customerChat&&<p><a href={customerChat} target="_blank" rel="noopener noreferrer" className="text-link">Open a WhatsApp message to this customer</a></p>}<p className="help">The WhatsApp shortcut prepares a message for you to review and send. It does not send automatically.</p><Link href={'/admin/notifications?order='+id} className="text-link">View notification status for this order</Link></section>
 <section className="admin-card"><h2>Timeline</h2><ol className="order-timeline">{(history||[]).map(e=><li key={e.id}><strong>{e.event}</strong><time>{timeInKerala(e.created_at)}</time>{e.note&&<p>{e.note}</p>}</li>)}</ol></section>
 </aside></div></>;
}
