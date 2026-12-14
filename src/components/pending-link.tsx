'use client';

import NextLink, { useLinkStatus } from 'next/link';
import { forwardRef, type ComponentPropsWithoutRef } from 'react';
import { useNavigationPending } from '@/components/navigation-feedback';

type PendingLinkProps = ComponentPropsWithoutRef<typeof NextLink>;

function LinkFeedback() {
  const { pending } = useLinkStatus();
  useNavigationPending(pending);
  return (
    <span className="pending-link__hint" data-pending={pending ? 'true' : 'false'} aria-hidden="true">
      <span />
    </span>
  );
}

/** All native and Next Link props/ref are passed through unchanged. Next owns
 * modifier clicks, downloads, external/hash URLs, prefetching and cancellation. */
const PendingLink = forwardRef<HTMLAnchorElement, PendingLinkProps>(function PendingLink(
  { children, className, ...props }, ref,
) {
  // Legacy mode requires exactly one child. Preserve it for any future callers.
  if (props.legacyBehavior) return <NextLink {...props} className={className} ref={ref}>{children}</NextLink>;
  return (
    <NextLink {...props} ref={ref} className={['pending-link', className].filter(Boolean).join(' ')}>
      {children}
      <LinkFeedback />
    </NextLink>
  );
});

export default PendingLink;
