import 'server-only';
import { publicDb } from '@/lib/supabase';
import { pageSize, type Photo, type Review } from './content';

export async function published<T extends Photo | Review>(section: 'gallery' | 'reviews', page: number) {
  const db = publicDb();
  if (!db) return { rows: [] as T[], more: false, failed: false };
  try {
    const { data, error } = await db.rpc(`elam_public_${section}_media`, { p_page: page });
    if (error || !Array.isArray(data)) throw Error('Public content unavailable');
    return {
      rows: data.slice(0, pageSize) as T[],
      more: data.length > pageSize && page < 10000,
      failed: false,
    };
  } catch {
    return { rows: [] as T[], more: false, failed: true };
  }
}
