'use client';

import { useTransition, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { Spinner } from './loading-ui';

/** Explicitly reload server data when the destination is the current page. */
export function RefreshButton({ children, busyText = 'Refreshing…', className = 'button outline' }: {
  children: ReactNode;
  busyText?: string;
  className?: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <button type="button" className={className} disabled={pending} aria-busy={pending}
      onClick={() => startTransition(() => router.refresh())}>
      {pending && <Spinner />}
      <span>{pending ? busyText : children}</span>
    </button>
  );
}
