import { listProducts } from '@/lib/storefront';
import { openProductKinds } from '@/lib/sales';
import { Collection } from '@/components/collection';
import { EditorialPhoto } from '@/components/editorial-photo';
export const metadata = { title: 'Shop the pantry', alternates: { canonical: '/shop' } };
export default async function Shop() {
  const products = await listProducts();
  const openKinds = await openProductKinds(products);
  return (
    <div className="shell page-pad shop-page">
      <header className="page-intro heritage-shop-intro">
        <div>
        <p className="eyebrow">
          Good things from our kitchen
        </p>
        <h1>
          Find your <em>favourite.</em>
        </h1>
        <p>
          Explore our family’s pickles, available sizes, ingredients and preparation details.
        </p>
        </div>
        <figure className="heritage-shop-image">
          <EditorialPhoto photo="pantry" sizes="(max-width: 840px) 94vw, 40vw" />
          <figcaption>Traditional preparations · Editorial imagery</figcaption>
        </figure>
      </header>
      <Collection products={products} openKinds={openKinds} />
    </div>
  );
}
