import Link from '@/components/pending-link';
import { cookies } from 'next/headers';
import { bagDetails } from '@/lib/commerce';
import { rupees } from '@/lib/catalog';
import { orderingOpen } from '@/lib/sales';
import { CheckoutForm } from '@/components/checkout-form';
import { CheckoutRecovery } from '@/components/checkout-recovery';
import { checkoutCookie, readCheckoutProof } from '@/lib/checkout-proof';
import { recoverCheckoutAttempt } from '@/lib/checkout-server';
import { paymentProvider } from '@/lib/payment-config';
import { notificationCapabilities } from '@/lib/notifications/config';
export const metadata={title:'Delivery and payment',robots:{index:false,follow:false}};
export default async function Checkout({searchParams}:{searchParams:Promise<{notice?:string}>}) {
  const previous=(await cookies()).get(checkoutCookie)?.value;
  let recovered: string | null = null;
  let recoveryFailed = false;
  if(previous && (process.env.ELAM_BAG_SECRET || '').length>=32 && readCheckoutProof(previous,process.env.ELAM_BAG_SECRET!)) {
    try { recovered=await recoverCheckoutAttempt(previous); }
    catch { recoveryFailed=true; }
  }
  const [lines,open,q]=await Promise.all([bagDetails(),orderingOpen(),searchParams]);
  // Let this tab restore an in-flight request before offering a new quote. The
  // bag may already have been cleared while its placement response was lost.
  if (!lines.length || recoveryFailed) return <div className="narrow page-pad"><CheckoutRecovery attempt={previous || ''} initialNext={recovered || ''} provider={paymentProvider()}/></div>;
  const subtotal=lines.reduce((s,l)=>s+l.quantity*l.pricePaise,0);
  const notifications=notificationCapabilities();
  return <div className="narrow page-pad checkout-page"><header className="page-intro"><p className="eyebrow">By post from Kodur</p><h1>Where shall we <em>send it?</em></h1><p>Postage and stock are checked when you place the order. You’ll see the exact amount before opening secure payment.</p></header>
    {q.notice && <p role="alert" className="feedback">{q.notice}</p>}
    <section className="panel"><h2>Your items</h2>{lines.map(l=><p key={l.pack}>{l.name} · {l.packName} × {l.quantity} — {l.missing?'Unavailable':rupees(String(l.pricePaise*l.quantity/100))}</p>)}<p><strong>Items: {rupees(String(subtotal/100))}</strong></p>{lines.some(l=>!l.available)&&<p className="feedback">A size or quantity is no longer available. Update your bag before continuing.</p>}<p>Postage and the packed parcel limit are checked on the next screen.</p></section>
    <section className="panel"><CheckoutForm open={open && lines.every(l=>l.available)} provider={paymentProvider()} previousAttempt={previous || ''} previousNext={recovered || ''} emailUpdates={notifications.customerEmail} whatsappUpdates={notifications.customerWhatsApp}/></section><Link className="text-link" href="/cart">← Back to bag</Link>
  </div>;
}
