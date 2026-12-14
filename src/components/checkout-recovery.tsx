'use client';
import Link from './pending-link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { requestJson, useActionProgress } from '@/lib/client-request';
import { clearPendingCheckout, pendingCheckoutKey, readPendingCheckout, recoveryOnlyRecord } from '@/lib/checkout-session';
import { CheckoutForm } from './checkout-form';
import { Spinner } from './loading-ui';

export function CheckoutRecovery({ attempt, initialNext = '', provider = 'razorpay' }: { attempt: string; initialNext?: string; provider?: 'razorpay' | 'manual_upi' }) {
  const progress = useActionProgress();
  const router = useRouter();
  const [message, setMessage] = useState('We could not check your earlier checkout. Please check it before placing another order.');
  const [next, setNext] = useState('');
  const [ready, setReady] = useState(false);
  const [restoreForm, setRestoreForm] = useState(false);
  const [reference, setReference] = useState(attempt);
  useEffect(() => {
    let saved: ReturnType<typeof readPendingCheckout> = { kind: 'none' };
    try { saved = readPendingCheckout(sessionStorage.getItem(pendingCheckoutKey)); } catch { /* Keep cookie-based recovery available. */ }
    if (saved.kind === 'retry') {
      setRestoreForm(true);
    } else if (saved.kind === 'recover' || saved.kind === 'invalid') {
      setReference(saved.kind === 'recover' ? saved.attempt : attempt);
      setMessage('An unfinished checkout needs checking. Please find the earlier order or contact ELAM before starting another order.');
      if (saved.kind === 'recover') {
        try { sessionStorage.setItem(pendingCheckoutKey, recoveryOnlyRecord(saved)); } catch { /* Do not unlock checkout on a storage error. */ }
      }
    } else if (/^\/pay\/[a-f0-9-]{36}$/i.test(initialNext)) {
      setNext(initialNext);
      setMessage('Your earlier order was found. Continue to its payment details.');
    } else if (!attempt) {
      setMessage('Your bag is empty. Choose your jars to start an order.');
    }
    setReady(true);
  }, [attempt, initialNext]);
  async function recover() {
    if (!reference) { setMessage('Please contact ELAM about the earlier checkout before placing another order. Do not pay twice.'); return; }
    if (!progress.begin('Finding your order…')) return;
    try {
      const { response, data } = await requestJson<{ ok: boolean; message?: string; next?: string; found?: boolean }>('/api/checkout/recover', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ attempt: reference }),
      });
      if (!response.ok || data?.ok !== true || typeof data.found !== 'boolean') { setMessage(data?.message || 'Please try checking again.'); return; }
      if (data.found && data.next && /^\/pay\/[a-f0-9-]{36}$/i.test(data.next)) {
        clearPendingCheckout(reference);
        setNext(data.next);
        progress.transition(() => router.push(data.next!), 'Opening your order…');
      } else {
        // A read can race a still-committing place request. A negative lookup
        // must never imply that creating a new operation is safe.
        setMessage('No order is recorded yet. The earlier request may still be finishing. Check again or contact ELAM before starting another order.');
      }
    } catch { setMessage('The check could not finish. Please try again; do not pay twice.'); }
    finally { progress.finish(); }
  }
  if (restoreForm) return <section className="panel stack"><h2>Continue your checkout</h2><CheckoutForm open={false} provider={provider} previousAttempt={attempt} previousNext={initialNext}/></section>;
  return <section className="panel stack" aria-busy={progress.busy}>
    <h2>Continue your checkout</h2><p role="status">{ready ? message : 'Restoring your checkout…'}</p>
    {reference && !next && <button type="button" className="button" disabled={!ready || progress.busy} onClick={recover}>{progress.busy && <Spinner />}{progress.busy ? progress.label : 'Find my order'}</button>}
    {next && <Link className="text-link" href={next}>Open payment instructions</Link>}
    <Link className="text-link" href="/cart">Back to bag</Link>
  </section>;
}
