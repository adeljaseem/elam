import { CommunityEmpty } from '@/components/community/editorial';
import { Pager } from '@/components/community/pager';
import { published } from '@/lib/community/data';
import { pageNumber, type Photo } from '@/lib/community/content';
import { ElamLogo } from '@/components/brand';
import { CommunityMedia } from '@/components/community/media';

export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'Kitchen gallery',
  description: 'Photographs and videos from ELAM’s family kitchen and local markets in Kerala.',
  alternates: { canonical: '/gallery' },
};
export default async function Gallery({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const page = pageNumber((await searchParams).page);
  const { rows, more, failed } = await published<Photo>('gallery', page);
  return (
    <section className="shell page-pad community-page">
      <header className="community-heading">
        <div>
          <p className="eyebrow">Life at ELAM</p>
          <h1>The kitchen <em>album.</em></h1>
          <p className="community-deck">Little moments from our family kitchen, local markets and the food we share.</p>
        </div>
        <figure className="community-brand" aria-hidden="true">
          <ElamLogo decorative />
        </figure>
      </header>
      {rows.length ? (
        <div className="community-grid">
          {rows.map((media, i) => (
            <figure className="community-photo" key={media.id}>
              <CommunityMedia media={media} eager={i === 0} />
              <figcaption>{media.caption}</figcaption>
            </figure>
          ))}
        </div>
      ) : (
        <CommunityEmpty type="gallery" failed={failed} older={page > 1} />
      )}
      <Pager page={page} more={more} href="/gallery" />
    </section>
  );
}
