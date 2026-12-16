import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { revalidatePath } from 'next/cache';
import { adminSession, eventDb } from '@/lib/supabase';
import { requireOrigin, limitedForm, reply, failure, field, integer, FormError } from '@/lib/http';
import { productHandle } from '@/lib/product-handle';
import { parsePackWeight } from '@/lib/pack-weight';
import { scheduleNotificationDispatch } from '@/lib/notifications/server';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const money=(v:string)=>{if(!/^\d{1,7}(?:\.\d{1,2})?$/.test(v))throw new FormError('Enter a valid INR price.');return Number(v.split('.')[0])*100+Number((v.split('.')[1]||'').padEnd(2,'0'));};
const parcelGrams=(value:string)=>{
 if(!/^\d{1,2}(?:\.\d{1,3})?$/.test(value))throw new FormError('Enter packed weight in kg, up to three decimal places.');
 const [whole,fraction='']=value.split('.'),grams=Number(whole)*1000+Number(fraction.padEnd(3,'0'));
 if(grams<1||grams>10000)throw new FormError('Choose a packed weight above zero and at most 10 kg.');
 return grams;
};
export async function POST(req:Request,{params}:{params:Promise<{action:string}>}){
 let back='/admin',message='Saved.';
 try {
  requireOrigin(req);const staff=await adminSession();if(!staff)throw new FormError('Administrator sign-in required.',403);
  const {action}=await params;
  if(!['product','publish','delete-product','delete-pack','pack','stock','photo','delete-photo','delivery','remove-delivery','delete-delivery','kerala-rate','weight-rates','close-kerala','add-kerala-pin','remove-kerala-pin','block-kerala-pin','verify','stage','cancel','refund'].includes(action))throw new FormError('Unknown action.',404);
  const f=await limitedForm(req,action==='photo'?6*1024*1024:30000);
  const db=eventDb();
  if(action==='product'){
   const id=field(f,'id',36),name=field(f,'name',140),kind=field(f,'kind',10);
   if(name.length<2||!['plant','fish','beef','other'].includes(kind))throw new FormError('Check the name and product type.');
   const value:Record<string,unknown>={name,kind};
   if(id){if(!uuid.test(id))throw new FormError('Invalid product.');back='/admin/products/'+id;
    const {data:current}=await db.from('elam_products').select('kind,ingredients,published').eq('id',id).is('deleted_at',null).single();
    if(!current)throw new FormError('Product unavailable.',404);
    value.description=field(f,'description',3000);value.ingredients=field(f,'ingredients',3000);
    for(const [key,max] of [['allergens',3000],['storage',2000],['storage_after',2000],['shelf_life',1000],['dietary',1000],['species',500],['lead_time',500],['label_details',3000],['label_version',200]] as const) value[key]=field(f,key,max);
    const method=field(f,'preparation',20);if(!['ready','to_order'].includes(method))throw new FormError('Choose a preparation method.');value.preparation=method;
    if(current.published&&(current.kind!==kind||current.ingredients!==value.ingredients))value.published=false;
    value.updated_at=new Date().toISOString();
    const {error}=await db.from('elam_products').update(value).eq('id',id).is('deleted_at',null).select('id').single();if(error)throw new FormError('Could not save the product.',409);
   }else{
    const base=productHandle(name),operation=field(f,'operation',36);
    if(!base)throw new FormError('Use at least one English letter or digit in the product name for its URL.');
    if(!uuid.test(operation))throw new FormError('Refresh the product form before creating a draft.');
    const {data:created,error}=await db.rpc('elam_create_product_draft',{p_name:name,p_kind:kind,p_base:base,p_actor:staff.user.id,p_op:operation});
    if(error||!created)throw new FormError(error?.message.includes('different details')?'This submission was already used. Open a fresh form for a different product.':error?.message.includes('removed')?'This draft was already removed. Open a fresh form if you want a new product.':'Could not confirm the draft. Retry this same form to recover it; do not create another draft.',409);
    back='/admin/products/'+created;
   }
  }else if(action==='publish'){
   const id=field(f,'id',36),published=field(f,'published')==='true';if(!uuid.test(id))throw new FormError('Invalid product.');back='/admin/products/'+id;
   if(published){
    const {data:p,error}=await db.from('elam_products').select('ingredients,elam_packs(active,deleted_at,size_conflict)').eq('id',id).is('deleted_at',null).single();
    if(error||!p)throw new FormError('Product unavailable.',404);
    if(!p.ingredients?.trim())throw new FormError('Save the product details with ingredients before publishing.');
    if(!p.elam_packs.some((v:{active:boolean;deleted_at:string|null;size_conflict:boolean})=>v.active&&!v.deleted_at&&!v.size_conflict))throw new FormError('Add a priced size, check “This size can be ordered”, then click “Save size” before publishing.');
    const {data:region}=await db.from('elam_delivery_regions').select('enabled').eq('state_code','KL').single();
    if(!region?.enabled)throw new FormError('Set and open Kerala postage in Delivery rules first.');
   }
   const {error}=await db.from('elam_products').update({published,updated_at:new Date().toISOString()}).eq('id',id).is('deleted_at',null).select('id').single();
   if(error)throw new FormError('Could not change publication.',409);
  }else if(action==='delete-product'){
   const id=field(f,'id',36);if(!uuid.test(id)||f.get('confirmed')!=='on')throw new FormError('Confirm that you want to delete this product.');
   back='/admin/products/'+id;
   const {error}=await db.rpc('elam_delete_product',{p_id:id,p_actor:staff.user.id});
   if(error)throw new FormError('Could not delete this product. Refresh and try again.',409);
   back='/admin';message='Product deleted from the catalogue. Existing orders and stock history are retained.';
  }else if(action==='delete-pack'){
   const id=field(f,'id',36),product=field(f,'product',36);
   if(!uuid.test(id)||!uuid.test(product)||f.get('confirmed')!=='on')throw new FormError('Confirm that you want to delete this size.');
   back='/admin/products/'+product;
   const {error}=await db.rpc('elam_delete_pack',{p_id:id,p_product:product,p_actor:staff.user.id});
   if(error)throw new FormError('Could not delete this size. Refresh and try again.',409);
   message='Size deleted. Existing orders and stock history are retained. If no active sizes remain, the product is now a draft.';
  }else if(action==='pack'){
   const product=field(f,'product',36),id=field(f,'id',36);if(!uuid.test(product)||id&&!uuid.test(id))throw new FormError('Invalid pack.');back='/admin/products/'+product;
   let net:number;
   try{net=parsePackWeight(field(f,'net',20),field(f,'net_unit',2)||'g');}
   catch(e){throw new FormError(e instanceof Error?e.message:'Enter the pickle weight in grams or kilograms.');}
   const active=Boolean(id)&&f.get('active')==='on';
   const shipping=field(f,'shipping',15)?integer(f,'shipping',net,10000):null,price_paise=money(field(f,'price',20));
   if(active&&shipping===null)throw new FormError('Enter the measured packed weight before making this size available.');
   if(price_paise<100||price_paise>10000000)throw new FormError('Enter a price between ₹1 and ₹100,000.');
   const {error}=await db.rpc('elam_save_pack',{p_id:id||null,p_product:product,p_net:net,p_shipping:shipping,p_price:price_paise,
    p_active:active,p_actor:staff.user.id});
   if(error)throw new FormError(error.message.includes('already has that weight')?
    'This product already has that weight. Delete or change the duplicate size first.':
    error.message.includes('order history')?'This size has order history. Add a new size, then delete the old size if it is no longer sold.':
    error.message.includes('reserved orders')?'Finish or cancel the reserved orders before changing this size’s weight.':
    'Could not save the size. Check its weight and price, and refresh the product.',409);
  }else if(action==='stock'){
   const pack=field(f,'pack',36),operation=field(f,'operation',36),delta=integer(f,'delta',-10000,10000),reason=field(f,'reason',120);
   if(!uuid.test(pack)||!uuid.test(operation)||!delta||reason.length<3)throw new FormError('Check the stock adjustment.');
   const {data:p}=await db.from('elam_packs').select('product_id').eq('id',pack).is('deleted_at',null).single();if(!p)throw new FormError('Pack unavailable.');back='/admin/products/'+p.product_id;
   const {error}=await db.rpc('elam_upi_stock',{p_pack:pack,p_delta:delta,p_reason:reason,p_actor:staff.user.id,p_op:operation});
   if(error)throw new FormError('Could not adjust stock. Reserved jars cannot be removed.',409);
  }else if(action==='photo'){
   const product=field(f,'product',36),alt=field(f,'alt',200),file=f.get('image');if(!uuid.test(product)||alt.length<3||!(file instanceof File)||file.size>5*1024*1024||file.size<100)
    throw new FormError('Choose a photo under 5 MB and describe it.');back='/admin/products/'+product;
   if(!['image/jpeg','image/png','image/webp'].includes(file.type))throw new FormError('Use a JPEG, PNG or WebP photo.');
   const {data:p}=await db.from('elam_products').select('id').eq('id',product).is('deleted_at',null).single();if(!p)throw new FormError('Product unavailable.');
   const operation=field(f,'operation',36);if(!uuid.test(operation))throw new FormError('Refresh the photo form before uploading.');
   let bytes:Buffer;try{bytes=await sharp(Buffer.from(await file.arrayBuffer()),{limitInputPixels:20_000_000}).rotate().resize(1200,1200,{fit:'inside',withoutEnlargement:true}).webp({quality:82}).toBuffer();}catch{throw new FormError('The photograph could not be decoded.');}
   const hash=createHash('sha256').update(bytes).digest('hex');
   const {data:prepared,error:prepareError}=await db.rpc('elam_prepare_product_photo',{p_product:product,p_hash:hash,p_alt:alt,p_label:f.get('label_photo')==='on',p_actor:staff.user.id,p_op:operation});
   if(prepareError||!prepared)throw new FormError(prepareError?.message.includes('eight photos')?'Keep up to eight photos per product; retry pending uploads before starting new ones.':prepareError?.message.includes('different details')?'This upload attempt is already attached to another photo. Refresh before choosing a different file.':prepareError?.message.includes('removed')?'This photograph was already removed. Refresh before uploading it again.':'Could not prepare the upload. Retry the same form.',409);
   if(!prepared.complete){
    const upload=await db.storage.from('elam-products').upload(prepared.path,bytes,{contentType:'image/webp',upsert:false});
    // A previous uncertain attempt may have uploaded the exact hash-bound file.
    // Never overwrite a different object, and never delete it after an ambiguous commit.
    if(upload.error&&String(upload.error.statusCode)!=='409'&&!/already exists/i.test(upload.error.message))throw new FormError('Photo upload was interrupted. Retry this same file and form to finish it.',503);
    const {error:finishError}=await db.rpc('elam_finish_product_photo',{p_actor:staff.user.id,p_op:operation});
    if(finishError)throw new FormError('Photo upload could not be confirmed. Retry this same form to finish it without duplicating the photo.',503);
   }
  }else if(action==='delete-photo'){
   const id=field(f,'id',36),product=field(f,'product',36);if(!uuid.test(id)||!uuid.test(product)||f.get('confirmed')!=='on')throw new FormError('Confirm that you want to remove this photo.');back='/admin/products/'+product;
   const {data:photo}=await db.from('elam_product_photos').select('path,is_label_photo').eq('id',id).eq('product_id',product).single();if(!photo)throw new FormError('Photo unavailable.');
   const {error}=await db.from('elam_product_photos').delete().eq('id',id);if(error)throw new FormError('Could not remove photo.',409);
   await db.storage.from('elam-products').remove([photo.path]);
  }else if(action==='kerala-rate'){
   back='/admin/delivery';const postage=money(field(f,'postage',15));
   const max_weight_grams=parcelGrams(field(f,'max_weight_kg',12));
   if(postage>1000000||f.get('verified')!=='on')throw new FormError('Check Kerala service and the flat rate for your permitted parcel size.');
   const {error}=await db.from('elam_delivery_regions').update({postage_paise:postage,max_weight_grams,rate_mode:'flat',enabled:true,reviewed_at:new Date().toISOString()}).eq('state_code','KL').select('state_code').single();
   if(error)throw new FormError('Could not open Kerala postage.',409);
  }else if(action==='weight-rates'){
   back='/admin/delivery';const max_weight_grams=parcelGrams(field(f,'max_weight_kg',12));
   if(f.get('verified')!=='on')throw new FormError('Verify the postal service, tax and packing charges before using weight bands.');
   const rates:{max_weight_grams:number;postage_paise:number;packing_paise:number}[]=[];
   for(let i=0;i<20;i++){
    const limit=field(f,'tier_'+i+'_max_kg',12),postal=field(f,'tier_'+i+'_postage',15),packing=field(f,'tier_'+i+'_packing',15);
    if(!limit&&!postal&&!packing)continue;
    if(!limit||!postal||!packing)throw new FormError('Complete all three fields in each weight band, or remove that band. Enter 0 for a charge you include elsewhere.');
    const rate={max_weight_grams:parcelGrams(limit),postage_paise:money(postal),packing_paise:money(packing)};
    if(rate.postage_paise+rate.packing_paise>1000000)throw new FormError('Delivery and packing together must be at most ₹10,000 per order.');
    if(rates.some(r=>r.max_weight_grams===rate.max_weight_grams))throw new FormError('Use a different maximum weight for each band.');
    rates.push(rate);
   }
   if(!rates.length||Math.max(...rates.map(r=>r.max_weight_grams))<max_weight_grams)throw new FormError('Add weight bands covering the full packed order limit.');
   const {error}=await db.rpc('elam_save_delivery_weight_rates',{p_rates:rates,p_max_grams:max_weight_grams,p_verified:true,p_actor:staff.user.id});
   if(error)throw new FormError('Could not save the delivery weight bands. Check their weights and charges, then retry.',409);
   message='Verified weight bands are now used for delivery and outer packing. Existing PIN exceptions still take priority.';
  }else if(action==='close-kerala'){
   back='/admin/delivery';const {error}=await db.from('elam_delivery_regions').update({enabled:false}).eq('state_code','KL');
   if(error)throw new FormError('Could not pause Kerala delivery.',409);
  }else if(action==='add-kerala-pin'){
   back='/admin/delivery';const pin=field(f,'pin',6);
   if(!/^6(?:7[0-9]|8[0-9]|9[0-5])[0-9]{3}$/.test(pin)||f.get('verified')!=='on')throw new FormError('Confirm this new Kerala PIN against India Post first.');
   const {error}=await db.from('elam_kerala_pins').upsert({pin,source:'Owner verified with India Post'});
   if(error)throw new FormError('Could not add the PIN.',409);
  }else if(action==='remove-kerala-pin'){
   back='/admin/delivery';const pin=field(f,'pin',6);
   if(!/^[1-9][0-9]{5}$/.test(pin)||f.get('confirmed')!=='on')throw new FormError('Confirm removal of this PIN from the directory.');
   const {error}=await db.from('elam_kerala_pins').delete().eq('pin',pin);
   if(error)throw new FormError('Could not remove that PIN.',409);
  }else if(action==='block-kerala-pin'){
   back='/admin/delivery';const pin=field(f,'pin',6);
   if(!/^[1-9][0-9]{5}$/.test(pin))throw new FormError('Enter a six-digit PIN.');
   const {data:known}=await db.from('elam_kerala_pins').select('pin').eq('pin',pin).maybeSingle();
   if(!known)throw new FormError('This PIN is not in the Kerala directory.',409);
   const {error}=await db.from('elam_delivery_zones').upsert({pin,postage_paise:0,enabled:false,reviewed_at:new Date().toISOString()});
   if(error)throw new FormError('Could not close this PIN.',409);
  }else if(action==='delivery'){
   const pin=field(f,'pin',6),postage=money(field(f,'postage',15));if(!/^[1-9]\d{5}$/.test(pin)||postage>1000000||f.get('verified')!=='on')throw new FormError('Confirm the actual postal service and postage for this PIN.');back='/admin/delivery';
   const {data:known}=await db.from('elam_kerala_pins').select('pin').eq('pin',pin).maybeSingle();
   if(!known)throw new FormError('Add and verify this Kerala PIN in the directory first.',409);
   const {error}=await db.from('elam_delivery_zones').upsert({pin,postage_paise:postage,enabled:true,reviewed_at:new Date().toISOString()});if(error)throw new FormError('Could not save this PIN.',409);
  }else if(action==='delete-delivery'){
   back='/admin/delivery';const pin=field(f,'pin',6);
   if(!/^[1-9][0-9]{5}$/.test(pin)||f.get('confirmed')!=='on')throw new FormError('Confirm deletion of this PIN exception.');
   const {error}=await db.from('elam_delivery_zones').delete().eq('pin',pin);
   if(error)throw new FormError('Could not delete the PIN exception.',409);
   message='PIN exception deleted. Listed Kerala PINs now use the default delivery rate and availability.';
  }else if(action==='remove-delivery'){
   const pin=field(f,'pin',6);back='/admin/delivery';if(!/^[1-9]\d{5}$/.test(pin))throw new FormError('Invalid PIN.');
   const {error}=await db.from('elam_delivery_zones').update({enabled:false}).eq('pin',pin);if(error)throw new FormError('Could not close this PIN.',409);
  }else if(action==='verify'){
   const id=field(f,'id',36),utr=field(f,'utr',64),op=field(f,'operation',36);if(!uuid.test(id)||!uuid.test(op)||f.get('bank_checked')!=='on')throw new FormError('Check the receiving bank credit, then confirm.');back='/admin/orders/'+id;
   const {data:paymentOrder}=await db.from('elam_upi_orders').select('payment_provider').eq('id',id).single();
   if(!paymentOrder||paymentOrder.payment_provider==='razorpay')throw new FormError('Use Check Razorpay status for gateway orders. Manual bank confirmation is for manual UPI only.',409);
   const {data:outcome,error}=await db.rpc('elam_upi_confirm',{p_id:id,p_utr:utr,p_actor:staff.user.id,p_op:op});
   if(error)throw new FormError(error.message.includes('stock')?'The credit is late and the jars are no longer available. Keep this order for manual resolution/refund.':'Could not confirm. Check the amount, payee and unique bank reference; refresh the order.',409);
   scheduleNotificationDispatch(req,id);
   if(outcome==='review')return reply(req,{next:back,message:'Bank credit recorded for review. This order was cancelled or its stock is unavailable. Resolve it with the customer or record a completed refund.'});
  }else if(action==='stage'){
   const id=field(f,'id',36),op=field(f,'operation',36),stage=field(f,'stage',30),article=field(f,'article',35),note=field(f,'note',360),revision=integer(f,'revision',0,2147483647);
   if(!uuid.test(id)||!uuid.test(op))throw new FormError('Refresh the order.');back='/admin/orders/'+id;
   const {data:paymentOrder}=await db.from('elam_upi_orders').select('gateway_mode,gateway_refund_pending,gateway_refunded_paise').eq('id',id).single();
   if(!paymentOrder||paymentOrder.gateway_mode==='test'||paymentOrder.gateway_refund_pending||paymentOrder.gateway_refunded_paise>0)throw new FormError('Test orders and payments under refund review cannot be dispatched.',409);
   if(stage==='shipped'&&f.get('booked')!=='on')throw new FormError('Confirm the India Post receipt.');
   const {error}=await db.rpc('elam_upi_set_stage',{p_id:id,p_expected:revision,p_stage:stage,p_note:note,p_article:article||null,p_actor:staff.user.id,p_op:op});
   if(error)throw new FormError('Could not update this paid order. Refresh and review its current stage.',409);
   scheduleNotificationDispatch(req,id);
  }else if(action==='cancel'){
   const id=field(f,'id',36),op=field(f,'operation',36);if(!uuid.test(id)||!uuid.test(op))throw new FormError('Invalid order.');back='/admin/orders/'+id;
   const {error}=await db.rpc('elam_upi_cancel',{p_id:id,p_actor:staff.user.id,p_op:op});
   if(error)throw new FormError('Only unpaid pending orders can be cancelled here.',409);
   scheduleNotificationDispatch(req,id);
  }else if(action==='refund'){
   const id=field(f,'id',36),op=field(f,'operation',36),reference=field(f,'reference',100);
   if(!uuid.test(id)||!uuid.test(op)||f.get('refund_checked')!=='on')throw new FormError('Complete the bank refund first, then record its reference.');
   back='/admin/orders/'+id;
   const {data:paymentOrder}=await db.from('elam_upi_orders').select('payment_provider').eq('id',id).single();
   if(!paymentOrder||paymentOrder.payment_provider==='razorpay')throw new FormError('Issue Razorpay refunds in its dashboard, then check the provider status here.',409);
   const {error}=await db.rpc('elam_upi_refund',{p_id:id,p_reference:reference,p_actor:staff.user.id,p_op:op});
   if(error)throw new FormError('Refund could not be recorded. Refresh this unshipped order and verify the bank reference.',409);
   scheduleNotificationDispatch(req,id);
  }
  revalidatePath('/');revalidatePath('/shop');revalidatePath('/cart');revalidatePath('/checkout');revalidatePath('/pickles/[handle]','page');revalidatePath('/admin');revalidatePath(back);
  return reply(req,{next:back,message});
 }catch(e){return failure(req,e,back);}
}
