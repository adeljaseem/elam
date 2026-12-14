import 'server-only';
import { cache } from 'react';
import { publicDb } from './supabase';
import { readBusiness, emptyBusiness } from './business-model';
export const business = cache(async () => {
  const db = publicDb();
  if (!db) return { ...emptyBusiness };
  const { data, error } = await db
    .from('elam_business')
    .select('details')
    .eq('singleton', true)
    .maybeSingle();
  if (error || !data) throw Error('Shop information is temporarily unavailable.');
  return readBusiness(data.details);
});
