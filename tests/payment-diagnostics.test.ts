import test from 'node:test';
import assert from 'node:assert/strict';
import { GatewayError, RazorpayClient } from '../src/lib/razorpay/client';
import { paymentDiagnostic, paymentErrorReply, describeGatewayError } from '../src/lib/razorpay/diagnostics';
import { assertGatewayMode } from '../src/lib/razorpay/mode';
import { GatewayIntegrityError } from '../src/lib/razorpay/protocol';
import { FormError } from '../src/lib/form-error';

const privateData = 'private-key-and-customer-details-not-for-output';
const payload = { amount: 10000, currency: 'INR' as const, receipt: 'elam_fixture', notes: { elam_order_id: 'fixture' } };

test('provider HTTP failures retain a safe category and operation without retaining the response body', async () => {
  const cases = [
    [400, 'request', 'ELAM-RAZORPAY-REQUEST', true],
    [401, 'authentication', 'ELAM-RAZORPAY-AUTH', true],
    [403, 'access', 'ELAM-RAZORPAY-ACCESS', true],
    [404, 'request', 'ELAM-RAZORPAY-REQUEST', true],
    [408, 'timeout', 'ELAM-RAZORPAY-TIMEOUT', false],
    [409, 'request', 'ELAM-RAZORPAY-REQUEST', false],
    [429, 'rate_limit', 'ELAM-RAZORPAY-LIMIT', true],
    [500, 'unavailable', 'ELAM-RAZORPAY-SERVICE', false],
    [503, 'unavailable', 'ELAM-RAZORPAY-SERVICE', false],
  ] as const;
  for (const [status, kind, code, retrySafe] of cases) {
    let calls = 0;
    const api = new RazorpayClient('rzp_test_Fixture12345', privateData, async () => {
      calls++;
      return Response.json({ error: { description: privateData } }, { status });
    });
    await assert.rejects(() => api.createOrder(payload), (error: unknown) => {
      assert(error instanceof GatewayError);
      assert.equal(error.kind, kind);
      assert.equal(error.status, status);
      assert.equal(paymentDiagnostic(error, 'order', 'test').providerStatus, status);
      assert.equal(error.operation, 'order_create');
      assert.equal(error.retrySafe, retrySafe);
      assert.equal(paymentErrorReply(error, 'order').body.code, code);
      assert.match(paymentErrorReply(error, 'order').body.message, /^Secure checkout could not open/);
      assert.doesNotMatch(paymentErrorReply(error, 'order').body.message, /RAZORPAY_KEY_SECRET/);
      const outputs = [error.stack, JSON.stringify(error), JSON.stringify(paymentErrorReply(error, 'order')),
        JSON.stringify(paymentDiagnostic(error, 'order', 'test')), JSON.stringify(describeGatewayError(error))];
      for (const output of outputs) assert.equal(output?.includes(privateData), false);
      return true;
    });
    assert.equal(calls, 1, 'No automatic retry of an order-creation request');
  }
});

test('transport, timeout and invalid JSON failures stay uncertain with distinct codes', async t => {
  for (const [kind, transport] of [
    ['network', async () => { throw new Error(privateData); }],
    ['response', async () => new Response('invalid-json-' + privateData)],
  ] as const) {
    const api = new RazorpayClient('rzp_test_Fixture12345', privateData, transport);
    await assert.rejects(() => api.createOrder(payload), (error: unknown) => {
      assert(error instanceof GatewayError);
      assert.equal(error.kind, kind);
      assert.equal(error.retrySafe, false);
      assert.equal(paymentDiagnostic(error, 'order', 'test').providerStatus, kind === 'network' ? null : 200);
      assert.equal(JSON.stringify(paymentDiagnostic(error, 'order', 'live')).includes(privateData), false);
      return true;
    });
  }
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let calls = 0;
  const api = new RazorpayClient('rzp_test_Fixture12345', privateData, async () => {
    calls++;
    return new Promise<Response>(() => {});
  });
  const result = assert.rejects(() => api.createOrder(payload), (error: unknown) => {
    assert(error instanceof GatewayError);
    assert.equal(error.kind, 'timeout');
    assert.equal(paymentDiagnostic(error, 'order', 'test').providerStatus, null);
    assert.equal(error.retrySafe, false);
    assert.equal(paymentErrorReply(error, 'order').body.code, 'ELAM-RAZORPAY-TIMEOUT');
    return true;
  });
  t.mock.timers.tick(12_001);
  await result;
  assert.equal(calls, 1);
});

