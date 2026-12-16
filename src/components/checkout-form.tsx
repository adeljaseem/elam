'use client';
import Link from '@/components/pending-link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Spinner } from '@/components/loading-ui';
import { ClientRequestError, requestJson, useActionProgress } from '@/lib/client-request';
import { checkoutIssueMessage } from '@/lib/checkout-diagnostics';

import { checkoutDetails, clearPendingCheckout, pendingCheckoutForm, pendingCheckoutKey, readPendingCheckout, recoveryOnlyRecord, validCheckoutQuote, type CheckoutQuote, type PendingCheckout } from '@/lib/checkout-session';

type CheckoutReply = Partial<CheckoutQuote> & { ok?: boolean; message?: string; next?: string; found?: boolean; retired?: boolean; code?: string };
const paymentPath = /^\/pay\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const money = (paise: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(paise / 100);
const uncertainMessage = 'We could not confirm whether your order was placed. Keep this page open and check with ELAM before trying again. A retry from this form uses the same order reference and details. Do not pay twice.';

export function CheckoutForm({ open, provider, previousAttempt = '', previousNext = '', emailUpdates = false, whatsappUpdates = false }: { open: boolean; provider: 'razorpay' | 'manual_upi'; previousAttempt?: string; previousNext?: string; emailUpdates?: boolean; whatsappUpdates?: boolean }) {
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const attemptedOrder = useRef<PendingCheckout | null>(null);
  const progress = useActionProgress();
  const [quote, setQuote] = useState<CheckoutQuote | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [uncertain, setUncertain] = useState(false);
  const [placedNext, setPlacedNext] = useState('');
  const [ready, setReady] = useState(false);
  const [recoveryOnly, setRecoveryOnly] = useState(false);
  const [recoveryAttempt, setRecoveryAttempt] = useState('');

  useEffect(() => {
    let saved: ReturnType<typeof readPendingCheckout> = { kind: 'none' };
    try { saved = readPendingCheckout(sessionStorage.getItem(pendingCheckoutKey)); }
    catch { /* The write-before-submit check below prevents an unrecoverable order. */ }
    if (saved.kind === 'retry') {
      attemptedOrder.current = saved.pending;
      setQuote(saved.pending.quote);
      setUncertain(true);
      for (const [name, value] of Object.entries(saved.pending.details)) {
        const input = form.current?.elements.namedItem(name);
        if (input instanceof HTMLInputElement && typeof value === 'string') {
          if (input.type === 'checkbox') input.checked = value === 'on';
          else input.value = value;
        }
      }
      setError('Your earlier order may still be processing. Retry this same order to find or finish it; the saved delivery details and order reference will be reused. Do not pay twice.');
      if (previousAttempt === saved.attempt && paymentPath.test(previousNext)) {
        clearPendingCheckout(saved.attempt);
        setPlacedNext(previousNext);
        setUncertain(false);
        setError('');
      }
    } else if (saved.kind === 'recover' || saved.kind === 'invalid') {
      const attempt = saved.kind === 'recover' ? saved.attempt : previousAttempt;
      setRecoveryAttempt(attempt);
      setRecoveryOnly(true);
      setError(saved.kind === 'recover'
        ? 'The saved delivery details have expired and were removed from this tab. Check your earlier order before starting another checkout.'
        : 'This tab has an unfinished checkout that could not be restored. Check the earlier order or contact ELAM before placing another order.');
      if (saved.kind === 'recover') {
        try { sessionStorage.setItem(pendingCheckoutKey, recoveryOnlyRecord(saved)); } catch { /* Keep the recovery block in memory. */ }
      }
    } else if (paymentPath.test(previousNext)) {
      setPlacedNext(previousNext);
    }
    setReady(true);
  }, [previousAttempt, previousNext]);

  function resetRetiredAttempt(attempt: string) {
    clearPendingCheckout(attempt);
    attemptedOrder.current = null;
    setQuote(null); setUncertain(false); setRecoveryOnly(false); setRecoveryAttempt(''); setError('');
    setNotice('Your earlier checkout is closed. Review your delivery details and check the current delivery charge and total.');
  }

  async function reviewAgain() {
    const attempt = attemptedOrder.current?.quote.attempt || recoveryAttempt;
    if (!attempt || !progress.begin('Checking your earlier order…')) return;
    setError(''); setNotice('');
    try {
      const { response, data } = await requestJson<CheckoutReply>('/api/checkout/review-again', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ attempt }),
      });
      if (!response.ok || data?.ok !== true) {
        setError(checkoutIssueMessage(data?.code) || data?.message || uncertainMessage); return;
      }
      if (data.found === true && data.retired === false && typeof data.next === 'string' && paymentPath.test(data.next)) {
        clearPendingCheckout(attempt); setPlacedNext(data.next); setUncertain(false);
        progress.transition(() => router.push(data.next!), 'Opening your existing order…');
      } else if (data.found === false && data.retired === true) {
        resetRetiredAttempt(attempt);
      } else {
        setError(uncertainMessage);
      }
    } catch {
      // The retirement response can itself be lost. Retain the proof and repeat
      // this idempotent action; do not assume that a new checkout is safe yet.
      setError('The earlier order could not be checked. Try Review order again; keep this checkout until the check finishes.');
    } finally { progress.finish(); }
  }

  async function findEarlierOrder() {
    if (!recoveryAttempt) { setError('Please contact ELAM about your earlier checkout before placing another order. Do not pay twice.'); return; }
    if (!progress.begin('Finding your earlier order…')) return;
    try {
      const { response, data } = await requestJson<CheckoutReply>('/api/checkout/recover', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ attempt: recoveryAttempt }),
      });
      if (!response.ok || data?.ok !== true || typeof data.found !== 'boolean') {
        setError(data?.message || 'The earlier order could not be checked. Please try again.'); return;
      }
      if (data.found && typeof data.next === 'string' && paymentPath.test(data.next)) {
        clearPendingCheckout(recoveryAttempt);
        setPlacedNext(data.next);
        setError('');
        progress.transition(() => router.push(data.next!), 'Opening your order…');
      } else {
        setError('No order is recorded yet. The earlier request may still be finishing. Keep checking or contact ELAM before starting another order.');
      }
    } catch { setError('The check could not finish. Please try again; do not pay twice.'); }
    finally { progress.finish(); }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready || placedNext) return;
    if (recoveryOnly) { await findEarlierOrder(); return; }
    if (!form.current || (!open && !uncertain)) return;
    const placing = Boolean(quote);
    if (!progress.begin(placing ? 'Placing your order…' : 'Checking delivery and total…')) return;
    setError(''); setNotice('');
    let placeRequested = false;
    let orderReceived = false;
    try {
      let data: FormData;
      if (placing) {
        const pending = uncertain && attemptedOrder.current ? attemptedOrder.current : {
          version: 1 as const, createdAt: Date.now(), quote: quote!, details: checkoutDetails(new FormData(form.current)),
        };
        // Persist BEFORE the write. Reloading while the server is still committing
        // must reuse this signed attempt and the original delivery details.
        const stored = JSON.stringify(pending);
        try {
          sessionStorage.setItem(pendingCheckoutKey, stored);
          if (sessionStorage.getItem(pendingCheckoutKey) !== stored) throw Error('Recovery unavailable');
        } catch {
          setError('This browser could not keep your order recovery details. Open checkout in your regular browser and try again. Nothing new was submitted.');
          return;
        }
        attemptedOrder.current = pending;
        data = pendingCheckoutForm(pending);
      } else {
        data = new FormData();
        data.set('pin', String(new FormData(form.current).get('pin') || ''));
      }
      placeRequested = placing;
      const { response, data: result } = await requestJson<CheckoutReply>(placing ? '/api/checkout/place' : '/api/checkout/quote', {
        method: 'POST', body: data, headers: { accept: 'application/json' },
      }, placing ? 45_000 : 25_000);
      if (!result || typeof result.ok !== 'boolean') throw new ClientRequestError('invalid-response');
      if (!response.ok || !result.ok) {
        if (placing && result.code === 'ELAM-CHECKOUT-EXPIRED') {
          // Keep even a first expired attempt until the database has recovered
          // or fenced it; a concurrent earlier request may still be committing.
          setUncertain(true);
          setError(checkoutIssueMessage(result.code)!); return;
        }
        if (placing && result.code === 'ELAM-CHECKOUT-RETIRED' && attemptedOrder.current) {
          resetRetiredAttempt(attemptedOrder.current.quote.attempt); return;
        }
        if (placing && (response.status >= 500 || response.status < 400 || uncertain)) {
          setUncertain(true);
          // Preserve the original attempt even for a setup failure: an earlier
          // request might have committed. Known codes add useful, fixed guidance.
          setError(checkoutIssueMessage(result.code) || uncertainMessage);
        } else {
          if (attemptedOrder.current) clearPendingCheckout(attemptedOrder.current.quote.attempt);
          setQuote(null);
          attemptedOrder.current = null;
          setError(result.message || 'Please check the details and try again.');
        }
        return;
      }
      if (placing) {
        if (typeof result.next !== 'string' || !paymentPath.test(result.next)) {
          throw new ClientRequestError('invalid-response');
        }
        const next = result.next;
        orderReceived = true;
        clearPendingCheckout(quote!.attempt);
        setPlacedNext(next);
        setUncertain(false);
        progress.transition(() => { router.push(next); router.refresh(); }, 'Opening your payment details…');
        return;
      }
      if (!validCheckoutQuote(result)) {
        throw new ClientRequestError('invalid-response');
      }
      setQuote({ subtotal: result.subtotal!, postage: result.postage!, total: result.total!, attempt: result.attempt });
    } catch (caught) {
      if (orderReceived) {
        setError('Your order was received. Please use the payment instructions link below to continue.');
      } else if (placeRequested) {
        setUncertain(true);
        setError(uncertainMessage);
      } else if (placing) {
        setError('We could not prepare your order. Nothing was submitted. Please try again.');
      } else {
        setQuote(null);
        setError(caught instanceof ClientRequestError && caught.kind === 'timeout'
          ? 'Checking delivery is taking too long. Your order has not been submitted. Please try checking again.'
          : 'We could not check the total. Your order has not been submitted. Please try again.');
      }
    } finally { progress.finish(); }
  }

  return <form ref={form} onSubmit={submit} className="stack checkout-form" aria-busy={progress.busy} onChange={() => {
    if (!ready || progress.busy || uncertain || recoveryOnly || placedNext) return;
    setQuote(null); setError(''); attemptedOrder.current = null;
  }}>
    <fieldset className="form-fields stack" disabled={!ready || progress.busy || uncertain || recoveryOnly || Boolean(placedNext)}>
      <legend className="sr">Delivery details</legend>
      <label className="field">Full name<input name="name" autoComplete="name" minLength={2} maxLength={100} required/></label>
      <label className="field">Phone number<input name="phone" autoComplete="tel-national" inputMode="numeric" pattern="[6-9][0-9]{9}" maxLength={10} required/></label>
      <label className="field">Email (optional)<input name="email" type="email" autoComplete="email" maxLength={254}/></label>
      <p className="help">{emailUpdates ? 'Add your email for payment confirmation, preparation and dispatch updates. You can order without an account.' : 'Keep the private order link shown after checkout to see payment, preparation and dispatch updates. You can order without an account.'}</p>
      {whatsappUpdates && <label className="check-label"><input name="whatsapp_updates" type="checkbox"/>Send me WhatsApp updates about this order at the phone number above. I can stop these updates from my private order page.</label>}
      {(emailUpdates || whatsappUpdates) && <p className="help"><Link href="/policies/privacy" className="text-link">How we use your contact details</Link></p>}
      <label className="field">Address line 1<input name="address1" autoComplete="address-line1" minLength={5} maxLength={200} required/></label>
      <label className="field">Address line 2 (optional)<input name="address2" autoComplete="address-line2" maxLength={200}/></label>
      <label className="field">Town or city<input name="city" autoComplete="address-level2" minLength={2} maxLength={80} required/></label>
      <input type="hidden" name="state" value="Kerala"/>
      <p className="help">Delivery state: <strong>Kerala</strong>. We currently take postal orders within Kerala.</p>
      <label className="field">Kerala postal PIN<input name="pin" autoComplete="postal-code" inputMode="numeric" pattern="[1-9][0-9]{5}" maxLength={6} required/></label>
    </fieldset>
    {quote && <div className="panel" role="status"><h2>Review your total</h2><p>Products: {money(quote.subtotal)} · Delivery &amp; packing: {money(quote.postage)}</p><p><strong>Exact amount to pay: {money(quote.total)}</strong></p><p className="help">Placing the order reserves your packs for 30 minutes. Payment instructions appear on the next screen.</p></div>}
    <p className="help">{provider === 'razorpay' ? 'Secure payment opens after your total is confirmed. We update your order when Razorpay confirms the payment.' : 'Your order is pending until we verify the bank credit.'} Please do not pay twice.</p>
    {(quote || uncertain) && <p className="help">An interrupted order can be restored in this browser tab for up to 24 hours. Saved delivery details are removed when your order is confirmed.</p>}
    <button className="button" type="submit" disabled={!ready || (!open && !uncertain && !recoveryOnly) || progress.busy || Boolean(placedNext)} aria-busy={!ready || progress.busy}>
      {(!ready || progress.busy) && <Spinner />}<span>{!ready ? 'Restoring checkout…' : progress.busy ? progress.label : placedNext ? 'Order received' : recoveryOnly ? 'Find my earlier order' : uncertain ? 'Retry this same order' : quote ? 'Place order and continue to payment' : 'Check delivery and total'}</span>
    </button>
    {ready && !placedNext && (uncertain || recoveryOnly) && Boolean(attemptedOrder.current?.quote.attempt || recoveryAttempt) && <>
      <button className="button outline" type="button" disabled={progress.busy} onClick={reviewAgain}>Review order again</button>
      <p className="help">We first check for your earlier order. If it exists, we reopen it. Otherwise we close that checkout before you review a fresh total.</p>
    </>}
    <div aria-live="polite" aria-atomic="true">
      {progress.busy && <p className="form-progress" role="status"><Spinner /><span>{progress.label}</span></p>}
      {placedNext && <p className="feedback success">Your order was received. <Link href={placedNext}>Open payment instructions</Link>.</p>}
      {notice && <p className="feedback" role="status">{notice}</p>}
    </div>
    {error && <p role="alert" className="feedback problem">{error}</p>}
  </form>;
}
