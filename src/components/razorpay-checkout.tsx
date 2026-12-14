'use client';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from './pending-link';
import { requestJson, useActionProgress } from '@/lib/client-request';
import { Spinner } from './loading-ui';
import { PaymentStatus } from './payment-status';

type PaymentResponse = { razorpay_payment_id: string; razorpay_order_id: string; razorpay_signature: string };
type CheckoutInstance = { open(): void; close(): void; on(event: string, callback: () => void): void };
declare global { interface Window { Razorpay?: new (options: Record<string, unknown>) => CheckoutInstance } }
let sdkLoading: Promise<void> | null = null;
function loadCheckout(): Promise<void> {
  if (window.Razorpay) return Promise.resolve();
  if (sdkLoading) return sdkLoading;
  sdkLoading = new Promise<void>((resolve, reject) => {
    document.getElementById('elam-razorpay-sdk')?.remove();
    const script = document.createElement('script');
    script.id = 'elam-razorpay-sdk'; script.src = 'https://checkout.razorpay.com/v1/checkout.js'; script.async = true;
    const timer = setTimeout(() => { script.remove(); sdkLoading = null; reject(Error('Payment loading timed out.')); }, 15_000);
    script.onload = () => { clearTimeout(timer); if (window.Razorpay) resolve(); else { sdkLoading = null; reject(Error('Payment unavailable.')); } };
    script.onerror = () => { clearTimeout(timer); script.remove(); sdkLoading = null; reject(Error('Payment unavailable.')); };
    document.head.appendChild(script);
  });
  return sdkLoading;
}
type OrderReply = { ok: boolean; message?: string; next?: string; keyId?: string; mode?: string; orderId?: string; amount?: number; currency?: string; reference?: string; prefill?: Record<string, string> };
type VerifyReply = { ok: boolean; message?: string; status?: string; next?: string };

export function RazorpayCheckout({ ticket, total, testMode, canPay, hasProviderOrder }: {
  ticket: string; total: number; testMode: boolean; canPay: boolean; hasProviderOrder: boolean;
}) {
  const router = useRouter();
  const progress = useActionProgress();
  const [gatewayOpen, setGatewayOpen] = useState(false);
  const [watch, setWatch] = useState(hasProviderOrder);
  const [message, setMessage] = useState('');
  const [next, setNext] = useState('');
  const [checkingCredit, setCheckingCredit] = useState(false);
  const instance = useRef<CheckoutInstance | null>(null);
  const completed = useRef(false);
  useEffect(() => { completed.current = false; return () => { completed.current = true; instance.current?.close(); }; }, []);

  async function verify(response: PaymentResponse) {
    setGatewayOpen(false); setCheckingCredit(true); setWatch(true);
    if (!progress.begin('Confirming your payment…')) return;
    try {
      const { response: http, data } = await requestJson<VerifyReply>('/api/payments/razorpay/verify', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ticket, ...response }),
      }, 40_000);
      setMessage(data.message || 'We are checking your payment. Please do not pay again.');
      if (http.ok && data.ok && data.next === '/track/' + ticket && ['paid', 'refunded', 'review'].includes(data.status || '')) {
        completed.current = true; setNext(data.next);
        progress.transition(() => router.replace(data.next!), 'Opening your order update…');
      }
    } catch { setMessage('Your payment response was interrupted. We will keep checking. Use Check payment status and do not pay twice.'); }
    finally { progress.finish(); }
  }

  async function pay() {
    if (!canPay || gatewayOpen || checkingCredit || completed.current || !progress.begin('Opening secure payment…')) return;
    let handedToGateway = false;
    setMessage('');
    try {
      await loadCheckout();
      const { response, data } = await requestJson<OrderReply>('/api/payments/razorpay/order', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ticket }),
      }, 40_000);
      if (!response.ok || !data.ok) { setMessage(data.message || 'Payment could not open. Please check the status and try again.'); return; }
      if (data.next === '/track/' + ticket) {
        setNext(data.next); completed.current = true;
        progress.transition(() => router.replace(data.next!), 'Opening your order update…'); return;
      }
      if (!window.Razorpay || typeof data.keyId !== 'string' || !/^rzp_(test|live)_[A-Za-z0-9]+$/.test(data.keyId) ||
        typeof data.orderId !== 'string' || !/^order_[A-Za-z0-9]{6,80}$/.test(data.orderId) || data.amount !== total || data.currency !== 'INR') {
        throw Error('Invalid checkout response.');
      }
      setWatch(true);
      instance.current = new window.Razorpay({
        key: data.keyId, order_id: data.orderId, amount: data.amount, currency: 'INR', name: 'ELAM',
        description: data.reference, prefill: data.prefill, theme: { color: '#0F5257' },
        handler: (result: PaymentResponse) => { void verify(result); },
        modal: { confirm_close: true, ondismiss: () => {
          setGatewayOpen(false);
          if (!completed.current) setMessage('Payment window closed. If money left your account, check payment status before paying again.');
        } },
      });
      instance.current.on('payment.failed', () => { setMessage('That payment attempt was not completed. Check the status if your bank shows a debit.'); });
      setGatewayOpen(true);
      // Release setup ownership before the SDK can call its payment handler.
      // That handler owns a new verification request, including in a fast reply.
      progress.finish(); handedToGateway = true;
      instance.current.open();
    } catch { setGatewayOpen(false); setMessage('Secure payment could not load. Check your connection or open this page in your phone browser, then try again.'); }
    finally { if (!handedToGateway) progress.finish(); }
  }

  return <div className="stack" aria-busy={progress.busy}>
    {testMode && <p className="feedback"><strong>Test checkout.</strong> This order uses Razorpay test mode and does not collect real money.</p>}
    {canPay && <button type="button" className="button" onClick={pay} disabled={progress.busy || gatewayOpen || checkingCredit || completed.current}>
      {progress.busy && <Spinner />}{progress.busy ? progress.label : checkingCredit ? 'Payment is being checked' : gatewayOpen ? 'Payment window open' : 'Pay securely with Razorpay'}
    </button>}
    {message && <p className="feedback" role="status">{message}</p>}
    {next && <Link className="text-link" href={next}>Open order update</Link>}
    <PaymentStatus ticket={ticket} watch={watch}/>
    <p className="help">We confirm your order after Razorpay confirms the payment. If you have already paid, please do not pay again.</p>
  </div>;
}
