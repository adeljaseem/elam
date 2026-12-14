import Link from '@/components/pending-link';
import { ElamLogo } from '@/components/brand';
export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'Pantry administration',
  robots: { index: false, follow: false, archive: false },
};
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="admin-surface">
      <a className="skip-link" href="#admin-main">
        Skip to management
      </a>
      <header className="admin-mast">
        <div className="shell">
          <Link href="/admin" aria-label="ELAM administration">
            <ElamLogo className="brand-logo" title="ELAM" />
          </Link>
          <span>Pantry administration</span>
        </div>
      </header>
      <main id="admin-main" className="shell admin-main">
        {children}
      </main>
    </div>
  );
}
