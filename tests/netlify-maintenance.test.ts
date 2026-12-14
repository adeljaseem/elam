import test from 'node:test';
import assert from 'node:assert/strict';
import { dispatchPayments, workPayments } from '../netlify/lib/payment-maintenance';

const secret = 'synthetic-maintenance-secret-' + 'x'.repeat(32);
const env = {
  SITE_URL: 'https://elam-fixture.netlify.app', ELAM_MAINTENANCE_DRIVER: 'netlify', ELAM_RUN_MAINTENANCE: 'false',
  ELAM_MAINTENANCE_SECRET: secret, SUPABASE_URL: 'https://fixture.supabase.co', SUPABASE_SECRET_KEY: 'synthetic-server-key',
  RAZORPAY_KEY_ID: 'rzp_test_Fixture12345', RAZORPAY_KEY_SECRET: 'synthetic-provider-key', RAZORPAY_WEBHOOK_SECRET: 'w'.repeat(64),
};
const context = { deploy: { context: 'production', published: true }, site: { url: env.SITE_URL } };
const request = () => new Request(env.SITE_URL + '/.netlify/functions/elam-payment-worker', {
  method: 'POST', headers: { Authorization: 'Bearer ' + secret },
});
const scheduled = () => new Request(env.SITE_URL + '/.netlify/functions/elam-payment-dispatch', { method: 'POST' });

function fixture({ due = true, providerFailure = false, mode = 'test', paymentStatus = 'captured', dispatchStatus = 202 } = {}) {
  let state = due ? 'pending' : 'done';
  let retryDue = true;
  let lease = '';
  let stock = 5;
  let applied = false;
  let releaseCalls = 0;
  const calls: { url: URL; init: RequestInit }[] = [];
  const logs: string[] = [];
  const finished: Record<string, unknown>[] = [];
  const job = { event_key: 'webhook:test:fixture', payload_hash: 'a'.repeat(64), payment_id: 'pay_Fixture12345', mode };
  const order = { id: '11111111-1111-4111-8111-111111111111', gateway_order_id: 'order_Fixture12345',
    payment_provider: 'razorpay', gateway_mode: 'test', total_paise: 10_000, revision: 1, payment_status: 'pending' };
  const transport: typeof fetch = async (input, init = {}) => {
    const url = new URL(String(input)); calls.push({ url, init });
    const body = init.body ? JSON.parse(String(init.body)) : {};
    if (url.hostname === 'fixture.supabase.co') {
      assert.equal(new Headers(init.headers).get('apikey'), env.SUPABASE_SECRET_KEY);
      if (url.pathname.endsWith('/elam_upi_release_expired')) { releaseCalls++; return Response.json(1); }
      if (url.pathname.endsWith('/elam_razorpay_inbox')) {
        assert.equal(url.searchParams.get('select'), 'event_key');
        assert.equal(url.searchParams.get('limit'), '1');
        assert.match(url.searchParams.get('or') || '', /state.eq.processing,lease_until.lte/);
        return Response.json(state === 'pending' && retryDue ? [{ event_key: job.event_key }] : []);
      }
      if (url.pathname.endsWith('/elam_gateway_inbox_claim')) {
        if (state !== 'pending' || !retryDue) return Response.json(null);
        state = 'processing'; lease = body.p_lease; return Response.json(job);
      }
      if (url.pathname.endsWith('/elam_gateway_inbox_finish')) {
        finished.push(body);
        if (body.p_lease === lease) { state = body.p_success ? 'done' : 'pending'; retryDue = false; }
        return new Response(null, { status: 204 });
      }
      if (url.pathname.endsWith('/elam_upi_orders')) return Response.json([order]);
      if (url.pathname.endsWith('/elam_gateway_apply')) {
        if (body.p_status === 'captured' && !applied) { stock--; applied = true; }
        return Response.json(body.p_status === 'captured' ? 'paid' : 'pending');
      }
    }
    if (url.hostname === 'api.razorpay.com') {
      if (providerFailure) return new Response('sensitive-provider-response', { status: 503 });
      if (url.pathname.endsWith('/refunds')) return Response.json({ items: [] });
      return Response.json({ id: job.payment_id, order_id: order.gateway_order_id, amount: order.total_paise,
        currency: 'INR', status: paymentStatus, captured: paymentStatus === 'captured', amount_refunded: 0 });
    }
    if (url.origin === env.SITE_URL && url.pathname === '/.netlify/functions/elam-payment-worker') {
      assert.equal(init.method, 'POST'); assert.equal(init.redirect, 'error');
      assert.equal(new Headers(init.headers).get('authorization'), 'Bearer ' + secret);
      return new Response(null, { status: dispatchStatus });
    }
    throw Error('Unexpected fixture request');
  };
  return { calls, logs, finished, transport, options: { env, transport, log: (line: string) => logs.push(line) },
    get state() { return state; }, get stock() { return stock; }, get releaseCalls() { return releaseCalls; },
    retry() { retryDue = true; }, };
}

test('Netlify dispatcher releases stock and avoids invoking a worker when the durable queue is empty', async () => {
  const f = fixture({ due: false });
  assert.equal((await dispatchPayments(scheduled(), context, f.options)).status, 204);
  assert.equal(f.releaseCalls, 1); assert.equal(f.calls.length, 2);
  assert.match(f.logs[0], /queue=empty/);
});

test('Netlify dispatcher sends the credential only to its trusted deployment origin for due work', async () => {
  const f = fixture();
  assert.equal((await dispatchPayments(scheduled(), context, f.options)).status, 204);
  assert.equal(f.calls.length, 3);
  assert.equal(f.calls[2].url.origin, context.site.url);
  assert.equal(f.calls[2].init.redirect, 'error');
  assert.equal(f.state, 'pending', 'a 202 invocation is not a paid order or a queue claim');
  assert.ok(!f.logs.join(' ').includes(secret));
});

