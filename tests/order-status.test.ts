import { test } from 'node:test';
import assert from 'node:assert/strict';
import { orderEventLabel, orderStatusLabel } from '../src/lib/order-stages';

test('cancelled and expired orders do not look like pending bank verification', () => {
  assert.equal(orderStatusLabel('expired', 'cancelled'), 'Order cancelled');
  assert.equal(orderStatusLabel('expired', 'received'), 'Payment window ended');
  assert.equal(orderStatusLabel('pending', 'received', '2026-01-01T00:00:00Z', Date.parse('2026-01-01T01:00:00Z')), 'Payment window ended');
  assert.equal(orderStatusLabel('pending', 'received', '2026-01-01T02:00:00Z', Date.parse('2026-01-01T01:00:00Z')), 'Awaiting payment confirmation');
});

test('late credit and refund states remain distinct from fulfilment status', () => {
  assert.equal(orderStatusLabel('review', 'cancelled'), 'Cancelled order · payment under review');
  assert.equal(orderStatusLabel('paid', 'cancelled'), 'Cancelled order · payment needs attention');
  assert.equal(orderStatusLabel('refunded', 'cancelled'), 'Refund recorded');
  assert.equal(orderStatusLabel('paid', 'packing'), 'Packing');
});

test('financial timeline events never fall back to Order received', () => {
  assert.equal(orderEventLabel('payment_review'), 'Payment under review');
  assert.equal(orderEventLabel('refunded'), 'Refund recorded');
  assert.equal(orderEventLabel('expired'), 'Payment window ended');
  assert.equal(orderEventLabel('paid'), 'Payment verified');
  assert.equal(orderEventLabel('future_event'), 'Order updated');
  assert.equal(orderEventLabel('packing'), 'Packing');
});
