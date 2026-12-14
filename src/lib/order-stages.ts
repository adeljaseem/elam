export const stageLabels = {
  received: 'Order received',
  confirmed: 'Order confirmed',
  preparing: 'Getting prepared',
  cooking: 'Cooking in progress',
  packing: 'Packing',
  on_hold: 'On hold',
  shipped: 'Shipped',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
} as const;
export type Stage = keyof typeof stageLabels;
export function knownStage(value: unknown): Stage {
  return typeof value === 'string' && Object.hasOwn(stageLabels, value) ? value as Stage : 'received';
}

/** Financial events are not fulfilment stages. Unknown events must never
 * imply that an order or payment was received. */
const paymentEventLabels: Record<string, string> = {
  created: 'Order placed',
  paid: 'Payment verified',
  payment_captured: 'Payment verified',
  payment_authorized: 'Payment authorised; confirmation pending',
  payment_failed: 'Payment attempt unsuccessful',
  payment_review: 'Payment under review',
  late_payment: 'Late payment under review',
  expired: 'Payment window ended',
  refunded: 'Refund recorded',
  refund_processed: 'Refund processed',
  refund_pending: 'Refund in progress',
  refund_failed: 'Refund needs attention',
};

export function orderEventLabel(event: unknown): string {
  if (typeof event !== 'string') return 'Order updated';
  if (Object.hasOwn(paymentEventLabels, event)) return paymentEventLabels[event];
  if (Object.hasOwn(stageLabels, event)) return stageLabels[event as Stage];
  return 'Order updated';
}

export function orderStatusLabel(payment: string, stage: string, expiresAt?: string | null, now = Date.now()): string {
  if (payment === 'refunded') return 'Refund recorded';
  if (payment === 'review') return stage === 'cancelled' ? 'Cancelled order · payment under review' : 'We’re reviewing your payment';
  if (stage === 'cancelled') return payment === 'paid' ? 'Cancelled order · payment needs attention' : 'Order cancelled';
  if (payment === 'paid') return Object.hasOwn(stageLabels, stage) ? stageLabels[stage as Stage] : 'Payment verified';
  if (payment === 'expired' || (payment === 'pending' && expiresAt && Date.parse(expiresAt) <= now)) return 'Payment window ended';
  if (payment === 'failed') return 'Payment attempt unsuccessful';
  return 'Awaiting payment confirmation';
}
export function timeInKerala(value: string) {
  return new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata',
  }).format(new Date(value)) + ' IST';
}