test('Netlify context, published deployment, driver and canonical origin guards prevent background side effects', async () => {
  const cases = [
    { c: { ...context, deploy: { context: 'deploy-preview', published: false } }, e: env },
    { c: { ...context, deploy: { context: 'branch-deploy', published: true } }, e: env },
    { c: { ...context, deploy: { context: 'production', published: false } }, e: env },
    { c: {}, e: env },
    { c: context, e: { ...env, ELAM_MAINTENANCE_DRIVER: 'node' } },
    { c: context, e: { ...env, ELAM_RUN_MAINTENANCE: 'true' } },
    { c: context, e: { ...env, SITE_URL: 'https://unrelated.example.org' } },
    { c: context, e: { ...env, SITE_URL: 'https://user:password@elam-fixture.netlify.app' } },
    { c: context, e: { ...env, SITE_URL: env.SITE_URL + '/path' } },
    { c: { ...context, site: { url: 'http://elam-fixture.netlify.app' } }, e: { ...env, SITE_URL: 'http://elam-fixture.netlify.app' } },
  ];
  for (const { c, e } of cases) {
    const f = fixture(); const options = { ...f.options, env: e };
    assert.equal((await dispatchPayments(scheduled(), c, options)).status, 204);
    assert.equal((await workPayments(request(), c, options)).status, 204);
    assert.equal(f.calls.length, 0);
  }
});

test('Netlify worker rejects missing or wrong bearer secrets before touching private data', async () => {
  for (const token of ['', 'Bearer wrong', 'Bearer ' + secret.replace('x', 'y')]) {
    const f = fixture(); const req = new Request(env.SITE_URL, { method: 'POST', headers: { Authorization: token } });
    assert.equal((await workPayments(req, context, f.options)).status, 401);
    assert.equal(f.calls.length, 0);
  }
  const f = fixture();
  assert.equal((await workPayments(new Request(env.SITE_URL), context, f.options)).status, 401);
  assert.equal(f.calls.length, 0);
});

test('Netlify duplicate workers share SQL leases and only captured verified payments apply once', async () => {
  const f = fixture();
  const results = await Promise.all([workPayments(request(), context, f.options), workPayments(request(), context, f.options)]);
  assert.deepEqual(results.map(r => r.status), [204, 204]);
  assert.equal(f.stock, 4); assert.equal(f.state, 'done'); assert.equal(f.finished.length, 1);
  await workPayments(request(), context, f.options);
  assert.equal(f.stock, 4);
  assert.equal(f.calls.filter(call => call.url.pathname.endsWith('/elam_gateway_apply')).length, 1);
  const authorized = fixture({ paymentStatus: 'authorized' });
  await workPayments(request(), context, authorized.options);
  assert.equal(authorized.stock, 5, 'an authorization must not deduct stock as a captured payment');
});

test('Netlify provider failure and mode mismatch retain retryable jobs without leaking errors', async () => {
  for (const f of [fixture({ providerFailure: true }), fixture({ mode: 'live' })]) {
    await assert.rejects(() => workPayments(request(), context, f.options), /Saved jobs remain available for retry/);
    assert.equal(f.stock, 5); assert.equal(f.state, 'pending');
    assert.equal(f.finished[0].p_success, false);
    assert.ok(['provider_unavailable', 'payment_verification_unavailable', 'mode_mismatch'].includes(String(f.finished[0].p_error)));
    assert.ok(!JSON.stringify(f.logs).includes('sensitive-provider-response'));
    assert.ok(!JSON.stringify(f.logs).includes(secret));
    assert.equal((await workPayments(request(), context, f.options)).status, 204, 'SQL retry delay is respected');
  }
});

test('Netlify stock cleanup still works for manual UPI, and missing gateway keys do not claim saved gateway jobs', async () => {
  const incomplete = { ...env, RAZORPAY_KEY_ID: '', RAZORPAY_KEY_SECRET: '', RAZORPAY_WEBHOOK_SECRET: '' };
  const manual = fixture({ due: false });
  assert.equal((await dispatchPayments(scheduled(), context, { ...manual.options, env: incomplete })).status, 204);
  assert.equal(manual.releaseCalls, 1);
  const queued = fixture();
  assert.equal((await dispatchPayments(scheduled(), context, { ...queued.options, env: incomplete })).status, 503);
  assert.equal(queued.releaseCalls, 1); assert.equal(queued.calls.length, 2);
  assert.equal((await workPayments(request(), context, { ...queued.options, env: incomplete })).status, 503);
  assert.equal(queued.calls.length, 2); assert.equal(queued.state, 'pending');
});

test('Netlify dispatch rejects redirects and times out its bounded concurrent work', async () => {
  const redirect = fixture({ dispatchStatus: 302 });
  assert.equal((await dispatchPayments(scheduled(), context, redirect.options)).status, 503);
  assert.equal(redirect.state, 'pending');
  let aborted = 0;
  const transport: typeof fetch = async (_input, init) => new Promise((_resolve, reject) => {
    const fail = () => { aborted++; reject(new DOMException('Aborted', 'AbortError')); };
    if (init?.signal?.aborted) fail(); else init?.signal?.addEventListener('abort', fail, { once: true });
  });
  const start = Date.now();
  const result = await dispatchPayments(scheduled(), context, { env, transport, log: () => {}, deadlineMs: 20 });
  assert.equal(result.status, 503); assert.equal(aborted, 2);
  assert.ok(Date.now() - start < 1000);
});
