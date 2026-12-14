import Link from '@/components/pending-link';

export function Pager({ page, more, href }: { page: number; more: boolean; href: string }) {
  if (page === 1 && !more) return null;
  const url = (n: number) => href + (href.includes('?') ? '&' : '?') + 'page=' + n;
  return (
    <nav className="community-pages" aria-label="Pages">
      {page > 1 && (
        <Link className="text-link" href={url(page - 1)}>
          Previous page
        </Link>
      )}
      <span>Page {page}</span>
      {more && (
        <Link className="text-link" href={url(page + 1)}>
          Next page
        </Link>
      )}
    </nav>
  );
}
