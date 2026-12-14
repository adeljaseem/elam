import { listProducts } from '@/lib/storefront';
import { openProductKinds } from '@/lib/sales';
import { Collection } from '@/components/collection';
export const metadata = { title: 'Shop the pantry', alternates: { canonical: '/shop' } };
export default async function Shop() {
  const products = await listProducts();
  const openKinds = await openProductKinds(products);
  return (
    <div className="shell page-pad shop-page">
      <header className="page-intro">
        <p className="eyebrow">
          Good things from our kitchen
        </p>
        <h1>
          Find your <em>favourite.</em>
        </h1>
        <p>
          Meet the ELAM pantry, starting with our family’s pickles. Explore each variety for ingredients,
          available sizes and preparation details.
        </p>
      </header>
      <Collection products={products} openKinds={openKinds} />
    </div>
  );
}
