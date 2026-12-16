import { revalidatePath } from 'next/cache';
import { adminSession } from '@/lib/supabase';
import { readBusiness, emptyBusiness } from '@/lib/business-model';
import { requireOrigin, limitedForm, reply, failure, field, FormError } from '@/lib/http';
import { orderingStatusFor } from '@/lib/sales';
import { supportPhoneDigits, validSupportEmail } from '@/lib/support';
export async function POST(req:Request,{params}:{params:Promise<{task:string}>}){
 try {
  requireOrigin(req);
  const session=await adminSession(); if(!session) throw new FormError('Administrator sign-in required.',403);
  const {task}=await params; if(task!=='business') throw new FormError('Unknown action.',404);
  const f=await limitedForm(req,50000);
  const vals:Record<string,string|boolean>={};
  const contactLimits:Record<string,number>={supportPhone:40,supportWhatsApp:40,supportEmail:254,supportHours:240};
  for(const k of Object.keys(emptyBusiness)) vals[k]=k==='open'?f.get('open')==='on':field(f,k,contactLimits[k]??4000);
  const b=readBusiness(vals);
  if(b.supportEmail&&!validSupportEmail(b.supportEmail)) throw new FormError('Use a valid customer care email address.');
  if(b.supportPhone){
   const phone=supportPhoneDigits(b.supportPhone);
   if(!phone) throw new FormError('Use a valid customer care phone number, with a country code or a ten-digit Indian number.');
   b.supportPhone='+'+phone;
  }
  if(b.supportWhatsApp){
   const whatsapp=supportPhoneDigits(b.supportWhatsApp);
   if(!whatsapp) throw new FormError('Use a valid WhatsApp number, with a country code or a ten-digit Indian number.');
   b.supportWhatsApp=whatsapp;
  }
  if(b.instagram&&!/^https:\/\/(?:www\.)?instagram\.com\/[A-Za-z0-9_.]+\/?$/.test(b.instagram)) throw new FormError('Use a valid Instagram URL.');
  const op=field(f,'operation',36);
  if(!/^[0-9a-f-]{36}$/.test(op)) throw new FormError('Refresh the form.');
  const {error}=await session.db.rpc('elam_save_business',{op,document:b});
  if(error) throw new FormError('Shop details could not be saved.',409);
  // Read what was actually saved, including an idempotent replay. Never report
  // ordering as open from submitted fields when the shop record is unavailable.
  const {data:saved,error:readError}=await session.db.from('elam_business').select('details').eq('singleton',true).maybeSingle();
  if(readError||!saved) throw new FormError('Could not verify the saved shop settings. Refresh to check the change before trying again.',409);
  const persisted=readBusiness(saved.details);
  const status=await orderingStatusFor(persisted);
  const message=!persisted.open?'Shop settings saved. Online ordering is paused.':status.open
   ?'Shop settings saved. Online ordering is open for live packs with stock.'
   :'Shop settings saved. Ordering is still closed: '+status.checks.filter(c=>!c.ready).map(c=>c.label).join(', ')+'. See the ordering checklist.';
  revalidatePath('/','layout');return reply(req,{message,next:'/admin?tab=business'});
 }catch(e){return failure(req,e,'/admin?tab=business');}
}
