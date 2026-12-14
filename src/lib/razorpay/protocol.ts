import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

export type RazorpayOrder = { id: string; amount: number; currency: string; receipt: string; status: string; notes?: Record<string, string> };
export type RazorpayPayment = { id: string; order_id: string; amount: number; currency: string; status: string; captured: boolean; amount_refunded?: number };
export type RazorpayRefund = { id: string; payment_id: string; amount: number; status: string };
export const providerOrderPattern = /^order_[A-Za-z0-9]{6,80}$/;
export const providerPaymentPattern = /^pay_[A-Za-z0-9]{6,80}$/;
export const providerRefundPattern = /^rfnd_[A-Za-z0-9]{6,80}$/;

export class GatewayIntegrityError extends Error {}

export function validSignature(message: string | Uint8Array, signature: string, secret: string) {
  if (!/^[0-9a-f]{64}$/i.test(signature) || !secret) return false;
  const expected = createHmac('sha256', secret).update(message).digest();
  const received = Buffer.from(signature, 'hex');
  return received.length === expected.length && timingSafeEqual(received, expected);
}
export function validCheckoutSignature(storedOrder: string, payment: string, signature: string, secret: string) {
  return providerOrderPattern.test(storedOrder) && providerPaymentPattern.test(payment) &&
    validSignature(storedOrder + '|' + payment, signature, secret);
}
export function digest(value: string | Uint8Array) { return createHash('sha256').update(value).digest('hex'); }
export function gatewayReceipt(id: string) { return 'elam_' + id.replaceAll('-', ''); }
export function assertProviderOrder(order: RazorpayOrder, expected: { id: string; total_paise: number }) {
  if (!order || !providerOrderPattern.test(order.id) || order.amount !== expected.total_paise || order.currency !== 'INR' ||
    order.receipt !== gatewayReceipt(expected.id) || order.notes?.elam_order_id !== expected.id) {
    throw new GatewayIntegrityError('The provider order does not match this ELAM order.');
  }
}
export function assertProviderPayment(payment: RazorpayPayment, expected: { gateway_order_id: string | null; total_paise: number }) {
  if (!payment || !expected.gateway_order_id || !providerOrderPattern.test(expected.gateway_order_id) ||
    !providerOrderPattern.test(payment.order_id) || !providerPaymentPattern.test(payment.id) || payment.order_id !== expected.gateway_order_id ||
    payment.amount !== expected.total_paise || payment.currency !== 'INR' ||
    !['created', 'authorized', 'captured', 'refunded', 'failed'].includes(payment.status)) {
    throw new GatewayIntegrityError('The provider payment does not match this ELAM order.');
  }
  if (['captured', 'refunded'].includes(payment.status) && payment.captured !== true) {
    throw new GatewayIntegrityError('The provider has not confirmed capture.');
  }
}
