import Link from '@/components/pending-link';
import { ReviewForm } from '@/components/community/review-form';
export const metadata = {
  title: 'Write a review',
  referrer: 'no-referrer' as const,
  robots: { index: false, follow: false },
};
export default async function WriteReview({ searchParams }: { searchParams: Promise<{ notice?: string }> }) {
  const { notice } = await searchParams;
  return (
    <section className="shell page-pad community-form-page">
      <Link className="text-link" href="/reviews">
        Customer reviews
      </Link>
      <h1>
        Your table <em>note.</em>
      </h1>
      <p>
        Tell us about the pickle you tried. Your invitation identifies the product. Choose a display name you
        are comfortable sharing and leave private contact or order details out of your review.
      </p>
      {notice && (
        <p className="feedback problem" role="alert">
          {notice}
        </p>
      )}
      <ReviewForm />
    </section>
  );
}
