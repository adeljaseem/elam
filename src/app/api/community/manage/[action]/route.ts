import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { adminSession, eventDb } from '@/lib/supabase';
import { siteOrigin } from '@/lib/config';
import { failure, field, FormError, integer, limitedForm, reply, requireOrigin } from '@/lib/http';
import { galleryBucket, galleryRenditions } from '@/lib/community/photo';
import { uuidPattern } from '@/lib/community/content';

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
    const f = await limitedForm(req, action === 'photo' ? 5 * 1024 * 1024 + 32768 : 9000);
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
    let tab = 'gallery';
    let message: string;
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
      const ready = await rpc('elam_gallery_prepare', {
        p_id: id,
        p_hash: image.hash,
        p_caption: caption,
        p_alt: alt,
        p_w: image.width,
        p_h: image.height,
        p_consent: true,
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
      message = 'Photo saved as a gallery draft.';
    } else if (action === 'photo-edit') {
      await rpc('elam_gallery_edit', {
        p_op: uuid(f, 'operation'),
        p_id: uuid(f, 'id'),
        p_revision: integer(f, 'revision', 1, 2147483647),
        p_caption: required(f, 'caption', 320),
        p_alt: required(f, 'alt', 240),
        p_publish: f.get('publish') === 'on',
      });
      message = 'Photo details and visibility saved.';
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
      tab = section === 'gallery' ? 'gallery' : section === 'review' ? 'reviews' : 'invites';
      message = section === 'gallery' ? 'Gallery photo deleted.' : section === 'review' ? 'Review deleted.' : 'Invitation deleted. Existing reviews are unchanged.';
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
