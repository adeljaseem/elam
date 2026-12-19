import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import { siteOrigin } from '@/lib/config';
import { indexingEnabled } from '@/lib/indexing';
import './globals.css';
import './pantry.css';
import './orders.css';
import '@/components/community/style.css';
import './brand-theme.css';
import './home.css';
import './playful.css';
import './feedback.css';
import './production.css';
import './olive-theme.css';
import { MotionObserver } from '@/components/motion';
import { NavigationFeedbackProvider } from '@/components/navigation-feedback';
const body = localFont({
  src: './fonts/DMSans-Variable.woff2',
  display: 'swap',
  variable: '--body',
  weight: '100 1000',
});
const display = localFont({
  src: './fonts/Fredoka-Variable.woff2',
  weight: '300 700',
  display: 'swap',
  variable: '--display',
});
const editorial = localFont({
  src: [
    { path: './fonts/Fraunces-Regular.ttf', weight: '400', style: 'normal' },
    { path: './fonts/Fraunces-Italic.ttf', weight: '400', style: 'italic' },
  ],
  display: 'swap',
  variable: '--editorial',
});
const origin = siteOrigin();
export const metadata: Metadata = {
  ...(!indexingEnabled() ? { robots: { index: false, follow: false } } : {}),
  ...(origin
    ? {
        metadataBase: new URL(origin),
        openGraph: {
          type: 'website',
          siteName: 'ELAM',
          images: [
            {
              url: '/brand/elam-social-heritage.png',
              width: 1200,
              height: 630,
              alt: 'ELAM Malayalam logo with a cardamom motif. Kodur, Malappuram, Kerala.',
            },
          ],
        },
      }
    : {}),
  title: { default: 'ELAM — Good things from our kitchen', template: '%s · ELAM' },
  description:
    'Good food from our family kitchen in Kodur, Malappuram, Kerala. Explore the ELAM pantry, meet our family and find your next favourite.',
  manifest: '/icons/site.webmanifest',
  icons: {
    icon: [
      { url: '/icons/favicon.ico' },
      { url: '/icons/icon-32.png', type: 'image/png', sizes: '32x32' },
      { url: '/icons/icon-192.png', type: 'image/png', sizes: '192x192' },
    ],
    apple: '/icons/apple-touch-icon.png',
  },
};
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#1B4D2E',
};
export default function Root({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-IN" data-scroll-behavior="smooth" suppressHydrationWarning className={[body.variable, display.variable, editorial.variable].join(' ')}>
      <head>
        {/* Follow the device preference before decorative animations paint. */}
        <script dangerouslySetInnerHTML={{ __html: "try{document.documentElement.dataset.motionPreference='system';document.documentElement.dataset.motion=window.matchMedia('(prefers-reduced-motion: reduce)').matches?'off':'on'}catch{}" }} />
      </head>
      {/* Grammarly can add attributes directly to body before React starts.
          This one-level escape hatch leaves child mismatches detectable. */}
      <body suppressHydrationWarning>
        <noscript>
          <section className="javascript-notice" aria-labelledby="javascript-notice-title">
            <div>
              <p className="javascript-notice-brand">ELAM</p>
              <h1 id="javascript-notice-title">Let’s open the pantry.</h1>
              <p>Enable JavaScript in your browser, then reload this page to browse the pantry and place an order.</p>
              <a href="/">Reload the pantry</a>
            </div>
          </section>
        </noscript>
        <NavigationFeedbackProvider>{children}<MotionObserver /></NavigationFeedbackProvider>
      </body>
    </html>
  );
}
