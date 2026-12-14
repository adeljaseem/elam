import { adminSession, eventDb } from '@/lib/supabase';
export async function GET(_req:Request,{params}:{params:Promise<{id:string}>}){
 const {id}=await params;if(!/^[0-9a-f-]{36}$/.test(id))return new Response(null,{status:404});
 const db=eventDb();const {data:photo,error}=await db.from('elam_product_photos').select('path,product_id,elam_products(published,deleted_at)').eq('id',id).maybeSingle();
 if(error||!photo)return new Response(null,{status:404});
 const product:any=photo.elam_products;
 if((!product?.published || product?.deleted_at) && !(await adminSession()))return new Response(null,{status:404});
 const {data:file,error:loadError}=await db.storage.from('elam-products').download(photo.path);
 if(loadError||!file)return new Response(null,{status:404});
 return new Response(file.stream(),{headers:{'Content-Type':'image/webp','Cache-Control':'private, max-age=60','X-Content-Type-Options':'nosniff'}});
}
