import Link from '@/components/pending-link';
import { CommunityEmpty } from '@/components/community/editorial';
import { Pager } from '@/components/community/pager';
import { published } from '@/lib/community/data';
import { pageNumber, type Review } from '@/lib/community/content';
import { CommunityMedia } from '@/components/community/media';
import { ElamLogo } from '@/components/brand';

export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'Customer reviews',
  description: 'Customer notes from the ELAM table, shared with their permission.',
  alternates: { canonical: '/reviews' },
};
export default async function Reviews({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const query = await searchParams;
  const page = pageNumber(query.page);
  const { rows, more, failed } = await published<Review>('reviews', page);
  return (
    <section className="shell page-pad community-page">
      <header className="community-heading">
        <div>
          <p className="eyebrow">Notes from your table</p>
          <h1>Food brings <em>stories.</em></h1>
          <p className="community-deck">Our customers’ own words about what they’ve tried, shared with their permission.</p>
        </div>
        <figure className="community-brand" aria-hidden="true">
          <ElamLogo decorative />
        </figure>
      </header>
      {rows.length ? (
        <div className="community-reviews">
          {rows.map((review) => (
            <article className="community-review" key={review.id}>
              <div className="community-rating">{review.stars} out of 5</div>
              <blockquote>{review.body}</blockquote>
              <div className="community-review-byline">
                <strong>{review.display_name}</strong>
                <span>{review.product}</span>
              </div>
              {!!review.media?.length && (
                <div className="community-review-media" role="group" aria-label="Media shared with this review">
                  {review.media.map((media) => (
                    <figure key={media.id}>
                      <CommunityMedia media={media} />
                      <figcaption>{media.caption}</figcaption>
                    </figure>
                  ))}
                </div>
              )}
            </article>
          ))}
        </div>
      ) : (
        <CommunityEmpty type="reviews" failed={failed} older={page > 1} />
      )}
      <Pager page={page} more={more} href="/reviews" />
      <aside className="community-note">
        <div>
          <h2>Have an invitation?</h2>
          <p>Use your private link or invitation code to leave a review.</p>
        </div>
        <Link href="/reviews/write" className="button">
          Write a review
        </Link>
      </aside>
    </section>
  );
}
