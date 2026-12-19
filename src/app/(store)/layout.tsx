import { Header, Footer } from '@/components/site-shell';
import { business } from '@/lib/business';
import { readBag } from '@/lib/commerce';
import '../heritage.css';
export const dynamic = 'force-dynamic';
export default async function ShopLayout({ children }: { children: React.ReactNode }) {
  const [bag, settings] = await Promise.all([readBag().catch(() => null), business().catch(() => null)]);
  return (
    <div className="storefront">
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <Header count={bag?.totalQuantity ?? 0} />
      <main id="main-content" tabIndex={-1}>
        {children}
      </main>
      <Footer instagram={settings?.instagram || ''} credit={settings?.footerCredit ?? 'ELAM by Jannath'} />
    </div>
  );
}
