import type { MetadataRoute } from 'next';
import { siteOrigin } from '@/lib/config';
import { listProducts } from '@/lib/storefront';
import { indexingEnabled } from '@/lib/indexing';
export const dynamic = 'force-dynamic';
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  if (!indexingEnabled()) return [];
  const root = siteOrigin();
  if (!root) return [];
  const items = await listProducts();
  return [
    '/',
    '/shop',
    '/story',
    '/gallery',
    '/reviews',
    '/delivery',
    '/faq',
    '/contact',
    ...['privacy', 'returns', 'terms', 'business'].map((v) => '/policies/' + v),
    ...items.map((p) => '/pickles/' + p.handle),
  ].map((path) => ({ url: root + path }));
}
