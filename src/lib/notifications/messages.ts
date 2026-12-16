import { canonicalNotificationOrigin } from './config';
import type { NotificationAudience, NotificationSnapshot, RenderedNotification } from './types';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const money = (paise: number) => new Intl.NumberFormat('en-IN', {
  style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2,
}).format(paise / 100);
const oneLine = (value: string, max = 180) => value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

export function escapeNotificationHtml(text: string): string {
  return text.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
}

/** Reject malformed queue rows before rendering or making an external request. */
export function validNotificationSnapshot(value: unknown): value is NotificationSnapshot {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const s = value as Record<string, unknown>;
  const strings = ['order_id', 'reference', 'ticket', 'customer_name', 'email', 'phone', 'payment_status', 'stage', 'payment_provider', 'event_type', 'event_at'];
  if (!strings.every(key => typeof s[key] === 'string')) return false;
  if (!uuid.test(s.order_id as string) || !uuid.test(s.ticket as string)
    || !Number.isSafeInteger(s.order_no) || Number(s.order_no) < 1
    || !/^EL-\d{1,20}$/.test(s.reference as string) || !Number.isFinite(Date.parse(s.event_at as string))) return false;
  const amounts = ['subtotal_paise', 'postage_paise', 'total_paise', 'gateway_refunded_paise'];
  if (!amounts.every(key => Number.isSafeInteger(s[key]) && Number(s[key]) >= 0)) return false;
  if (!['pending', 'expired', 'review', 'paid', 'refunded'].includes(s.payment_status as string)
    || !['manual_upi', 'razorpay'].includes(s.payment_provider as string)
    || ![null, 'live', 'test'].includes(s.gateway_mode as null | string)
    || typeof s.gateway_refund_pending !== 'boolean'
    || (s.article !== null && typeof s.article !== 'string')
    || !Array.isArray(s.lines) || s.lines.length < 1 || s.lines.length > 100) return false;
  return s.lines.every(line => line && typeof line === 'object' && !Array.isArray(line)
    && typeof line.product_name === 'string' && typeof line.pack_name === 'string'
    && Number.isSafeInteger(line.quantity) && line.quantity > 0
    && Number.isSafeInteger(line.unit_paise) && line.unit_paise >= 0);
}

type Copy = { title: string; status: string; detail: string };

