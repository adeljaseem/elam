import 'server-only';
import { cache } from 'react';
import { business } from './business';
import { emptyBusiness, type Business } from './business-model';
import { siteOrigin } from './config';
import { eventDb } from './supabase';
import { checkOrdering } from './ordering-checks';

const deliveryStatus = cache(async () => {
  let delivery: 'open' | 'closed' | 'unavailable' = 'unavailable';
  try {
    const { data, error } = await eventDb().from('elam_delivery_regions')
      .select('enabled,max_weight_grams').eq('state_code', 'KL').maybeSingle();
    if (!error && data && Number.isInteger(data.max_weight_grams)) delivery = data.enabled ? 'open' : 'closed';
  } catch { /* Missing configuration is shown by the individual checks. */ }
  return delivery;
});

export async function orderingStatusFor(info: Business, businessAvailable = true) {
  return checkOrdering(info, process.env, { siteOrigin: Boolean(siteOrigin()), delivery: await deliveryStatus(), businessAvailable });
}

export const orderingStatus = cache(async () => {
  // These reads are independent; do not make the customer wait for them serially.
  const [info, delivery] = await Promise.all([business().catch(() => null), deliveryStatus()]);
  return checkOrdering(info ?? { ...emptyBusiness }, process.env, {
    siteOrigin: Boolean(siteOrigin()), delivery, businessAvailable: info !== null,
  });
});

export const orderingOpen = cache(async (_kind?: string) => {
  return (await orderingStatus()).open;
});
export async function openProductKinds(products: readonly { kind: string }[]) {
  return (await orderingOpen()) ? [...new Set(products.map((p) => p.kind))] : [];
}
