'use client';
import { useTransition } from 'react';
import { Spinner } from '@/components/loading-ui';
export default function ErrorView({ reset }: { error: Error; reset: () => void }) {
  const [pending, startTransition] = useTransition();
  return (
    <section className="narrow page-pad">
      <p className="eyebrow">ELAM</p>
      <h1>Something went wrong.</h1>
      <p>We couldn’t load this page. Please try again in a moment.</p>
      <button className="button" disabled={pending} aria-busy={pending} onClick={() => startTransition(reset)}>
        {pending && <Spinner />}{pending ? 'Trying again…' : 'Try again'}
      </button>
    </section>
  );
}
