import Link from '@/components/pending-link';
import { notFound } from 'next/navigation';
import { AdminTop, ChangeId, Field, needAdmin } from '@/components/admin-tools';
import { ActionForm, Submit } from '@/components/action-form';
import { eventDb } from '@/lib/supabase';
import { rupees } from '@/lib/catalog';
import { formatPackWeight } from '@/lib/pack-weight';
import { LoadingImage } from '@/components/loading-image';
import { PackWeightFields } from '@/components/pack-weight-fields';
import { releaseExpiredReservations } from '@/lib/reservations';
type Pack = { id:string; price_paise:number; stock_on_hand:number; reserved:number; active:boolean; net_grams:number; shipping_grams:number|null; deleted_at:string|null; size_conflict:boolean };
export default async function ProductEdit({params,searchParams}:{params:Promise<{id:string}>;searchParams:Promise<{notice?:string}>}){
 await needAdmin();const {id}=await params;const {notice}=await searchParams;
 if(!/^[0-9a-f-]{36}$/.test(id))notFound();
 await releaseExpiredReservations();
 const {data:p,error}=await eventDb().from('elam_products').select('*,elam_packs(*),elam_product_photos(*)').eq('id',id).is('deleted_at',null).maybeSingle();
 if(error||!p)notFound();
 return <><AdminTop title={p.name}/><Link className="text-link" href="/admin">← All products</Link>{notice&&<p className="feedback">{notice}</p>}
 <div className="order-layout"><div className="stack">
 <section className="admin-card"><h2>Product details · {p.published?'Live':'Draft'}</h2><p className="help">Changing ingredients or product type pauses a live variety for review. The web address remains stable if you rename it.</p><p className="help">Web address: {p.published?<Link href={'/pickles/'+p.handle}>/pickles/{p.handle}</Link>:<span>/pickles/{p.handle} (available after publishing)</span>}</p>
 <ActionForm action="/api/pantry/admin/product" className="stack"><input type="hidden" name="id" value={p.id}/><div className="fields">
  <Field name="name" label="Product name" value={p.name} required max={140}/>
  <fieldset className="choice-group"><legend>Product type</legend><div className="choice-grid">{([['plant','Fruit or vegetable'],['fish','Fish'],['beef','Beef'],['other','Other']] as const).map(([value,label])=><label className="choice-tile" key={value}><input type="radio" name="kind" value={value} defaultChecked={p.kind===value}/><span>{label}</span></label>)}</div></fieldset>
  <fieldset className="choice-group wide"><legend>Preparation</legend><div className="choice-grid">{([['ready','Already prepared, ready to pack'],['to_order','Prepared after ordering']] as const).map(([value,label])=><label className="choice-tile" key={value}><input type="radio" name="preparation" value={value} defaultChecked={p.preparation===value}/><span>{label}</span></label>)}</div></fieldset>
  <Field name="description" label="About this pickle" value={p.description} area wide max={3000}/>
  <Field name="ingredients" label="Ingredients (shown to customers)" value={p.ingredients} area wide max={3000}/>
  <Field name="allergens" label="Allergens and cross-contact information" value={p.allergens} area wide max={3000}/>
  <Field name="storage" label="Storage before opening" value={p.storage} area max={2000}/>
  <Field name="storage_after" label="Storage after opening" value={p.storage_after} area max={2000}/>
  <Field name="shelf_life" label="Shelf life" value={p.shelf_life} max={1000}/>
  <Field name="dietary" label="Dietary information" value={p.dietary} max={1000}/>
  <Field name="species" label="Fish or meat variety (if relevant)" value={p.species} max={500}/>
  <Field name="lead_time" label="Preparation time" value={p.lead_time} max={500}/>
  <Field name="label_details" label="Other label information" value={p.label_details} area wide max={3000}/>
  <Field name="label_version" label="Label version (internal reference)" value={p.label_version} max={200}/>
 </div><Submit>Save product draft</Submit></ActionForm>
 <ActionForm action="/api/pantry/admin/publish"><input type="hidden" name="id" value={p.id}/><input type="hidden" name="published" value={p.published?'false':'true'}/><Submit className="button outline">{p.published?'Pause and hide this product':'Publish after review'}</Submit></ActionForm>
 </section>
 <section className="admin-card"><h2>Sizes, prices and capacity</h2><p className="help">Customers choose the pickle weight, such as 200 g, 500 g or 1 kg. Set the price and available quantity for each size. For prepared-to-order sizes, stock means how many packs the kitchen can fulfil. If a size has been ordered before, add a new size instead of changing its weight.</p>
 {(p.elam_packs||[]).filter((v:Pack)=>!v.deleted_at).sort((a:Pack,b:Pack)=>a.net_grams-b.net_grams).map((v:Pack)=><div className="panel" key={v.id}><strong>{formatPackWeight(v.net_grams)} · {rupees(String(v.price_paise/100))}</strong><p>{v.stock_on_hand-v.reserved} available · {v.reserved} reserved · {v.active?'Available size':'Hidden size'}</p>
  {v.size_conflict&&<p className="feedback">Another pack has this same weight. Change this weight or delete the duplicate, then save the size before making it available.</p>}
  {v.shipping_grams===null&&<p className="help">Packed weight is not measured yet. This size stays hidden until you enter its packed weight and make it available.</p>}
  <ActionForm action="/api/pantry/admin/pack" className="stack"><input type="hidden" name="product" value={p.id}/><input type="hidden" name="id" value={v.id}/><div className="fields"><PackWeightFields grams={v.net_grams}/><Field name="shipping" label="Measured packed weight (g)" value={v.shipping_grams??''} type="number" min={1} max={10000}/><Field name="price" label="Price for this size ₹" value={(v.price_paise/100).toFixed(2)} type="number" step="0.01" required min={1}/></div><label className="check-label"><input name="active" type="checkbox" defaultChecked={v.active}/> This size can be ordered (measured packed weight required)</label><Submit>Save size</Submit></ActionForm>
  <ActionForm action="/api/pantry/admin/stock" className="stack"><ChangeId/><input type="hidden" name="pack" value={v.id}/><label className="field">Units to add or subtract<input name="delta" type="number" min={-10000} max={10000} required placeholder="-2 for market sale"/></label><label className="field">Reason<input name="reason" maxLength={120} required placeholder="Kitchen capacity or local market sale"/></label><Submit>Record stock change</Submit></ActionForm>
  <details className="edit-fold"><summary>Delete this size</summary><ActionForm action="/api/pantry/admin/delete-pack" className="stack"><input type="hidden" name="id" value={v.id}/><input type="hidden" name="product" value={p.id}/><p className="help">Remove {formatPackWeight(v.net_grams)} from this product. Earlier orders and stock records are kept.</p><label className="check-label"><input name="confirmed" type="checkbox" required/> Delete the {formatPackWeight(v.net_grams)} size</label><Submit className="button outline">Delete size</Submit></ActionForm></details>
 </div>)}
 <ActionForm action="/api/pantry/admin/pack" className="stack"><input type="hidden" name="product" value={p.id}/><h3>Add size</h3><div className="fields"><PackWeightFields/><Field name="shipping" label="Measured packed weight (g), when known" type="number" min={1} max={10000}/><Field name="price" label="Price for this size ₹" type="number" step="0.01" required min={1}/></div><p className="help">Leave packed weight blank while this size is a draft. Before making it available, weigh the pickle, container, lid and postal packaging together. Checkout adds this packed weight for every unit in the order. Add verified stock or made-to-order capacity, then save with “This size can be ordered” checked. For a 5 kg size, set a parcel limit above its packed weight in <Link href="/admin/delivery">Delivery rules</Link>.</p><Submit>Add size</Submit></ActionForm></section>
 <section className="admin-card"><h2>Delete product</h2><p>Remove this product and all its sizes from the shop. Earlier orders and stock records are kept so existing orders can still be fulfilled.</p><details className="edit-fold"><summary>Delete {p.name}</summary><ActionForm action="/api/pantry/admin/delete-product" className="stack"><input type="hidden" name="id" value={p.id}/><label className="check-label"><input name="confirmed" type="checkbox" required/> Delete {p.name} and all its sizes</label><Submit className="button outline">Delete product</Submit></ActionForm></details></section>
 </div><aside className="stack order-aside"><section className="admin-card"><h2>Product photos · optional</h2><p className="help">Add real photographs of this product whenever you are ready. Without a photo, an ingredient illustration appears. The editorial hero artwork is not a listing photo.</p>
 {(p.elam_product_photos||[]).map((photo: {id:string;alt:string})=><div key={photo.id}><LoadingImage src={'/api/pantry/photo/'+photo.id} alt={photo.alt} width={240} style={{maxWidth:'100%',height:'auto'}}/><p>{photo.alt}</p><ActionForm action="/api/pantry/admin/delete-photo"><input type="hidden" name="id" value={photo.id}/><input type="hidden" name="product" value={p.id}/><label className="check-label"><input name="confirmed" type="checkbox" required/> Remove this photo</label><Submit className="text-button">Delete photo</Submit></ActionForm></div>)}
 <ActionForm action="/api/pantry/admin/photo" multipart photoField="image" className="stack"><ChangeId/><input type="hidden" name="product" value={p.id}/><label className="field">Actual product photograph<input name="image" type="file" accept="image/jpeg,image/png,image/webp" required/></label><p className="help">JPEG, PNG or WebP up to 30 MiB and 60 megapixels. Large photos are automatically compressed before upload.</p><label className="field">Describe the photo<input name="alt" maxLength={200} required/></label><Submit>Upload photo</Submit></ActionForm></section></aside></div></>;
}
