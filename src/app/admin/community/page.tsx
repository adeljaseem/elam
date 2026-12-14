import { LoadingImage } from '@/components/loading-image';
import Link from '@/components/pending-link';
import { ChangeId, Field, AdminTop, needAdmin } from '@/components/admin-tools';
import { ActionForm, Submit } from '@/components/action-form';
import { InviteIssuer } from '@/components/community/invite-issuer';
import { Pager } from '@/components/community/pager';
import {
  pageNumber,
  pageSize,
  type AdminPhoto,
  type AdminReview,
  type Invite,
} from '@/lib/community/content';

const manage = '/api/community/manage/';
function DeleteEntry({ section, id, revision }: {
  section: 'photo' | 'review' | 'invite'; id: string; revision?: number;
}) {
  const label = section === 'photo' ? 'gallery photo' : section === 'invite' ? 'invitation' : 'review';
  return (
    <details>
      <summary>Delete {label}</summary>
      <p className="help">
        This removes the {label} from the website and this list. Private audit records are retained.
        {section === 'invite' && ' Its link will stop accepting reviews; an existing review stays unchanged.'}
      </p>
      <ActionForm action={manage + 'delete-' + section} className="stack">
        <ChangeId />
        <input type="hidden" name="id" value={id} />
        {revision !== undefined && <input type="hidden" name="revision" value={revision} />}
        <label className="community-check">
          <input type="checkbox" name="confirmed" required />
          <span>Delete this {label}.</span>
        </label>
        <Submit className="button outline">Delete {label}</Submit>
      </ActionForm>
    </details>
  );
}
function PhotoUpload({ draft }: { draft?: AdminPhoto }) {
  return (
    <ActionForm action={manage + 'photo'} multipart photoField="photo" photoHash={draft?.content_hash} className="stack">
      {draft ? <input type="hidden" name="operation" value={draft.id} /> : <ChangeId />}
      <label className="field">
        Kitchen, market or product photograph
        <input type="file" required name="photo" accept="image/jpeg,image/png,image/webp" />
      </label>
      <p className="help">
        Choose a real JPEG, PNG or WebP photograph up to 30 MiB and 60 megapixels. Large photos are
        automatically compressed before upload. The gallery removes camera metadata and prepares phone and desktop sizes.
      </p>
      <Field name="caption" label="Caption shown below the photo" value={draft?.caption} required max={320} />
      <Field name="alt" label="Image description for screen readers" value={draft?.alt} required max={240} />
      <label className="community-check">
        <input type="checkbox" name="consent" required />
        <span>
          This is an actual photograph, and ELAM has permission to publish it and any identifiable people in
          it.
        </span>
      </label>
      <Submit busyText="Uploading…">{draft ? 'Finish this transfer' : 'Upload as draft'}</Submit>
    </ActionForm>
  );
}
function ManualReview() {
  return (
    <details className="admin-card">
      <summary>Record a review shared directly with ELAM</summary>
      <p>
        Use the customer’s words and rating exactly as supplied. Record where they agreed to publication. Keep
        private contact details out of the public fields.
      </p>
      <ActionForm action={manage + 'record'} className="stack">
        <ChangeId />
        <div className="fields">
          <Field name="name" label="Customer’s chosen display name" max={80} required />
          <Field name="product" label="Product the customer tried" max={140} required />
          <label className="field">
            Rating supplied by the customer
            <select name="stars" required defaultValue="">
              <option value="" disabled>
                Choose rating
              </option>
              {[1, 2, 3, 4, 5].map((n) => (
                <option value={n} key={n}>
                  {n} / 5
                </option>
              ))}
            </select>
          </label>
          <Field name="consentDate" label="Date permission was given" type="date" required />
          <Field name="body" label="Customer’s exact review" area wide max={1200} required />
          <Field name="evidence" label="Private consent reference" max={400} required wide />
        </div>
        <label className="community-check">
          <input type="checkbox" name="consent" required />
          <span>The customer agreed to publish these words, name, product and rating.</span>
        </label>
        <Submit>Save for moderation</Submit>
      </ActionForm>
    </details>
  );
}

