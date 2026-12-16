import Link from '@/components/pending-link';
import { notFound } from 'next/navigation';
import QRCode from 'qrcode';
import { rupees } from '@/lib/catalog';
import { siteOrigin } from '@/lib/config';
import { paymentOrder } from '@/lib/razorpay/server';
import { uuidPattern } from '@/lib/checkout-proof';
import { FormError } from '@/lib/http';
import { timeInKerala, orderStatusLabel } from '@/lib/order-stages';
import { RazorpayCheckout } from '@/components/razorpay-checkout';
import { PaymentStatus } from '@/components/payment-status';
import { releaseExpiredReservations } from '@/lib/reservations';
import { OrderNotificationStatus } from '@/components/order-notification-status';
export const dynamic='force-dynamic';
export const metadata={title:'Your payment',robots:{index:false,follow:false,archive:false},referrer:'no-referrer' as const};
export default async function Pay({params}:{params:Promise<{ticket:string}>}) {
  const {ticket}=await params;
  if(!uuidPattern.test(ticket)) notFound();
  await releaseExpiredReservations();
  const o=await paymentOrder(ticket).catch(error=>{if(error instanceof FormError && error.status===404)notFound();throw error;});
  const reference='EL-'+String(o.order_no).padStart(6,'0');
  const elapsed=new Date(o.expires_at).getTime()<=Date.now();
  const canPay=o.payment_status==='pending'&&!elapsed&&o.stage!=='cancelled';
  const resolved=['paid','refunded','review'].includes(o.payment_status);
  const heading=canPay?'Ready to pay.':o.payment_status==='paid'&&o.stage!=='cancelled'?'Payment confirmed.':orderStatusLabel(o.payment_status,o.stage,o.expires_at)+'.';
  const uri=o.payment_provider==='manual_upi'&&canPay&&process.env.ELAM_MERCHANT_UPI_ID
    ? 'upi://pay?'+new URLSearchParams({pa:process.env.ELAM_MERCHANT_UPI_ID,pn:process.env.ELAM_UPI_PAYEE_NAME||'ELAM',am:(o.total_paise/100).toFixed(2),cu:'INR',tn:reference}).toString():null;
  const qr=uri?await QRCode.toDataURL(uri,{width:300,margin:2,errorCorrectionLevel:'M'}):null;
  return <article className="narrow page-pad"><header className="page-intro"><p className="eyebrow">Your order · {reference}</p><h1>{heading}</h1></header>
    {resolved ? <section className="panel stack">
      <p>{o.payment_status==='paid'&&o.stage!=='cancelled'?'Your payment has been confirmed. Follow your order as we prepare it.':o.payment_status==='refunded'?'Your refund has been confirmed.':'Your payment needs our attention. Please do not pay again; contact ELAM with your order reference.'}</p>
      {o.gateway_mode==='test'&&<p className="feedback">Razorpay test order — no real payment was collected.</p>}
      <Link className="button" href={'/track/'+ticket}>See order updates</Link>
    </section> : <section className="panel stack">
      <h2>{canPay?'Pay':'Order total'} {rupees(String(o.total_paise/100))}</h2>
      <p>Products: {rupees(String(o.subtotal_paise/100))} · Delivery &amp; packing: {rupees(String(o.postage_paise/100))}</p>
      {!canPay&&<p className="feedback">The payment window ended or this order was cancelled. If money left your account, check the status below or contact ELAM. Do not send another payment.</p>}
      {o.payment_provider==='razorpay' ? <RazorpayCheckout ticket={ticket} total={o.total_paise} testMode={o.gateway_mode==='test'} canPay={canPay} hasProviderOrder={Boolean(o.gateway_order_id)}/>
       : <>
          {uri&&<><p>Payee: <strong>{process.env.ELAM_UPI_PAYEE_NAME||'ELAM'}</strong> · UPI ID: <strong>{process.env.ELAM_MERCHANT_UPI_ID}</strong></p>
            <a className="button" href={uri}>Pay with a UPI app</a>
            <p className="help">Scan this QR using another device, or open the UPI app on your phone. If an in-app browser cannot open it, use your phone browser.</p>
            {qr&&<img src={qr} width={260} height={260} alt={'UPI QR for '+reference} style={{maxWidth:'100%',height:'auto'}}/>}
          </>}
          {canPay&&!uri&&<p className="feedback">Payment details are awaiting shop setup. Contact ELAM before paying.</p>}
          <p className="help">This order uses manual UPI verification. ELAM must check the receiving bank credit before its status changes. Do not pay twice.</p>
          <PaymentStatus ticket={ticket}/>
        </>}
      {canPay&&<p className="help">Reservation ends {timeInKerala(o.expires_at)}.</p>}
      <Link className="text-link" href="/contact">Contact ELAM</Link>
    </section>}
    <p className="help">Keep this private page: {siteOrigin()?siteOrigin()+'/pay/'+ticket:reference}</p>
    <OrderNotificationStatus ticket={ticket} email={o.email} whatsappOptIn={o.whatsapp_opt_in} notificationVersion={o.notification_version}/>
  </article>;
}
