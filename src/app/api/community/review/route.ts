import { failure, field, FormError, integer, limitedForm, requireOrigin } from '@/lib/http';
import { publicDb } from '@/lib/supabase';
import { tokenPattern } from '@/lib/community/content';

export async function POST(req: Request) {
  try {
    requireOrigin(req);
    const form = await limitedForm(req, 7000);
    const token = field(form, 'invitation', 43);
    const name = field(form, 'name', 80);
    const body = field(form, 'body', 1200);
    const stars = integer(form, 'stars', 1, 5);
    if (!tokenPattern.test(token))
      throw new FormError('Open your private invitation link or enter its full code.', 400);
    if (!name || body.length < 10 || form.get('consent') !== 'on')
      throw new FormError(
        'Enter a display name, write at least 10 characters and confirm permission to publish.',
      );
    const db = publicDb();
    if (!db) throw new FormError('The review inbox is temporarily unavailable. Please try again later.', 503);
    const saved = await db.rpc('elam_submit_review', {
      p_token: token,
      p_name: name,
      p_body: body,
      p_stars: stars,
      p_consent: true,
    });
    if (saved.error)
      throw new FormError(
        'We could not confirm receipt. Please try your invitation again or contact ELAM.',
        503,
      );
    if (saved.data !== true)
      throw new FormError(
        'This invitation has been used, withdrawn or expired. Contact ELAM if you need a new one.',
        409,
      );
    const message = 'Your review was received. The family will read it before publication.';
    const headers = { 'Cache-Control': 'private, no-store' };
    return req.headers.get('accept')?.includes('application/json')
      ? Response.json({ ok: true, message }, { headers })
      : new Response(message, { headers: { ...headers, 'Content-Type': 'text/plain; charset=utf-8' } });
  } catch (error) {
    return failure(req, error, '/reviews/write');
  }
}
