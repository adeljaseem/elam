import { adminSession, eventDb, publicDb } from '@/lib/supabase';
import { uuidPattern } from '@/lib/community/content';
import { galleryBucket } from '@/lib/community/photo';
import { videoPosterPath } from '@/lib/community/video-poster';
import { videoBucket, videoPath } from '@/lib/community/video';

export const dynamic = 'force-dynamic';
const headers = {
  'Cache-Control': 'private, no-store, max-age=0',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
};
const missing = () => new Response(null, { status: 404, headers });

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!uuidPattern.test(id)) return missing();
  try {
    let hash: string | null;
    if (new URL(req.url).searchParams.get('preview') === '1') {
      const session = await adminSession();
      if (!session) return missing();
      const result = await session.db.from('elam_gallery').select('content_hash')
        .eq('id', id).eq('media_kind', 'video').eq('ready', true).is('deleted_at', null).maybeSingle();
      if (result.error) throw Error('Video lookup unavailable');
      hash = result.data?.content_hash;
    } else {
      const db = publicDb();
      if (!db) return missing();
      const result = await db.rpc('elam_public_video', { p_id: id });
      if (result.error) throw Error('Video lookup unavailable');
      hash = result.data;
    }
    if (!hash || !/^[a-f0-9]{64}$/.test(hash)) return missing();
    // The cover shares the exact same draft/publication authorization as
    // playback, including the parent review's current visibility.
    if (new URL(req.url).searchParams.get('poster') === '1') {
      const poster = await eventDb().storage.from(galleryBucket).download(videoPosterPath(id, hash));
      if (poster.error || !poster.data) return missing();
      return new Response(poster.data, {headers: {...headers, 'Content-Type': 'image/webp', 'Cross-Origin-Resource-Policy': 'same-origin'}});
    }
    // Let Storage handle range requests and playback; no video bytes pass
    // through the Netlify function's response size limit.
    const result = await eventDb().storage.from(videoBucket).createSignedUrl(videoPath(id, hash), 600);
    if (result.error || !result.data?.signedUrl) throw Error('Video unavailable');
    return new Response(null, { status: 307, headers: { ...headers, Location: result.data.signedUrl } });
  } catch {
    return new Response(null, { status: 503, headers });
  }
}
