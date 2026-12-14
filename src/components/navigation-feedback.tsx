'use client';

import { createContext, useCallback, useContext, useEffect, useId, useState, type ReactNode } from 'react';
import { Spinner } from '@/components/loading-ui';

type PendingReporter = (id: string, pending: boolean) => void;
const NavigationFeedbackContext = createContext<PendingReporter | null>(null);

/** Link supplies the actual navigation lifecycle. No guessed duration, progress
 * percentage or click handler is needed, including when navigation is cancelled. */
export function NavigationFeedbackProvider({ children }: { children: ReactNode }) {
  const [pendingLinks, setPendingLinks] = useState<ReadonlySet<string>>(() => new Set());
  const reportPending = useCallback<PendingReporter>((id, pending) => {
    setPendingLinks((current) => {
      if (current.has(id) === pending) return current;
      const next = new Set(current);
      if (pending) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);
  const pending = pendingLinks.size > 0;

  return (
    <NavigationFeedbackContext.Provider value={reportPending}>
      {children}
      <div className="navigation-feedback" data-pending={pending ? 'true' : 'false'}>
        <div className="navigation-feedback__track" aria-hidden="true"><span /></div>
        <div className="navigation-feedback__notice">
          <p role="status" aria-live="polite" aria-atomic="true">
            {pending && <><Spinner /> <span>Opening page…</span></>}
          </p>
        </div>
      </div>
    </NavigationFeedbackContext.Provider>
  );
}

/** Used by a descendant of Next Link; cleanup handles interrupted transitions
 * and links which disappear while their destination starts streaming. */
export function useNavigationPending(pending: boolean) {
  const reportPending = useContext(NavigationFeedbackContext);
  const id = useId();
  useEffect(() => {
    reportPending?.(id, pending);
    return () => reportPending?.(id, false);
  }, [id, pending, reportPending]);
}
