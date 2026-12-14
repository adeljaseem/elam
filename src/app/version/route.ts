import manifest from '../../../package.json';

export const dynamic = 'force-dynamic';

export function GET() {
  return new Response(`ELAM Pantry ${manifest.version}\n`, {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex',
    },
  });
}
