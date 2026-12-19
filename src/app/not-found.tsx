import Link from '@/components/pending-link';
import { ElamLogo } from '@/components/brand';
export default function Missing() {
  return (
    <main className="narrow page-pad not-found">
      <ElamLogo className="lost-pod" decorative />
      <p className="eyebrow">ELAM · 404</p>
      <h1>This page is off the shelf.</h1>
      <p>The link may have changed or the variety is no longer listed.</p>
      <Link className="button" href="/shop">
        Explore the collection
      </Link>
    </main>
  );
}
