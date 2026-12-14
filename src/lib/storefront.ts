import 'server-only';
import { cache } from 'react';
import { artKey, familyRange, type Product } from './catalog';
import { eventDb } from './supabase';
import { supabaseConfig } from './config';
import { formatPackWeight } from './pack-weight';
import { releaseExpiredReservations } from './reservations';

type Row = Record<string, any>;
export function mapProduct(row: Row): Product {
  const photos = [...(row.elam_product_photos || [])].sort((a, b) => a.sort_order - b.sort_order)
    .map((p) => ({ url: '/api/pantry/photo/' + p.id, alt: p.alt }));
  return {
    id: row.id, handle: row.handle, name: row.name, category: row.category,
    kind: row.kind, description: row.description, preparation: row.preparation,
    leadTime: row.lead_time, art: artKey(row.handle), photos, image: photos[0] || null,
    variants: (row.elam_packs || []).filter((v: Row) => v.active && !v.deleted_at && !v.size_conflict)
      .sort((a: Row, b: Row) => a.net_grams - b.net_grams).map((v: Row) => ({
      id: v.id, pack: formatPackWeight(v.net_grams), price: (v.price_paise / 100).toFixed(2),
      quantity: Math.max(0, v.stock_on_hand - v.reserved),
      available: v.stock_on_hand > v.reserved,
    })),
    ingredients: row.ingredients, allergens: row.allergens, storage: row.storage,
    storageAfter: row.storage_after, shelfLife: row.shelf_life, dietary: row.dietary,
    labelDetails: row.label_details, labelVersion: row.label_version, species: row.species,
    community: false,
  };
}
const columns = '*,elam_packs(*),elam_product_photos(*)';
export const listProducts = cache(async (): Promise<Product[]> => {
  if (!supabaseConfig() || !process.env.SUPABASE_SECRET_KEY) return familyRange;
  // A database draft/paused/deleted handle must not reappear as a fallback preview.
  await releaseExpiredReservations();
  const { data, error } = await eventDb().from('elam_products').select(columns).order('name');
  if (error) throw Error('Product catalogue unavailable. Apply the latest pantry migration.');
  const rows = data || [];
  const released = rows.filter((p) => p.published && !p.deleted_at).map(mapProduct);
  const managedHandles = new Set(rows.map((p) => p.handle));
  return [...released, ...familyRange.filter((p) => !managedHandles.has(p.handle))];
});
export const getProduct = cache(async (handle: string): Promise<Product | null> => {
  if (!/^[a-z0-9][a-z0-9-]{0,119}$/.test(handle)) return null;
  if (!supabaseConfig() || !process.env.SUPABASE_SECRET_KEY)
    return familyRange.find((p) => p.handle === handle) ?? null;
  await releaseExpiredReservations();
  const { data, error } = await eventDb().from('elam_products').select(columns).eq('handle', handle).maybeSingle();
  if (error) throw Error('Product catalogue unavailable');
  if (data) return data.published && !data.deleted_at ? mapProduct(data) : null;
  return familyRange.find((p) => p.handle === handle) ?? null;
});
