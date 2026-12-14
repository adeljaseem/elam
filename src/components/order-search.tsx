'use client';

import { useTransition, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Spinner } from './loading-ui';

/** A normal GET form without JavaScript; a real router transition when enhanced. */
export function OrderSearch({ search }: { search: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const query = String(new FormData(event.currentTarget).get('q') || '');
    const destination = '/admin/orders?' + new URLSearchParams({ q: query });
    startTransition(() => {
      if (window.location.pathname + window.location.search === destination) router.refresh();
      else router.push(destination);
    });
  }

  return (
    <form action="/admin/orders" method="get" className="order-search" onSubmit={submit} aria-busy={pending}>
      <label className="field">Find order number
        <input key={search} name="q" defaultValue={search} placeholder="EL-000001" readOnly={pending} />
      </label>
      <button className="button outline" type="submit" disabled={pending} aria-busy={pending}>
        {pending && <Spinner />}<span>{pending ? 'Searching…' : 'Search'}</span>
      </button>
      <span className="sr" role="status" aria-live="polite" aria-atomic="true">{pending ? 'Searching orders…' : ''}</span>
    </form>
  );
}