/** Payment truth takes precedence over an event label or fulfilment stage. */
function notificationCopy(s: NotificationSnapshot, event: string): Copy {
  const partial = s.gateway_refunded_paise > 0 && s.gateway_refunded_paise < s.total_paise;
  if (s.gateway_refund_pending || event === 'refund_pending') return {
    title: 'Refund in progress', status: 'A refund is being processed',
    detail: 'A refund is being processed for your order. This is not yet confirmation of a completed refund. Check your private order page for updates.',
  };
  if (event === 'refund_failed') return {
    title: 'Refund needs attention', status: 'The refund needs attention',
    detail: 'The refund needs attention. Please contact ELAM with your order reference so our team can check it.',
  };
  if (s.payment_status === 'refunded' || s.gateway_refunded_paise > 0 || ['refunded', 'refund_processed'].includes(event)) return {
    title: partial ? 'Partial refund recorded' : 'Refund recorded',
    status: partial ? 'A partial refund has been recorded' : 'A refund has been recorded',
    detail: (s.gateway_refunded_paise > 0 ? `${money(s.gateway_refunded_paise)} in refunds has been recorded for this order. ` : 'A refund has been recorded for this order. ')
      + 'The time it appears in your account depends on the payment provider and bank. Your private order page shows the latest status.',
  };
  if (s.payment_status === 'review' || ['payment_review', 'late_payment'].includes(event)) return {
    title: 'Payment being checked', status: 'Payment is under review',
    detail: 'We are checking your payment before confirming your order. If you have already paid, please do not pay again. Your private order page will show the latest status.',
  };
  if (s.stage === 'cancelled' || event === 'cancelled') return {
    title: 'Order cancelled', status: 'Your order has been cancelled',
    detail: 'Your order has been cancelled. If payment was taken, check the refund status on your private order page or contact ELAM. Cancellation alone does not confirm a refund.',
  };
  if (s.payment_status === 'expired' || event === 'expired') return {
    title: 'Payment window ended', status: 'The payment window has ended',
    detail: 'The payment window for this order has ended. If you already paid, do not pay again; contact ELAM so we can check the payment.',
  };
  if (s.payment_status !== 'paid') return {
    title: event === 'created' ? 'Order received — awaiting payment' : 'Payment confirmation pending',
    status: 'Awaiting payment confirmation',
    detail: 'We have received your order request. Payment confirmation is still pending. Use your private order page to check the status. If you have already paid, please do not pay again.',
  };
  const updates: Record<string, Copy> = {
    paid: { title: 'Payment confirmed', status: 'Payment has been confirmed', detail: 'Your payment has been confirmed and your order is with our kitchen. We will update your private order page as we prepare it.' },
    payment_captured: { title: 'Payment confirmed', status: 'Payment has been confirmed', detail: 'Your payment has been confirmed and your order is with our kitchen. We will update your private order page as we prepare it.' },
    confirmed: { title: 'Order confirmed', status: 'Our kitchen has confirmed your order', detail: 'Our kitchen has confirmed your order. We will update your private order page as preparation moves ahead.' },
    preparing: { title: 'Preparation has started', status: 'Your order is being prepared', detail: 'Our kitchen has started preparing your order. We will share the parcel details once it is dispatched.' },
    cooking: { title: 'Cooking in progress', status: 'Your pickles are being cooked', detail: 'Your pickles are being cooked. We will update your private order page when the order moves to packing.' },
    packing: { title: 'Your order is being packed', status: 'Your order is being packed', detail: 'Your order is being packed for dispatch. Parcel details will appear on your private order page once it is posted.' },
    on_hold: { title: 'Order on hold', status: 'Your order is on hold', detail: 'Your order is currently on hold. Please contact ELAM if you need more information; your private order page shows the current status.' },
    shipped: { title: 'Your order has been dispatched', status: 'Your order has been dispatched with India Post', detail: 'Your order has been marked as dispatched with India Post. Use your private order page to see the parcel details and latest updates.' },
    delivered: { title: 'Order marked as delivered', status: 'Your order has been marked as delivered', detail: 'Your order has been marked as delivered. If it has not reached you, please contact ELAM with your order reference.' },
  };
  return updates[event] || { title: 'Order update', status: 'Your order has been updated', detail: 'Your order has been updated. Your private order page shows its current payment and preparation status.' };
}

