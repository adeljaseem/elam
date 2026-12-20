import { adminSession, eventDb, publicDb } from '@/lib/supabase';
import { uuidPattern } from '@/lib/community/content';

export const dynamic = 'force-dynamic';
const headers = {
  'Cache-Control': 'private, no-store, max-age=0',
  'X-Content-Type-Options': 'nosniff',
  'Cross-Origin-Resource-Policy': 'same-origin',
};
const missing = () => new Response(null, { status: 404, headers });

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!uuidPattern.test(id)) return missing();
  const url = new URL(req.url);
  const size = url.searchParams.get('size') || 'large';
  if (size !== 'large' && size !== 'small') return missing();
  try {
    let hash: string | null;
    if (url.searchParams.get('preview') === '1') {
      const session = await adminSession();
      if (!session) return missing();
      const result = await session.db
        .from('elam_gallery')
        .select('content_hash')
        .eq('id', id)
        .eq('ready', true)
        .eq('media_kind', 'photo')
        .maybeSingle();
      if (result.error) throw Error('Photo lookup unavailable');
      hash = result.data?.content_hash;
    } else {
      const db = publicDb();
      if (!db) return missing();
      const result = await db.rpc('elam_public_photo', { p_id: id });
      if (result.error) throw Error('Photo lookup unavailable');
      hash = result.data;
    }
    if (!hash || !/^[a-f0-9]{64}$/.test(hash)) return missing();
    const result = await eventDb().storage.from('elam-community').download(`${id}/${hash}/${size}.webp`);
    if (result.error || !result.data) throw Error('Photo unavailable');
    return new Response(result.data, { headers: { ...headers, 'Content-Type': 'image/webp' } });
  } catch {
    return new Response(null, { status: 503, headers });
  }
}
