import { CommunityEmpty } from '@/components/community/editorial';
import { Pager } from '@/components/community/pager';
import { published } from '@/lib/community/data';
import { pageNumber, type Photo } from '@/lib/community/content';
import { ElamLogo } from '@/components/brand';
import { LoadingImage } from '@/components/loading-image';

export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'Kitchen gallery',
  description: 'Photographs from ELAM’s family kitchen and local markets in Kerala.',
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
          {rows.map((photo, i) => {
            const url = '/api/community/photo/' + photo.id;
            const thumbWidth = Math.max(
              1,
              Math.round(photo.width * Math.min(1, 600 / Math.max(photo.width, photo.height))),
            );
            return (
              <figure className="community-photo" key={photo.id}>
                <LoadingImage
                  frameStyle={{ maxWidth: 'none' }}
                  src={url + '?size=small'}
                  srcSet={
                    thumbWidth < photo.width
                      ? url + '?size=small ' + thumbWidth + 'w, ' + url + ' ' + photo.width + 'w'
                      : undefined
                  }
                  sizes="(max-width: 600px) 94vw, (max-width: 860px) 47vw, 390px"
                  alt={photo.alt}
                  width={photo.width}
                  height={photo.height}
                  loading={i === 0 ? 'eager' : 'lazy'}
                  decoding="async"
                />
                <figcaption>{photo.caption}</figcaption>
              </figure>
            );
          })}
        </div>
      ) : (
        <CommunityEmpty type="gallery" failed={failed} older={page > 1} />
      )}
      <Pager page={page} more={more} href="/gallery" />
    </section>
  );
}
