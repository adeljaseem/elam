import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  checkoutDetails, checkoutDetailsLifetimeMs, clearPendingCheckout, pendingCheckoutForm,
  pendingCheckoutKey, readPendingCheckout, recoveryOnlyRecord, validCheckoutQuote, type PendingCheckout,
} from '../src/lib/checkout-session';

const now = 1_800_000_000_000;
const attempt = 'eyJvcGVyYXRpb24iOiJmaXh0dXJlIn0.' + 'A'.repeat(43);
function pending(): PendingCheckout {
  return { version: 1, createdAt: now, quote: { subtotal: 8000, postage: 2000, total: 10000, attempt },
    details: { name: 'Fixture Customer', phone: '9000000000', email: '', address1: 'Fixture House', address2: '', city: 'Kodur', state: 'Kerala', pin: '676504' } };
}

test('a serialized in-flight checkout restores the same signed attempt and frozen delivery payload after reload', () => {
  const source = new FormData();
  for (const [key, value] of Object.entries(pending().details)) source.set(key, value);
  const saved = { ...pending(), details: checkoutDetails(source) };
  const raw = JSON.stringify(saved);
  source.set('name', 'A different customer');
  source.set('pin', '682001');
  const restored = readPendingCheckout(raw, now + 1000);
  assert.equal(restored.kind, 'retry');
  if (restored.kind !== 'retry') throw Error('Expected a retry record');
  const retry = pendingCheckoutForm(restored.pending);
  assert.equal(retry.get('attempt'), attempt);
  assert.equal(retry.get('name'), 'Fixture Customer');
  assert.equal(retry.get('pin'), '676504');
  assert.equal(retry.get('expected_total'), '10000');
  assert.deepEqual(Object.fromEntries(retry), Object.fromEntries(pendingCheckoutForm(saved)));
});

test('expired personal details become reference-only recovery instead of unlocking a new order', () => {
  const state = readPendingCheckout(JSON.stringify(pending()), now + checkoutDetailsLifetimeMs + 1);
  assert.equal(state.kind, 'recover');
  if (state.kind !== 'recover') throw Error('Expected recovery-only state');
  assert.equal(state.attempt, attempt);
  const cleaned = recoveryOnlyRecord(state);
  assert.doesNotMatch(cleaned, /Fixture House|9000000000|Fixture Customer|details|subtotal/);
  const reloaded = readPendingCheckout(cleaned, now + checkoutDetailsLifetimeMs + 2);
  assert.equal(reloaded.kind, 'recover');
  assert.notEqual(reloaded.kind, 'none');
});

test('missing storage is fresh but malformed or overly old uncertain storage never silently becomes a fresh checkout', () => {
  assert.equal(readPendingCheckout(null, now).kind, 'none');
  for (const raw of ['{}', 'not-json', JSON.stringify({ ...pending(), details: {} }), JSON.stringify({ ...pending(), createdAt: now + 70_000 })]) {
    assert.equal(readPendingCheckout(raw, now).kind, 'invalid');
  }
  assert.equal(readPendingCheckout(JSON.stringify(pending()), now + 8 * 24 * 60 * 60 * 1000).kind, 'recover');
});

test('client quote validation refuses missing proof, noninteger totals and inconsistent price arithmetic', () => {
  assert.equal(validCheckoutQuote(pending().quote), true);
  assert.equal(validCheckoutQuote({ ...pending().quote, attempt: 'not-a-proof' }), false);
  assert.equal(validCheckoutQuote({ ...pending().quote, total: 10000.5 }), false);
  assert.equal(validCheckoutQuote({ ...pending().quote, postage: 1 }), false);
  assert.equal(validCheckoutQuote({ ...pending().quote, total: NaN }), false);
});

test('optional WhatsApp choice survives a checkout retry without opting in an older saved record', () => {
  const form = new FormData();
  for (const [key, value] of Object.entries(pending().details)) if (typeof value === 'string') form.set(key, value);
  assert.equal(checkoutDetails(form).whatsapp_updates, '');
  form.set('whatsapp_updates', 'on');
  const saved = { ...pending(), details: checkoutDetails(form) };
  const restored = readPendingCheckout(JSON.stringify(saved), now);
  assert.equal(restored.kind, 'retry');
  if (restored.kind === 'retry') assert.equal(pendingCheckoutForm(restored.pending).get('whatsapp_updates'), 'on');
  assert.equal(readPendingCheckout(JSON.stringify(pending()), now).kind, 'retry');
  const malicious = { ...pending(), details: { ...pending().details, whatsapp_updates: true } };
  assert.equal(readPendingCheckout(JSON.stringify(malicious), now).kind, 'invalid');
});

test('confirming one checkout cannot erase a different unresolved attempt in the tab', () => {
  const values = new Map<string, string>();
  const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value), removeItem: (key: string) => values.delete(key) };
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: storage });
  try {
    const current = { ...pending(), createdAt: Date.now() };
    values.set(pendingCheckoutKey, JSON.stringify(current));
    clearPendingCheckout('another-attempt');
    assert.ok(values.has(pendingCheckoutKey));
    clearPendingCheckout(attempt);
    assert.equal(values.has(pendingCheckoutKey), false);
  } finally {
    if (previous) Object.defineProperty(globalThis, 'sessionStorage', previous);
    else Reflect.deleteProperty(globalThis, 'sessionStorage');
  }
});
