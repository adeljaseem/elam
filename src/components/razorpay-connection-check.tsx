'use client';

import { useState } from 'react';
import { requestJson, useActionProgress } from '@/lib/client-request';
import { Spinner } from './loading-ui';

type ConnectionReply = {
  ok: boolean;
  mode?: 'test' | 'live' | null;
  selectedProvider?: 'razorpay' | 'manual_upi';
  message?: string;
  adminHelp?: string;
  code?: string;
};

export function RazorpayConnectionCheck() {
  const progress = useActionProgress();
  const [result, setResult] = useState<ConnectionReply | null>(null);

  async function check() {
    if (!progress.begin('Checking Razorpay connection…')) return;
    setResult(null);
    try {
      const { response, data } = await requestJson<ConnectionReply>('/api/payments/razorpay/connection', {
        method: 'POST', headers: { Accept: 'application/json' },
      }, 25_000);
      setResult({ ...data, ok: response.ok && data.ok });
    } catch {
      setResult({ ok: false, message: 'The connection check could not finish. Please try again.',
        adminHelp: 'Check your connection and administrator sign-in. This check does not create orders or make payments.' });
    } finally { progress.finish(); }
  }

  return <div className="stack" aria-busy={progress.busy}>
    <h3>Razorpay connection</h3>
    <p className="help">Check the payment settings running on this deployment. This does not create an order or make a payment.</p>
    <div><button type="button" className="button outline" onClick={check} disabled={progress.busy}>
      {progress.busy && <Spinner />}{progress.busy ? progress.label : 'Check Razorpay connection'}
    </button></div>
    {result && <div className={'feedback stack' + (result.ok ? '' : ' problem')} role={result.ok ? 'status' : 'alert'}>
      <p>{result.message || 'The connection check could not be completed.'}</p>
      {result.mode !== undefined && <p>API mode: <strong>{result.mode === 'live' ? 'Live' : result.mode === 'test' ? 'Test' : 'Not configured'}</strong>.</p>}
      {result.selectedProvider && <p>Selected payment method: <strong>{result.selectedProvider === 'razorpay' ? 'Razorpay' : 'Manual UPI'}</strong>.</p>}
      {result.code && <p>Diagnostic code: <code>{result.code}</code></p>}
      {result.adminHelp && <p className="help">{result.adminHelp}</p>}
    </div>}
  </div>;
}
