import Link from '@/components/pending-link';
import { bagDetails } from '@/lib/commerce';
import { orderingOpen } from '@/lib/sales';
import { rupees, preparationLabel, preparationValue } from '@/lib/catalog';
import { ActionForm, Submit } from '@/components/action-form';
export const metadata = { title:'Your bag', robots:{index:false,follow:false} };
export default async function Cart({ searchParams }: { searchParams: Promise<{notice?:string}> }) {
  const [lines,open,query]=await Promise.all([bagDetails(),orderingOpen(),searchParams]);
  const subtotal=lines.reduce((s,l)=>s+l.pricePaise*l.quantity,0);
  return <div className="shell page-pad cart-page">
    <header className="page-intro"><p className="eyebrow">The pantry</p><h1>Your <em>bag.</em></h1></header>
    {query.notice && <p className="feedback" role="status">{query.notice}</p>}
    {lines.length ? <div className="cart-grid"><div className="cart-items">{lines.map(l=><article className="cart-line" key={l.pack}>
      <div className="cart-item-copy">{l.removed?<h3>{l.name}</h3>:<Link href={'/pickles/'+l.handle}><h3>{l.name}</h3></Link>}<p>{l.packName}{!l.missing&&<> · {rupees(String(l.pricePaise/100))} each</>}</p>
      {!l.missing&&<p className="meta">{preparationLabel(preparationValue(l.preparation))}</p>}
      {!l.available && <p className="feedback">{l.removed?'This size has been removed from the shop. Remove it from your bag to continue.':'This quantity is no longer available. Update your bag.'}</p>}</div>
      <strong className="cart-line-total">{l.missing?'Unavailable':rupees(String(l.pricePaise*l.quantity/100))}</strong>
      <div className="cart-edits">{!l.removed&&<ActionForm action="/api/bag/update"><input type="hidden" name="line" value={l.pack}/><label className="cart-quantity">Qty <input name="quantity" type="number" min="1" max="10" defaultValue={l.quantity} aria-label={'Quantity for '+l.name+', '+l.packName} required/></label><Submit className="text-button" busyText="Updating…">Update</Submit></ActionForm>}
      <ActionForm action="/api/bag/remove"><input type="hidden" name="line" value={l.pack}/><Submit className="text-button" busyText="Removing…">Remove</Submit></ActionForm></div>
    </article>)}</div>
    <aside className="panel cart-summary" aria-labelledby="cart-summary-title"><h2 id="cart-summary-title">Order summary</h2><div className="sum"><span>{lines.some(l=>l.missing)?'Known item subtotal':'Subtotal'}</span><strong>{rupees(String(subtotal/100))}</strong></div>
      <div className="cart-summary-copy"><p>Your product price includes the bottle and seal. We’ll show delivery, outer packing and the final amount before you pay. Your order is confirmed after payment verification.</p>
      <p className="help">Up to 10 packs per order. Packed parcel weight is checked at checkout.</p></div>
      {open && lines.every(l=>l.available) ? <Link className="button" href="/checkout">Continue to delivery</Link> : <p>Ordering is currently closed or a pack needs updating.</p>}
    </aside></div> : <div className="empty"><h2>Your bag is empty.</h2><p>Explore the family’s pickles.</p><Link className="button" href="/shop">Visit the pantry</Link></div>}
  </div>;
}
