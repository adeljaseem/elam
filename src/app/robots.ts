import type { MetadataRoute } from 'next';
import { siteOrigin } from '@/lib/config';
import { indexingEnabled } from '@/lib/indexing';
export const dynamic = 'force-dynamic';
export default function robots(): MetadataRoute.Robots {
  if (!indexingEnabled()) return { rules: { userAgent: '*', disallow: '/' } };
  const origin = siteOrigin();
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: ['/admin', '/api/', '/cart', '/checkout', '/pay/', '/track/', '/reviews/write'],
    },
    ...(origin ? { sitemap: origin + '/sitemap.xml' } : {}),
  };
}
