import 'server-only';
import { cache } from 'react';
import { eventDb } from './supabase';

/** Release elapsed holds before reading stock. React cache deduplicates a render. */
export const releaseExpiredReservations = cache(async (): Promise<number> => {
  const { data, error } = await eventDb().rpc('elam_upi_release_expired');
  if (error || !Number.isSafeInteger(data) || Number(data) < 0)
    throw new Error('Stock availability could not be refreshed. Please try again.');
  return Number(data);
});