test('connection probe makes one read-only request and returns no provider records', async () => {
  let calls = 0;
  const api = new RazorpayClient('rzp_live_Fixture12345', privateData, async (url, init) => {
    calls++;
    assert.equal(String(url), 'https://api.razorpay.com/v1/orders?count=1');
    assert.equal(init?.method, 'GET');
    assert.equal(init?.body, undefined);
    assert.equal(init?.cache, 'no-store');
    return Response.json({ items: [{ customer: privateData }] });
  });
  assert.equal(await api.checkConnection(), undefined);
  assert.equal(calls, 1);
  for (const data of [null, {}, { items: null }, { items: false }]) {
    const malformed = new RazorpayClient('rzp_test_Fixture12345', privateData, async () => Response.json(data));
    await assert.rejects(() => malformed.checkConnection(), (error: unknown) => {
      assert(error instanceof GatewayError);
      assert.equal(error.kind, 'response');
      assert.equal(error.operation, 'connection_check');
      return true;
    });
  }
});

test('public errors and server diagnostics never echo arbitrary exception fields or reveal configuration', () => {
  for (const error of [new Error(privateData), new GatewayIntegrityError(privateData),
    Object.assign(new GatewayError(false, 401, 'authentication', 'order_create'), { message: privateData, cause: privateData })]) {
    for (const operation of ['order', 'verify', 'status', 'webhook', 'connection'] as const) {
      const reply = paymentErrorReply(error, operation);
      assert.equal(reply.status, 503);
      assert.match(reply.body.message, /do not pay again/);
      const log = paymentDiagnostic(error, operation, privateData);
      assert.equal(log.mode, 'unconfigured');
      assert.equal(JSON.stringify([reply, log]).includes(privateData), false);
    }
  }
  assert.equal(paymentErrorReply(new GatewayIntegrityError('mismatch'), 'verify').body.code, 'ELAM-PAYMENT-MISMATCH');
  const form = new FormError('Invalid order.', 404);
  assert.deepEqual(paymentErrorReply(form, 'order'), { status: 404, body: { message: 'Invalid order.' } });
});

test('mode changes preserve old orders and block mismatched payments with a useful explanation', () => {
  for (const mode of ['test', 'live'] as const) {
    assert.doesNotThrow(() => assertGatewayMode({ payment_provider: 'razorpay', gateway_mode: mode }, mode));
  }
  const oldTest = { payment_provider: 'razorpay', gateway_mode: 'test' };
  assert.throws(() => assertGatewayMode(oldTest, 'live'), (error: unknown) => {
    assert(error instanceof FormError);
    assert.equal(error.status, 409);
    assert.equal(error.code, 'ELAM-RAZORPAY-MODE');
    assert.match(error.message, /earlier test order/);
    return true;
  });
  assert.deepEqual(oldTest, { payment_provider: 'razorpay', gateway_mode: 'test' });
  for (const order of [{ payment_provider: 'razorpay', gateway_mode: 'live' }, { payment_provider: 'manual_upi', gateway_mode: null }]) {
    assert.throws(() => assertGatewayMode(order, 'test'), (error: unknown) => {
      assert(error instanceof FormError);
      assert.equal(error.code, 'ELAM-RAZORPAY-MODE');
      assert.match(error.message, /do not pay again/);
      assert.doesNotMatch(error.message, /new order/);
      return true;
    });
  }
});
