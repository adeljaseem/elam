import { notFound } from 'next/navigation';
import Link from '@/components/pending-link';
import { siteOrigin } from '@/lib/config';
import { getProduct } from '@/lib/storefront';
import { orderingOpen } from '@/lib/sales';
import { groupLabel } from '@/lib/catalog';
import { ProductArt } from '@/components/product-card';
import { Gallery } from '@/components/gallery';
import { Purchase } from '@/components/purchase';
import type { Metadata } from 'next';
type Props = { params: Promise<{ handle: string }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const p = await getProduct((await params).handle);
  if (!p) return { title: 'Variety not found' };
  return {
    title: p.name,
    description: p.description || p.name + ' from our family kitchen in Kerala.',
    alternates: { canonical: '/pickles/' + p.handle },
    openGraph: { title: p.name, images: [p.image || { url: '/icons/icon-512.png', alt: 'ELAM brand mark' }] },
  };
}
export default async function Detail({ params }: Props) {
  const handle = (await params).handle;
  const [p, open] = await Promise.all([getProduct(handle), orderingOpen()]);
  if (!p) notFound();
  const origin = siteOrigin();
  const structured =
    !p.community && p.image && origin
      ? {
          '@context': 'https://schema.org',
          '@type': 'Product',
          name: p.name,
          description: p.description,
          image: p.photos.length ? p.photos.map((i) => i.url) : [p.image.url],
          brand: { '@type': 'Brand', name: 'ELAM' },
          url: origin + '/pickles/' + p.handle,
          ...(open
            ? {
                offers: p.variants.map((v) => ({
                  '@type': 'Offer',
                  name: v.pack,
                  price: v.price,
                  priceCurrency: 'INR',
                  url: origin + '/pickles/' + p.handle,
                  availability: 'https://schema.org/' + (v.available ? 'InStock' : 'OutOfStock'),
                })),
              }
            : {}),
        }
      : null;
  return (
    <article className="shell page-pad">
      {structured && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(structured).replace(/</g, '\\u003c') }}
        />
      )}
      <nav aria-label="Breadcrumb" className="crumb">
        <Link href="/shop">Pantry</Link>
        <span>/</span>
        {p.name}
      </nav>
      <div className="detail-grid">
        {p.photos.length ? <Gallery photos={p.photos} /> : <ProductArt p={p} large />}
        <div className="detail-copy">
          <p className="eyebrow">{groupLabel(p)}</p>
          <h1>{p.name}</h1>
          {p.description && <p className="lede">{p.description}</p>}
          <Purchase p={p} open={open} />
          <div className="heritage-product-help">
            <span>From our family kitchen in Kodur, Kerala.</span>
            <Link href="/delivery">Delivery &amp; postal PIN information <span aria-hidden="true">↗</span></Link>
          </div>
        </div>
      </div>
      <section className="details-info">
        <div>
          <p className="eyebrow">About this jar</p>
          <h2>Inside the jar.</h2>
        </div>
        <div>
          {([p.ingredients, p.allergens, p.storage, p.storageAfter, p.shelfLife, p.dietary, p.species, p.leadTime, p.labelDetails].some(Boolean)) ? <dl className="facts">{([
            ['Ingredients', p.ingredients], ['Allergens', p.allergens], ['Storage', p.storage],
            ['After opening', p.storageAfter], ['Shelf life', p.shelfLife], ['Dietary information', p.dietary],
            ['Fish or meat variety', p.species], ['Preparation time', p.leadTime], ['Label information', p.labelDetails],
          ] as const).filter(([, value]) => value?.trim()).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl> : <p>Full jar details will appear when this variety is ready.</p>}
          <Link className="text-link" href="/contact">
            Ask about this variety
          </Link>
        </div>
      </section>
    </article>
  );
}