export default async function AdminCommunity({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; page?: string; notice?: string }>;
}) {
  const { user, db } = await needAdmin();
  const query = await searchParams,
    page = pageNumber(query.page);
  const tab = query.tab === 'reviews' || query.tab === 'invites' ? query.tab : 'gallery';
  const begin = (page - 1) * pageSize;
  const listing =
    tab === 'gallery'
      ? db
          .from('elam_gallery')
          .select('id,caption,alt,width,height,ready,published,revision,content_hash')
          .is('deleted_at', null)
          .order('created_at', { ascending: false })
      : tab === 'reviews'
        ? db
            .from('elam_reviews')
            .select('id,display_name,product,body,stars,origin,consented_on,consent_evidence,state,revision')
            .is('deleted_at', null)
            .order('submitted_at', { ascending: false })
        : db
            .from('elam_review_invites')
            .select('id,product,created_at,expires_at,used_at,revoked_at')
            .is('deleted_at', null)
            .order('created_at', { ascending: false });
  const { data, error } = await listing.order('id', { ascending: false }).range(begin, begin + pageSize);
  const rows = (data || []).slice(0, pageSize);
  return (
    <>
      <AdminTop title="Community" tab="community" email={user.email} />
      <nav className="community-tabs" aria-label="Community sections">
        {[
          ['gallery', 'Gallery photos'],
          ['reviews', 'Review moderation'],
          ['invites', 'Invitations'],
        ].map(([key, label]) => (
          <Link
            key={key}
            href={'/admin/community?tab=' + key}
            aria-current={key === tab ? 'page' : undefined}
          >
            {label}
          </Link>
        ))}
      </nav>
      {query.notice && (
        <p role="status" className="feedback">
          {query.notice}
        </p>
      )}
      {error ? (
        <section className="admin-card">
          <h2>Content is temporarily unavailable.</h2>
          <p>Check the Supabase connection and community migration, then reload this page.</p>
        </section>
      ) : (
        <>
          {tab === 'gallery' && (
            <>
              <details className="admin-card" open={!rows.length && page === 1}>
                <summary>Add a gallery photograph</summary>
                <PhotoUpload />
              </details>
              <section className="admin-card">
                <h2>Gallery photographs</h2>
                {!rows.length && <p>No photographs on this page.</p>}
                {(rows as AdminPhoto[]).map((photo) => (
                  <article className="community-entry" key={photo.id}>
                    <p className="meta">
                      {photo.published ? 'Published' : photo.ready ? 'Draft' : 'Transfer incomplete'}
                    </p>
                    {photo.ready ? (
                      <>
                        <LoadingImage
                          src={'/api/community/photo/' + photo.id + '?preview=1&size=small'}
                          loading="lazy"
                          width={photo.width}
                          height={photo.height}
                          alt={photo.alt}
                        />
                        <ActionForm key={photo.revision} action={manage + 'photo-edit'} className="stack">
                          <ChangeId />
                          <input type="hidden" name="id" value={photo.id} />
                          <input type="hidden" name="revision" value={photo.revision} />
                          <Field name="caption" label="Caption" required max={320} value={photo.caption} />
                          <Field name="alt" label="Image description" required max={240} value={photo.alt} />
                          <label className="community-check">
                            <input type="checkbox" name="publish" defaultChecked={photo.published} />
                            <span>Show this photo in the public gallery</span>
                          </label>
                          <Submit>Save photo</Submit>
                        </ActionForm>
                      </>
                    ) : (
                      <details>
                        <summary>Resume the original upload</summary>
                        <p>The original uploader can select the same file in the original browser to finish this draft.</p>
                        <PhotoUpload draft={photo} />
                      </details>
                    )}
                    <DeleteEntry section="photo" id={photo.id} revision={photo.revision} />
                  </article>
                ))}
              </section>
            </>
          )}
          {tab === 'reviews' && (
            <>
              <ManualReview />
              <section className="admin-card">
                <h2>Customer reviews</h2>
                {!rows.length && <p>No submissions on this page.</p>}
                {(rows as AdminReview[]).map((review) => (
                  <article className="community-entry" key={review.id}>
                    <p className="meta">
                      {review.state} · {review.stars}/5
                    </p>
                    <h3>
                      {review.display_name} · {review.product}
                    </h3>
                    <blockquote>{review.body}</blockquote>
                    <p className="help">
                      Consent recorded {review.consented_on} ·{' '}
                      {review.origin === 'recorded' ? 'Recorded by staff' : 'Private invitation'}.{' '}
                      {review.consent_evidence}
                    </p>
                    <ActionForm key={review.revision} action={manage + 'moderate'} className="stack">
                      <ChangeId />
                      <input type="hidden" name="id" value={review.id} />
                      <input type="hidden" name="revision" value={review.revision} />
                      <label className="field">
                        Visibility
                        <select name="state" defaultValue={review.state}>
                          <option value="pending">Pending review</option>
                          <option value="published">Published</option>
                          <option value="hidden">Hidden</option>
                        </select>
                      </label>
                      <Submit>Save visibility</Submit>
                    </ActionForm>
                    <DeleteEntry section="review" id={review.id} revision={review.revision} />
                  </article>
                ))}
              </section>
            </>
          )}
          {tab === 'invites' && (
            <>
              <section className="admin-card">
                <h2>Invite a customer</h2>
                <p>
                  Create a private link for someone who tried an ELAM product. Copy it and send it yourself.
                  Each link accepts one review within 14 days.
                </p>
                <InviteIssuer />
              </section>
              <section className="admin-card">
                <h2>Invitations</h2>
                {!rows.length && <p>No invitations on this page.</p>}
                {(rows as Invite[]).map((invite) => {
                  const live =
                    !invite.used_at && !invite.revoked_at && Date.parse(invite.expires_at) > Date.now();
                  return (
                    <article className="community-entry" key={invite.id}>
                      <strong>{invite.product}</strong>
                      <p className="help">
                        {invite.used_at
                          ? 'Used'
                          : invite.revoked_at
                            ? 'Withdrawn'
                            : live
                              ? 'Active'
                              : 'Expired'}{' '}
                        · Expires{' '}
                        {new Intl.DateTimeFormat('en-IN', {
                          dateStyle: 'medium',
                          timeZone: 'Asia/Kolkata',
                        }).format(new Date(invite.expires_at))}
                      </p>
                      {live && (
                        <ActionForm action={manage + 'revoke'}>
                          <input type="hidden" name="id" value={invite.id} />
                          <Submit className="button outline">Withdraw invitation</Submit>
                        </ActionForm>
                      )}
                      <DeleteEntry section="invite" id={invite.id} />
                    </article>
                  );
                })}
              </section>
            </>
          )}
          <Pager
            page={page}
            more={(data?.length || 0) > pageSize && page < 10000}
            href={'/admin/community?tab=' + tab}
          />
        </>
      )}
    </>
  );
}
