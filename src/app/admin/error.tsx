'use client';
import Link from '@/components/pending-link';
export default function AdminError({ reset }: { error: Error; reset: () => void }) {
  return (
    <section className="admin-card">
      <h2>Unable to load this view.</h2>
      <p>The record may have changed, or a connected service may be unavailable.</p>
      <button className="button" onClick={() => reset()}>
        Try again
      </button>{' '}
      <Link className="text-link" href="/admin">
        Dashboard
      </Link>
    </section>
  );
}
