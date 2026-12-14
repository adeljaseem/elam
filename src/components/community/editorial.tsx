import { LoadingImage } from '@/components/loading-image';
import Link from '@/components/pending-link';

export function CommunityHeading({ kind }: { kind: 'gallery' | 'reviews' }) {
  const gallery = kind === 'gallery';
  return (
    <header className="community-heading">
      <div>
        <p className="eyebrow">
          <span className="hairline" />
          {gallery ? 'Gallery' : 'Customer reviews'}
        </p>
        <h1>
          {gallery ? (
            <>
              The kitchen <em>album.</em>
            </>
          ) : (
            <>
              Around the <em>table.</em>
            </>
          )}
        </h1>
        <p className="community-deck">
          {gallery
            ? 'From our family kitchen in Kerala to the tables where we sell our pickles.'
            : 'Our customers’ own words about the pickles they’ve tried, shared with their permission.'}
        </p>
      </div>
      <figure className={'community-print ' + kind}>
        <LoadingImage compact src={gallery ? '/art/mango.svg' : '/art/lemon.svg'} alt="" width="320" height="240" />
        <figcaption>{gallery ? 'Mango' : 'Lemon'} · Ingredient illustration</figcaption>
      </figure>
    </header>
  );
}
export function CommunityEmpty({
  type,
  failed,
  older,
}: {
  type: 'gallery' | 'reviews';
  failed: boolean;
  older: boolean;
}) {
  const gallery = type === 'gallery';
  return (
    <div className="community-empty">
      <h2>
        {failed
          ? 'Please check back shortly.'
          : older
            ? 'You’ve reached the last page.'
            : gallery
              ? 'Our first photographs are still to come.'
              : 'The first customer note is still to come.'}
      </h2>
      <p>
        {failed
          ? 'We couldn’t load this page’s entries. You can try again or explore the rest of the pantry.'
          : older
            ? 'Return to the first page for the latest additions.'
            : gallery
              ? 'In the meantime, meet the family behind the pickles.'
              : 'Reviews appear here after the customer gives permission and the family checks the submission.'}
      </p>
      <Link className="button outline" href={failed || older ? '/' + type : gallery ? '/story' : '/shop'}>
        {failed
          ? 'Reload entries'
          : older
            ? 'First page'
            : gallery
              ? 'Read our story'
              : 'Explore the pickles'}
      </Link>
    </div>
  );
}
