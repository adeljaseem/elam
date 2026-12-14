import Link from '@/components/pending-link';
import { AdminTop, ChangeId, Field, needAdmin } from '@/components/admin-tools';
import { ActionForm, Submit } from '@/components/action-form';
import { eventDb } from '@/lib/supabase';
import { business } from '@/lib/business';
import { timeInKerala } from '@/lib/order-stages';
import { orderingStatus } from '@/lib/sales';
import { OrderingStatus } from '@/components/ordering-status';
import { releaseExpiredReservations } from '@/lib/reservations';
export default async function Admin({searchParams}:{searchParams:Promise<{tab?:string;notice?:string}>}) {
 const {user}=await needAdmin(); const {tab,notice}=await searchParams;
 await releaseExpiredReservations();
 const [b,status,catalogue]=await Promise.all([business(),orderingStatus(),eventDb().from('elam_products').select('id,name,handle,published,elam_packs(id,stock_on_hand,reserved,active,deleted_at)').is('deleted_at',null).order('name')]);
 const {data:products,error}=catalogue;
 if(error) throw Error('Could not load products. Check the Supabase connection and apply the migrations included with this release.');
 const activity=tab==='activity';
 const [eventLog,stockLog]=activity?await Promise.all([
   eventDb().from('elam_upi_events').select('id,order_id,event,note,created_at').order('created_at',{ascending:false}).limit(40),
   eventDb().from('elam_stock_moves').select('id,delta,reason,created_at').order('created_at',{ascending:false}).limit(20),
 ]):[{data:null,error:null},{data:null,error:null}];
 return <><AdminTop title="Your pantry." email={user.email} tab={tab==='business'?'business':activity?'activity':'products'}/>
 {notice&&<p className="feedback" role="status">{notice}</p>}
 {!activity&&<OrderingStatus status={status} detailed={tab==='business'}/>}
 {activity?<section className="admin-card"><h2>Recent activity</h2><p className="help">Bank verification, order updates and stock changes are recorded with their administrator and time.</p>{(eventLog.error||stockLog.error)&&<p className="feedback problem" role="alert">Some activity could not be loaded. <Link href="/admin?tab=activity">Try again</Link></p>}{!eventLog.error&&!stockLog.error&&!eventLog.data?.length&&!stockLog.data?.length&&<p>No activity recorded yet.</p>}<ul className="order-list">
 {[...(eventLog.data||[]).map(e=>({id:e.id,time:e.created_at,label:e.event,detail:e.note,order:e.order_id})),...(stockLog.data||[]).map(s=>({id:s.id,time:s.created_at,label:'Stock '+(s.delta>0?'+':'')+s.delta,detail:s.reason,order:null}))]
  .sort((a,b)=>b.time.localeCompare(a.time)).slice(0,50).map(a=><li key={a.id}>{a.order?<Link href={'/admin/orders/'+a.order}><strong>{a.label}</strong> · {a.detail} <small>{timeInKerala(a.time)}</small></Link>:<div><strong>{a.label}</strong> · {a.detail} <small>{timeInKerala(a.time)}</small></div>}</li>)}
 </ul></section>:tab==='business'?<section className="admin-card" id="shop-information"><h2>Online ordering</h2><p className="help">Tick Open ordering and save. You can leave all public business details blank. The checklist above shows the active payment method and any delivery or connection settings still needed.</p>
 <ActionForm action="/api/manage/business" className="stack"><ChangeId/><label className="check-label"><input name="open" type="checkbox" defaultChecked={b.open}/> Open ordering</label><Submit>Save ordering setting</Submit>
 <details><summary className="text-link">Optional shop details — add these later</summary><p className="help">These details do not control whether ordering is open. Expand this section only when you want to add or edit your public information.</p><div className="fields">{([
  ['legalName','Registered business / licence-holder name'],['footerCredit','Small footer credit'],['address','Registered address'],
  ['dispatch','Dispatch town and PIN'],['foodLicence','Food licence or registration'],['supportEmail','Customer care email'],
  ['supportPhone','Customer care phone'],['grievance','Grievance contact'],['instagram','Instagram profile URL'],
  ['delivery','Delivery services and timing'],['returns','Returns, damage and refunds'],['privacy','Privacy notice'],['terms','Terms of sale']
 ] as const).map(([key,label])=><Field key={key} name={key} label={label} value={b[key]} area={['address','delivery','returns','privacy','terms'].includes(key)} wide={['delivery','returns','privacy','terms'].includes(key)} max={4000}/>)}</div>
 <Submit>Save optional shop details</Submit></details></ActionForm></section>
 : <section className="admin-card"><div className="section-heading"><div><h2>Products</h2><p className="help">Add real pack prices and photos, then publish each reviewed pickle. Stock can be updated after a local market sale.</p></div><Link className="button" href="/admin/products/new">Add a pickle</Link></div>
 {!products?.length&&<p>Start with a new product. No example packs or prices are published.</p>}
 <ul className="order-list">{(products||[]).map(p=>{const packs=(p.elam_packs||[]).filter(v=>!v.deleted_at);return <li key={p.id}><Link href={'/admin/products/'+p.id}><strong>{p.name}</strong><span>{p.published?'Live':'Draft'} · {packs.length} sizes · {packs.filter(v=>v.active).reduce((s,v)=>s+v.stock_on_hand-v.reserved,0)} units available to order</span></Link></li>;})}</ul></section>}
 </>;
}