/** No externally loaded assets, tracking pixels, full addresses or staff bearer links. */
export function renderNotification(snapshot: NotificationSnapshot, audience: NotificationAudience,
  origin: string, event = snapshot.event_type): RenderedNotification {
  if (!validNotificationSnapshot(snapshot) || canonicalNotificationOrigin(origin) !== origin) {
    throw new Error('Invalid notification data.');
  }
  const s = snapshot;
  const copy = notificationCopy(s, event);
  const customer = audience === 'customer';
  const reference = s.reference;
  const total = money(s.total_paise);
  const paid = s.payment_status === 'paid';
  const payment = s.payment_status === 'refunded' ? 'Refund recorded'
    : s.payment_status === 'review' ? 'Under review'
      : paid ? 'Confirmed' : s.payment_status === 'expired' ? 'Payment window ended' : 'Awaiting confirmation';
  const path = s.payment_status === 'paid' || s.payment_status === 'refunded' ? 'track' : 'pay';
  const link = customer ? `${origin}/${path}/${s.ticket}` : `${origin}/admin/orders/${s.order_id}`;
  const linkLabel = customer ? 'View your private order page' : 'Open the order in the staff dashboard';
  const contact = `${origin}/contact`;
  const time = new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata',
  }).format(new Date(s.event_at)) + ' IST';
  const items = s.lines.map(line => `${line.quantity} × ${oneLine(line.product_name)} — ${oneLine(line.pack_name)} · ${money(line.quantity * line.unit_paise)}`);
  const article = s.article ? oneLine(s.article, 40) : '';
  const greeting = customer ? `Hello${oneLine(s.customer_name, 80) ? ' ' + oneLine(s.customer_name, 80) : ''},` : 'ELAM order alert';
  const paragraphs = customer ? [copy.detail] : [
    event === 'created' ? 'A new order request has been received. Check the payment status before starting fulfilment.' : copy.status + '.',
    'Open the authenticated staff dashboard to review the customer details and manage this order.',
  ];
  const heading = customer ? copy.title : (event === 'created' ? 'New order request' : copy.title);
  const subject = `ELAM ${reference} — ${heading}`;
  const footer = customer
    ? 'Keep this order link private: it gives access to your order details. For help, contact ELAM using the link below.'
    : 'Payment and order details are available after signing in to the staff dashboard.';
  const text = [greeting, '', `${heading} · ${reference}`, `Update recorded: ${time}`, '', ...paragraphs, '',
    'Order summary', ...items, `Items: ${money(s.subtotal_paise)}`, `Delivery: ${money(s.postage_paise)}`,
    `Order total: ${total}`, `Payment: ${payment}`, ...(article ? [`India Post tracking number: ${article}`] : []),
    '', `${linkLabel}: ${link}`, '', footer, ...(customer ? [`Contact ELAM: ${contact}`] : [])].join('\n');
  const e = escapeNotificationHtml;
  const rows = s.lines.map(line => `<tr><td style="padding:10px 0;border-bottom:1px solid #e6e3da">${e(String(line.quantity))} × ${e(oneLine(line.product_name))}<br><span style="color:#52605d">${e(oneLine(line.pack_name))}</span></td><td style="padding:10px 0;text-align:right;border-bottom:1px solid #e6e3da">${e(money(line.quantity * line.unit_paise))}</td></tr>`).join('');
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;background:#faf8f1;color:#173e3e;font-family:Arial,sans-serif;line-height:1.6"><main style="max-width:600px;margin:24px auto;padding:28px;background:#fff;border:1px solid #e6e3da;border-radius:12px"><p style="font-size:22px;font-weight:700;margin:0 0 24px">ELAM</p><p>${e(greeting)}</p><h1 style="font-size:25px;line-height:1.3">${e(heading)}</h1><p><strong>${e(reference)}</strong><br><span style="font-size:13px;color:#52605d">Update recorded: ${e(time)}</span></p>${paragraphs.map(p => `<p>${e(p)}</p>`).join('')}<h2 style="font-size:18px">Order summary</h2><table style="width:100%;border-collapse:collapse">${rows}<tr><td style="padding-top:12px">Items</td><td style="padding-top:12px;text-align:right">${e(money(s.subtotal_paise))}</td></tr><tr><td>Delivery</td><td style="text-align:right">${e(money(s.postage_paise))}</td></tr><tr><td><strong>Order total</strong></td><td style="text-align:right"><strong>${e(total)}</strong></td></tr></table><p>Payment: <strong>${e(payment)}</strong></p>${article ? `<p>India Post tracking number: <strong>${e(article)}</strong></p>` : ''}<p style="margin:24px 0"><a href="${e(link)}" style="display:inline-block;padding:12px 18px;border-radius:8px;background:#10575b;color:#fff;text-decoration:none">${e(linkLabel)}</a></p><p style="font-size:13px;color:#52605d">${e(footer)}</p>${customer ? `<p><a href="${e(contact)}" style="color:#10575b">Contact ELAM</a></p>` : ''}</main></body></html>`;
  // Keep the important status + staff link even when a large order is summarized.
  const shortItems = items.slice(0, 8).map(item => oneLine(item, 190)).join('\n')
    + (items.length > 8 ? `\n…and ${items.length - 8} more items` : '');
  const shortText = [`ELAM ${reference} — ${heading}`, `Update: ${time}`, `Status: ${copy.status}`,
    `Payment: ${payment}`, `Order total: ${total}`, '', shortItems,
    ...(article ? [`India Post tracking number: ${article}`] : []), '', `${linkLabel}: ${link}`].join('\n');
  const detail = customer ? (article ? `India Post: ${article}` : 'Parcel details will appear on your order page')
    : oneLine(s.lines.slice(0, 4).map(line => `${line.quantity} × ${line.product_name} (${line.pack_name})`).join('; ')
      + (s.lines.length > 4 ? '; more items in the dashboard' : ''), 350);
  return { subject, text, html, shortText, templateParameters: [reference, oneLine(copy.status, 180), total, detail, link] };
}
