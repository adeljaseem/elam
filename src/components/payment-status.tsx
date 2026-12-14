'use client';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from './pending-link';
import { Spinner } from './loading-ui';
import { requestJson, useActionProgress } from '@/lib/client-request';

type StatusReply = { ok: boolean; status?: string; message?: string; next?: string };
export function PaymentStatus({ ticket, watch = false }: { ticket: string; watch?: boolean }) {
  const router = useRouter();
  const progress = useActionProgress();
  const [message, setMessage] = useState('');
  const [problem, setProblem] = useState(false);
  const [next, setNext] = useState('');
  const resolved = useRef(false);
  async function check() {
    if (resolved.current || !progress.begin('Checking payment…')) return;
    try {
      const { response, data } = await requestJson<StatusReply>('/api/payments/status', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ticket }),
      }, 35_000);
      setProblem(!response.ok || !data.ok);
      setMessage(data.message || 'The status could not be checked. Please try again.');
      if (response.ok && data.ok && ['paid', 'refunded', 'review'].includes(data.status || '') &&
        data.next === '/track/' + ticket) {
        resolved.current = true;
        setNext(data.next);
        progress.transition(() => router.replace(data.next!), 'Opening your order update…');
      }
    } catch {
      setProblem(true);
      setMessage('We could not finish checking. Please try again. If money left your account, do not pay twice.');
    } finally { progress.finish(); }
  }
  useEffect(() => {
    if (!watch) return;
    let attempts = 0;
    const timer = setInterval(() => {
      if (document.visibilityState !== 'visible' || resolved.current) return;
      if (++attempts > 30) { clearInterval(timer); return; }
      void check();
    }, 10_000);
    const visible = () => { if (document.visibilityState === 'visible' && !resolved.current) void check(); };
    document.addEventListener('visibilitychange', visible);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', visible); };
  }, [ticket, watch]);
  return <div className="stack" aria-busy={progress.busy}>
    <button type="button" className="button outline" onClick={check} disabled={progress.busy || resolved.current}>
      {progress.busy && <Spinner />}{progress.busy ? progress.label : resolved.current ? 'Payment checked' : 'Check payment status'}
    </button>
    {message && <p className={'feedback ' + (problem ? 'problem' : '')} role={problem ? 'alert' : 'status'}>{message}</p>}
    {next && <Link className="text-link" href={next}>Open order update</Link>}
  </div>;
}
