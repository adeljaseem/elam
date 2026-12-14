'use client';
import { useState, type FormEvent } from 'react';
import { Spinner } from '@/components/loading-ui';
import { ClientRequestError, requestJson, useActionProgress } from '@/lib/client-request';

export function DeliveryCheck() {
  const [pin, setPin] = useState('');
  const [result, setResult] = useState('');
  const progress = useActionProgress();
  async function check(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!progress.begin('Checking this PIN…')) return;
    setResult('');
    try {
      const { response, data } = await requestJson<{ available: boolean }>('/api/upi/pin?pin=' + encodeURIComponent(pin), { cache: 'no-store' }, 20_000);
      if (!response.ok || !data || typeof data.available !== 'boolean') throw Error('Service unavailable');
      setResult(data.available ? 'This Kerala PIN is open for orders. Checkout shows the exact total.' : 'Delivery is not open for this PIN. Check the number or contact us.');
    } catch (error) { setResult(error instanceof ClientRequestError && error.kind === 'timeout' ? 'Checking delivery is taking too long. Please try again.' : 'Could not check this PIN right now. Please try again.'); }
    finally { progress.finish(); }
  }
  return <form className="panel stack" onSubmit={check} aria-busy={progress.busy}>
    <h2>Check your address.</h2>
    <label className="field">Kerala postal PIN<input name="pin" autoComplete="postal-code" inputMode="numeric" pattern="[1-9][0-9]{5}" maxLength={6} required placeholder="6-digit PIN" value={pin} disabled={progress.busy} onChange={(e) => { setPin(e.target.value); setResult(''); }} /></label>
    <button className="button" type="submit" disabled={progress.busy} aria-busy={progress.busy}>{progress.busy && <Spinner />}<span>{progress.busy ? progress.label : 'Check delivery'}</span></button>
    <p className={progress.busy ? 'form-progress' : 'inline-result'} role="status" aria-live="polite">{progress.busy && <Spinner />}{progress.busy ? progress.label : result}</p>
  </form>;
}
