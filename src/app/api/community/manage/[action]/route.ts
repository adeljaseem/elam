import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { adminSession, eventDb } from '@/lib/supabase';
import { siteOrigin } from '@/lib/config';
import { failure, field, FormError, integer, limitedForm, reply, requireOrigin } from '@/lib/http';
import { galleryBucket, galleryRenditions } from '@/lib/community/photo';
import { videoBucket, videoPath, validateVideo } from '@/lib/community/video';
import { videoPosterPath, renderVideoPoster } from '@/lib/community/video-poster';
import { videoAudioMode, videoLimit, videoPosterLimit, uuidPattern } from '@/lib/community/content';

const destination = '/admin/community';
const required = (f: FormData, key: string, max: number, min = 1) => {
  const value = field(f, key, max);
  if (value.length < min) throw new FormError(`Check the ${key} field.`);
  return value;
};
function uuid(f: FormData, key: string) {
  const id = field(f, key, 36);
  if (!uuidPattern.test(id)) throw new FormError('Refresh this form and try again.');
  return id;
}

export async function POST(req: Request, { params }: { params: Promise<{ action: string }> }) {
  try {
    requireOrigin(req);
    const session = await adminSession();
    if (!session) throw new FormError('Sign in with an authorised administrator account.', 403);
    const { action } = await params;
    const f = await limitedForm(req, action === 'photo' ? 5 * 1024 * 1024 + 32768 :
      ['video-complete', 'video-poster'].includes(action) ? videoPosterLimit + 32768 : 9000);
    const audioMode = ['video-prepare', 'video-complete'].includes(action)
      ? (() => {
          try { return videoAudioMode(f.get('videoAudio')); }
          catch { throw new FormError('Select whether to keep or mute the video audio.'); }
        })()
      : 'keep';
    const db = session.db;
    const rpc = async (name: string, args: Record<string, unknown>) => {
      const result = await db.rpc(name, args);
      if (result.error)
        throw new FormError(
          'This change could not be confirmed. Refresh the latest entry before retrying.',
          409,
        );
      return result.data;
    };
    const reviewId = f.has('reviewId') ? uuid(f, 'reviewId') : null;
    let tab = reviewId ? 'reviews' : 'gallery';
    let message: string;
    const savePoster = async (id: string, hash: string) => {
      const poster = f.get('poster');
      if (!(poster instanceof File)) throw new FormError('The video cover is missing. Reload the admin page and retry.');
      const image = await renderVideoPoster(poster).catch(() => {
        throw new FormError('The video cover is invalid. Select the video again.');
      });
      const bucket = eventDb().storage.from(galleryBucket);
      const path = videoPosterPath(id, hash);
      const stored = await bucket.upload(path, image, {upsert: false, cacheControl: '0', contentType: 'image/webp'});
      // A lost response or concurrent retry may already have stored this cover.
      if (stored.error && !(await bucket.exists(path)).data)
        throw new FormError('The video cover could not be saved. Retry the same video.', 503);
    };
    if (action === 'photo') {
      const file = f.get('photo');
      const caption = required(f, 'caption', 320),
        alt = required(f, 'alt', 240),
        id = uuid(f, 'operation');
      if (!(file instanceof File) || f.get('consent') !== 'on')
        throw new FormError('Choose a real photograph and confirm permission to publish it.');
      const image = await galleryRenditions(file).catch(() => {
        throw new FormError('Choose a valid still JPEG, PNG or WebP up to 5 MiB and 36 megapixels.');
      });
      const ready = await rpc('elam_community_media_prepare', {
        p_id: id,
        p_hash: image.hash,
        p_caption: caption,
        p_alt: alt,
        p_w: image.width,
        p_h: image.height,
        p_consent: true,
        p_kind: 'photo',
        p_review: reviewId,
      });
      if (!ready) {
        const bucket = eventDb().storage.from(galleryBucket);
        for (const size of ['small', 'large'] as const) {
          const write = await bucket.upload(`${id}/${image.hash}/${size}.webp`, image[size], {
            upsert: true,
            cacheControl: '0',
            contentType: 'image/webp',
          });
          if (write.error)
            throw new FormError(
              'The upload was interrupted. Retry the same photo from this form to finish its draft.',
              503,
            );
        }
        await rpc('elam_gallery_complete', { p_id: id, p_hash: image.hash });
      }
      message = reviewId ? 'Photo attached as a review draft.' : 'Photo saved as a gallery draft.';
    } else if (action === 'video-prepare') {
      const id = uuid(f, 'operation'), hash = required(f, 'hash', 64);
      if (!/^[a-f0-9]{64}$/.test(hash) || f.get('consent') !== 'on')
        throw new FormError('Choose an MP4 and confirm permission to publish it.');
      integer(f, 'bytes', 100, videoLimit);
      const ready = await rpc('elam_community_media_prepare', {
        p_id: id, p_hash: hash, p_caption: required(f, 'caption', 320),
        p_alt: required(f, 'alt', 240),
        p_w: f.has('width') ? integer(f, 'width', 1, 1280) : 1,
        p_h: f.has('height') ? integer(f, 'height', 1, 1280) : 1,
        p_consent: true, p_kind: 'video', p_review: reviewId,
      });
      const headers = { 'Cache-Control': 'private, no-store' };
      if (ready) return NextResponse.json({ ok: true, ready: true }, { headers });
      const bucket = eventDb().storage.from(videoBucket);
      const path = videoPath(id, hash);
      const existing = await bucket.exists(path);
      if (existing.data) return NextResponse.json({ ok: true, ready: false, uploadUrl: null }, { headers });
      const signed = await bucket.createSignedUploadUrl(path, { upsert: false });
      if (signed.error || !signed.data) throw new FormError('Video upload is unavailable. Try again.', 503);
      return NextResponse.json({ ok: true, ready: false, uploadUrl: signed.data.signedUrl }, { headers });
    } else if (action === 'video-complete') {
      const id = uuid(f, 'operation'), hash = required(f, 'hash', 64);
      if (!/^[a-f0-9]{64}$/.test(hash)) throw new FormError('Retry the original video.');
      const entry = await db.from('elam_gallery').select('id,content_hash,created_by,review_id,ready')
        .eq('id', id).eq('media_kind', 'video').is('deleted_at', null).maybeSingle();
      if (entry.error || !entry.data || entry.data.created_by !== session.user.id ||
          entry.data.content_hash !== hash || entry.data.review_id !== reviewId)
        throw new FormError('This video draft is unavailable. Refresh and select the original file.', 409);
      if (!entry.data.ready) {
        const service = eventDb(), bucket = service.storage.from(videoBucket);
        const path = videoPath(id, hash);
        const transfer = await bucket.download(path);
        if (transfer.error || !transfer.data)
          throw new FormError('The transfer is incomplete. Retry the same original video.', 503);
        if (transfer.data.size > videoLimit) throw new FormError('Use a video up to 30 MiB.');
        let details: ReturnType<typeof validateVideo>;
        try { details = validateVideo(Buffer.from(await transfer.data.arrayBuffer()), hash); }
        catch { throw new FormError('This is not the original valid MP4 video. Remove the incomplete draft and upload a valid MP4.'); }
        if (audioMode === 'mute' && details.audio)
          throw new FormError('This upload still contains audio. Delete the incomplete draft and upload again with Muted selected.');
        await savePoster(id, hash);
        const complete = await service.rpc('elam_community_video_complete', { p_id: id, p_hash: hash, p_actor: session.user.id });
        if (complete.error) throw new FormError('Video could not be confirmed. Refresh the draft and retry.', 409);
      }
      message = reviewId ? 'Video attached as a review draft.' : 'Video saved as a gallery draft.';
    } else if (action === 'video-poster') {
      // Backfill an existing ready video without replacing its bytes or
      // changing publication, captions, review attachment or revision.
      const id = uuid(f, 'operation');
      const entry = await db.from('elam_gallery').select('content_hash')
        .eq('id', id).eq('media_kind', 'video').eq('ready', true).is('deleted_at', null).maybeSingle();
      const hash = entry.data?.content_hash;
      if (entry.error || !hash || !/^[a-f0-9]{64}$/.test(hash))
        throw new FormError('This video is unavailable.', 404);
      await savePoster(id, hash);
      return NextResponse.json({ok: true, message: 'Video cover saved.'}, {headers: {'Cache-Control': 'private, no-store'}});
    } else if (action === 'photo-edit') {
      await rpc('elam_gallery_edit', {
        p_op: uuid(f, 'operation'),
        p_id: uuid(f, 'id'),
        p_revision: integer(f, 'revision', 1, 2147483647),
        p_caption: required(f, 'caption', 320),
        p_alt: required(f, 'alt', 240),
        p_publish: f.get('publish') === 'on',
      });
      message = 'Media details and visibility saved.';
    } else if (['delete-photo', 'delete-review', 'delete-invite'].includes(action)) {
      if (f.get('confirmed') !== 'on')
        throw new FormError('Confirm deletion before removing this entry.');
      const section = action === 'delete-photo' ? 'gallery' : action === 'delete-review' ? 'review' : 'invite';
      await rpc('elam_community_delete', {
        p_op: uuid(f, 'operation'),
        p_section: section,
        p_id: uuid(f, 'id'),
        p_revision: section === 'invite' ? null : integer(f, 'revision', 1, 2147483647),
      });
      tab = section === 'gallery' ? (reviewId ? 'reviews' : 'gallery') : section === 'review' ? 'reviews' : 'invites';
      message = section === 'gallery' ? 'Media deleted.' : section === 'review' ? 'Review deleted.' : 'Invitation deleted. Existing reviews are unchanged.';
    } else if (action === 'invite') {
      const origin = siteOrigin();
      if (!origin) throw new FormError('Set the shop website address before creating invitations.', 503);
      const token = randomBytes(32).toString('base64url');
      await rpc('elam_review_invite', {
        p_id: randomUUID(),
        p_product: required(f, 'product', 140),
        p_digest: createHash('sha256').update(token).digest('hex'),
      });
      const link = `${origin}/reviews/write#${token}`;
      const responseHeaders = { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' };
      if (!req.headers.get('accept')?.includes('application/json'))
        return new Response('Private review invitation (valid for 14 days)\n\n' + link, {
          headers: { ...responseHeaders, 'Content-Type': 'text/plain; charset=utf-8' },
        });
      return NextResponse.json({ ok: true, link }, { headers: responseHeaders });
    } else if (action === 'revoke') {
      await rpc('elam_review_revoke', { p_id: uuid(f, 'id') });
      tab = 'invites';
      message = 'Invitation withdrawn.';
    } else if (action === 'record') {
      if (f.get('consent') !== 'on') throw new FormError('Confirm that you have the customer’s permission.');
      const date = required(f, 'consentDate', 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date))
        throw new FormError('Choose the date of the customer’s consent.');
      await rpc('elam_record_review', {
        p_op: uuid(f, 'operation'),
        p_name: required(f, 'name', 80),
        p_product: required(f, 'product', 140),
        p_stars: integer(f, 'stars', 1, 5),
        p_body: required(f, 'body', 1200, 10),
        p_consent_date: date,
        p_evidence: required(f, 'evidence', 400),
        p_consent: true,
      });
      tab = 'reviews';
      message = 'Customer review recorded for moderation.';
    } else if (action === 'moderate') {
      const state = field(f, 'state', 12);
      if (!['pending', 'published', 'hidden'].includes(state)) throw new FormError('Choose a review status.');
      await rpc('elam_moderate_review', {
        p_op: uuid(f, 'operation'),
        p_id: uuid(f, 'id'),
        p_revision: integer(f, 'revision', 1, 2147483647),
        p_state: state,
      });
      tab = 'reviews';
      message = 'Review visibility saved.';
    } else throw new FormError('Unknown community action.', 404);
    revalidatePath('/gallery');
    revalidatePath('/reviews');
    revalidatePath(destination);
    return reply(req, { next: destination + '?tab=' + tab, message }, 200, destination);
  } catch (error) {
    return failure(req, error, destination);
  }
}
