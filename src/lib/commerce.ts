import 'server-only';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';
import { eventDb } from './supabase';
import { FormError } from './http';
import { siteOrigin } from './config';
import { formatPackWeight } from './pack-weight';
import { releaseExpiredReservations } from './reservations';
const cookieName = 'elam_bag';
type Entry = { pack: string; quantity: number };
const key = () => {
  if (!process.env.ELAM_BAG_SECRET || process.env.ELAM_BAG_SECRET.length < 32)
    throw new FormError('The bag is awaiting server setup.', 503);
  return process.env.ELAM_BAG_SECRET;
};
function signature(body: string) { return createHmac('sha256', key()).update(body).digest('base64url'); }
export async function entries(): Promise<Entry[]> {
  const cookie = (await cookies()).get(cookieName)?.value;
  if (!cookie || cookie.length > 3500) return [];
  const [body, tag] = cookie.split('.');
  if (!body || !tag) return [];
  const expected = signature(body);
  if (tag.length !== expected.length || !timingSafeEqual(Buffer.from(tag), Buffer.from(expected))) return [];
  try {
    const list: unknown = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!Array.isArray(list) || list.length > 20 || !list.every((e: any) =>
      e && typeof e.pack === 'string' && /^[0-9a-f-]{36}$/.test(e.pack) &&
      Number.isInteger(e.quantity) && e.quantity >= 1 && e.quantity <= 10)) return [];
    return list as Entry[];
  } catch { return []; }
}
export async function saveEntries(list: Entry[]) {
  const jar = await cookies();
  if (!list.length) { jar.delete(cookieName); return; }
  const body = Buffer.from(JSON.stringify(list)).toString('base64url');
  jar.set(cookieName, body + '.' + signature(body), {
    httpOnly: true, sameSite: 'lax', secure: siteOrigin()?.startsWith('https://') ?? false,
    path: '/', maxAge: 60 * 60 * 24 * 7,
  });
}
export async function bagDetails() {
  const list = await entries();
  if (!list.length) return [];
  await releaseExpiredReservations();
  const { data, error } = await eventDb().from('elam_packs')
    .select('id,net_grams,price_paise,shipping_grams,stock_on_hand,reserved,active,deleted_at,size_conflict,elam_products(id,handle,name,published,preparation,deleted_at)')
    .in('id', list.map((x) => x.pack));
  if (error) throw new FormError('Could not refresh the bag.', 503);
  return list.map((item) => {
    const pack = (data || []).find((p) => p.id === item.pack);
    const product: any = pack?.elam_products;
    return pack && product ? {
      pack: pack.id, quantity: item.quantity, name: product.name as string,
      handle: product.handle as string, preparation: product.preparation as string,
      packName: formatPackWeight(pack.net_grams), pricePaise: pack.price_paise as number, shippingGrams: pack.shipping_grams as number,
      removed: Boolean(pack.deleted_at || product.deleted_at), missing: false,
      available: Boolean(pack.active && !pack.deleted_at && !pack.size_conflict && product.published && !product.deleted_at && pack.stock_on_hand - pack.reserved >= item.quantity),
    } : {
      pack: item.pack, quantity: item.quantity, name: 'Removed product', handle: '', preparation: 'unknown',
      packName: 'Unavailable size', pricePaise: 0, shippingGrams: 0, available: false, removed: true, missing: true,
    };
  });
}
export async function readBag() {
  const lines = await entries();
  return { totalQuantity: lines.reduce((sum, line) => sum + line.quantity, 0) };
}
