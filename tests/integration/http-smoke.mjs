// Actual Next route handlers + real migrations + isolated loopback provider fixture.
// Run after the production build. Relevant application credentials are replaced
// with fixture values; external server fetches are blocked by the test hook.
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, writeFile, access } from 'node:fs/promises';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { fixtureConfig as cfg, project, startFixture } from './fixture.mjs';

const outputDir = fileURLToPath(new URL('../../test-results/integration/', import.meta.url));
await mkdir(outputDir, { recursive: true });
await access(project + '.next/BUILD_ID');
const fixture = await startFixture();
const portProbe = net.createServer();
await new Promise(resolve => portProbe.listen(0, '127.0.0.1', resolve));
const port = portProbe.address().port;
await new Promise(resolve => portProbe.close(resolve));
const origin = 'http://127.0.0.1:' + port;
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(SUPABASE|ELAM|RAZORPAY|SHOPIFY|NEXT_PUBLIC)_|^(SITE_URL|ENABLE_CHECKOUT|NODE_OPTIONS)$/.test(key)));
Object.assign(env, {
  NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1', SITE_URL: origin, ENABLE_CHECKOUT: 'true',
  SUPABASE_URL: fixture.origin, SUPABASE_PUBLISHABLE_KEY: cfg.publicKey, SUPABASE_SECRET_KEY: cfg.serviceKey,
  ELAM_BAG_SECRET: cfg.bagSecret, ELAM_MAINTENANCE_SECRET: cfg.maintenanceSecret,
  ELAM_PAYMENT_PROVIDER: 'razorpay', RAZORPAY_KEY_ID: cfg.keyId, RAZORPAY_KEY_SECRET: cfg.keySecret,
  ELAM_MERCHANT_UPI_ID: '', ELAM_UPI_PAYEE_NAME: '',
  RAZORPAY_WEBHOOK_SECRET: cfg.webhookSecret, ELAM_QA_FIXTURE_ORIGIN: fixture.origin,
});
const log = createWriteStream(outputDir + '/next.log');
const child = spawn(process.execPath, ['--import', fileURLToPath(new URL('./fetch-hook.mjs', import.meta.url)),
  project + 'node_modules/next/dist/bin/next', 'start', '--hostname', '127.0.0.1', '--port', String(port)], {
  cwd: project, env, stdio: ['ignore', 'pipe', 'pipe'],
});
child.stdout.pipe(log); child.stderr.pipe(log);
const results = [];
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(test, timeout = 15_000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) { if (await test()) return; await wait(40); }
  throw Error('Timed out awaiting fixture condition');
}
async function check(name, task) {
  const started = Date.now();
  try { await task(); results.push({ name, passed: true, ms: Date.now() - started }); console.log('PASS ' + name); }
  catch (error) { results.push({ name, passed: false, ms: Date.now() - started, error: error.stack || String(error) }); console.error('FAIL ' + name); throw error; }
}
function customer() {
  const cookies = new Map();
  return {
    cookies,
    async request(path, options = {}) {
      const headers = { Accept: 'application/json', Origin: origin, ...(cookies.size ? { Cookie: [...cookies].map(([k, v]) => k + '=' + v).join('; ') } : {}), ...options.headers };
      const response = await fetch(origin + path, { redirect: 'manual', ...options, headers });
      for (const value of response.headers.getSetCookie()) { const [pair] = value.split(';'); const index = pair.indexOf('='); cookies.set(pair.slice(0, index), pair.slice(index + 1)); }
      const raw = await response.text(); let data; try { data = JSON.parse(raw); } catch { data = raw; }
      return { status: response.status, data, headers: response.headers };
    },
    form(path, input, options = {}) { return this.request(path, { method: 'POST', body: new URLSearchParams(input), ...options }); },
    json(path, input, options = {}) { return this.request(path, { method: 'POST', body: JSON.stringify(input), ...options, headers: { 'Content-Type': 'application/json', ...options.headers } }); },
  };
}
let buyerCounter = 0;
async function newCheckout() {
  const client = customer();
  const added = await client.form('/api/bag/add', { handle: 'fixture-pickle', variant: cfg.pack, quantity: '1' });
  assert.equal(added.status, 200, JSON.stringify(added.data));
  const quoted = await client.form('/api/checkout/quote', { pin: '676504' });
  assert.equal(quoted.status, 200, JSON.stringify(quoted.data));
  assert.equal(quoted.data.total, 8500);
  const fields = { attempt: quoted.data.attempt, pin: '676504', name: 'Fixture HTTP Customer', phone: String(9876500000 + ++buyerCounter),
    address1: '10 Test Street', address2: '', city: 'Kodur', email: '' };
  const placed = await client.form('/api/checkout/place', fields);
  assert.equal(placed.status, 200, JSON.stringify(placed.data));
  assert.match(placed.data.next, /^\/pay\/[a-f0-9-]{36}$/);
  const ticket = placed.data.next.slice('/pay/'.length);
  return { client, fields, ticket, quoted: quoted.data, placed: placed.data };
}
async function unplacedCheckout() {
  const client = customer();
  const added = await client.form('/api/bag/add', { handle: 'fixture-pickle', variant: cfg.pack, quantity: '1' });
  assert.equal(added.status, 200, JSON.stringify(added.data));
  const quoted = await client.form('/api/checkout/quote', { pin: '676504' });
  assert.equal(quoted.status, 200, JSON.stringify(quoted.data));
  assert.equal(quoted.data.total, 8500);
  const fields = { attempt: quoted.data.attempt, pin: '676504', name: 'Fixture Recovery Customer', phone: String(9876500000 + ++buyerCounter),
    address1: '20 Recovery Street', address2: '', city: 'Kodur', email: '' };
  return { client, fields, quoted: quoted.data };
}
function checkoutOperation(attempt) { return JSON.parse(Buffer.from(attempt.split('.')[0], 'base64url').toString('utf8')).operation; }
async function orderCount() { return (await fixture.db.query('select count(*)::int as count from public.elam_upi_orders')).rows[0].count; }
async function retiredCount(operation) {
  return (await fixture.db.query('select count(*)::int as count from public.elam_checkout_retired where client_operation=$1', [operation])).rows[0].count;
}
async function assertSingleRecoveredPlacement(checkout, before) {
  const placed = await checkout.client.form('/api/checkout/place', checkout.fields);
  assert.equal(placed.status, 200, JSON.stringify(placed.data));
  assert.match(placed.data.next, /^\/pay\/[a-f0-9-]{36}$/);
  const replay = await checkout.client.form('/api/checkout/place', checkout.fields);
  assert.equal(replay.status, 200, JSON.stringify(replay.data));
  assert.equal(replay.data.next, placed.data.next);
  assert.equal(await orderCount(), before.orders + 1);
  assert.deepEqual(await stock(), { stock_on_hand: before.stock.stock_on_hand, reserved: before.stock.reserved + 1 });
  assert.equal((await orderFor(placed.data.next.slice('/pay/'.length))).client_operation, checkoutOperation(checkout.fields.attempt));
  return placed;
}
async function gateway(checkout) {
  const result = await checkout.client.json('/api/payments/razorpay/order', { ticket: checkout.ticket });
  assert.equal(result.status, 200, JSON.stringify(result.data));
  assert.match(result.data.orderId, /^order_/); assert.equal(result.data.amount, 8500); assert.equal(result.data.mode, 'test');
  return result.data;
}
async function orderFor(ticket) { return (await fixture.db.query('select * from public.elam_upi_orders where ticket=$1', [ticket])).rows[0]; }
async function stock() { return (await fixture.db.query('select stock_on_hand,reserved from public.elam_packs where id=$1', [cfg.pack])).rows[0]; }
function signature(orderId, paymentId) { return createHmac('sha256', cfg.keySecret).update(orderId + '|' + paymentId).digest('hex'); }
async function webhook(event, id, { signatureValid = true } = {}) {
  const raw = JSON.stringify(event);
  const signed = signatureValid ? createHmac('sha256', cfg.webhookSecret).update(raw).digest('hex') : '0'.repeat(64);
  return customer().request('/api/payments/razorpay/webhook', { method: 'POST', body: raw, headers: { 'Content-Type': 'application/json', 'x-razorpay-signature': signed, 'x-razorpay-event-id': id } });
}
async function queueDone(key) { await until(async () => (await fixture.db.query('select state from public.elam_razorpay_inbox where event_key=$1', [key])).rows[0]?.state === 'done'); }
function assertPrivatePaymentValuesAbsent(data) {
  const serialized = JSON.stringify(data);
  for (const value of [cfg.keyId, cfg.keySecret, cfg.webhookSecret, cfg.serviceKey, cfg.bagSecret, cfg.maintenanceSecret,
    cfg.providerErrorMarker, 'Fixture private customer details']) {
    assert.equal(serialized.includes(value), false, 'Payment diagnostic returned a private fixture value');
  }
}
async function paymentState() {
  return { orders: await orderCount(), providerOrders: fixture.providerOrders.size, providerCreates: fixture.createRequests,
    payments: fixture.payments.size, refunds: fixture.refunds.size, stock: await stock() };
}
let browserResults = [];
let failure = null;
try {
  await until(async () => { if (child.exitCode !== null) throw Error('Next stopped before ready; see next.log'); try { return (await fetch(origin + '/version')).ok; } catch { return false; } }, 40_000);
  console.log('Isolated application ready at ' + origin);
  await check('Actual store, product, delivery and checkout routes render against all numbered migrations', async () => {
    for (const path of ['/', '/shop', '/pickles/fixture-pickle', '/delivery', '/checkout']) {
      const result = await customer().request(path); assert.equal(result.status, 200, path + ': ' + result.status);
      assert.ok(typeof result.data === 'string' && !result.data.includes('Internal Server Error'));
    }
  });
  let first, firstGateway, firstPayment;
  await check('Signed checkout creates one order and recovers after the bag clears and shop closes', async () => {
    first = await newCheckout();
    assert.equal(first.client.cookies.get('elam_bag'), '');
    await fixture.db.exec("update public.elam_business set details=jsonb_set(details,'{open}','false'::jsonb)");
    try {
      const replay = await first.client.form('/api/checkout/place', first.fields);
      assert.equal(replay.status, 200, JSON.stringify(replay.data)); assert.equal(replay.data.next, first.placed.next);
    } finally { await fixture.db.exec("update public.elam_business set details=jsonb_set(details,'{open}','true'::jsonb)"); }
    const orders = await fixture.db.query('select count(*)::int as count from public.elam_upi_orders'); assert.equal(orders.rows[0].count, 1);
    assert.deepEqual(await stock(), { stock_on_hand: 30, reserved: 1 });
    const tampered = await first.client.form('/api/checkout/place', { ...first.fields, attempt: first.fields.attempt + 'x' });
    assert.equal(tampered.status, 409);
    const crossOrigin = await first.client.json('/api/payments/razorpay/order', { ticket: first.ticket }, { headers: { Origin: 'https://untrusted.example.invalid' } });
    assert.equal(crossOrigin.status, 403);
  });
  await check('Gateway creation is bound to one provider order; invalid checkout signatures cannot mark paid', async () => {
    firstGateway = await gateway(first);
    const replay = await gateway(first); assert.equal(replay.orderId, firstGateway.orderId); assert.equal(fixture.createRequests, 1);
    firstPayment = fixture.payment(firstGateway.orderId, 'captured');
    const bad = await first.client.json('/api/payments/razorpay/verify', { ticket: first.ticket, razorpay_payment_id: firstPayment.id, razorpay_order_id: firstGateway.orderId, razorpay_signature: '0'.repeat(64) });
    assert.equal(bad.status, 400); assert.equal((await orderFor(first.ticket)).payment_status, 'pending');
  });
  await check('Authenticated captured payment verifies through actual HTTP and consumes inventory exactly once', async () => {
    const input = { ticket: first.ticket, razorpay_payment_id: firstPayment.id, razorpay_order_id: firstGateway.orderId, razorpay_signature: signature(firstGateway.orderId, firstPayment.id) };
    const verified = await first.client.json('/api/payments/razorpay/verify', input);
    assert.equal(verified.status, 200, JSON.stringify(verified.data)); assert.equal(verified.data.status, 'paid');
    const replay = await first.client.json('/api/payments/razorpay/verify', input); assert.equal(replay.status, 200); assert.equal(replay.data.status, 'paid');
    assert.deepEqual(await stock(), { stock_on_hand: 29, reserved: 0 });
    const events = await fixture.db.query("select count(*)::int as count from public.elam_upi_events where order_id=$1 and event='paid'", [(await orderFor(first.ticket)).id]);
    assert.equal(events.rows[0].count, 1);
    assert.equal((await customer().request('/track/' + first.ticket)).status, 200);
  });
  let second, secondGateway, secondPayment;
  await check('Signed webhooks durably acknowledge, verify asynchronously and deduplicate delivery', async () => {
    second = await newCheckout(); secondGateway = await gateway(second); secondPayment = fixture.payment(secondGateway.orderId, 'captured');
    const event = { event: 'payment.captured', payload: { payment: { entity: secondPayment } } };
    const bad = await webhook(event, 'evt_bad_signature', { signatureValid: false }); assert.equal(bad.status, 401);
    const received = await webhook(event, 'evt_http_capture'); assert.equal(received.status, 200, JSON.stringify(received.data));
    await queueDone('webhook:test:evt_http_capture'); assert.equal((await orderFor(second.ticket)).payment_status, 'paid');
    assert.equal((await webhook(event, 'evt_http_capture')).status, 200);
    const changed = await webhook({ ...event, extra: 'different payload' }, 'evt_http_capture'); assert.equal(changed.status, 503);
    assert.equal((await fixture.db.query("select attempts from public.elam_razorpay_inbox where event_key='webhook:test:evt_http_capture'")).rows[0].attempts, 1);
    assert.deepEqual(await stock(), { stock_on_hand: 28, reserved: 0 });
  });
  await check('A processed provider refund updates finances without inventing physical returned stock', async () => {
    const refund = fixture.refund(secondPayment.id, 8500);
    const response = await webhook({ event: 'refund.processed', payload: { refund: { entity: refund } } }, 'evt_http_refund');
    assert.equal(response.status, 200); await queueDone('webhook:test:evt_http_refund');
    const order = await orderFor(second.ticket); assert.equal(order.payment_status, 'refunded'); assert.equal(order.gateway_refunded_paise, 8500);
    assert.deepEqual(await stock(), { stock_on_hand: 28, reserved: 0 });
  });
  await check('Lost create response reconciles the stable receipt without sending a second create', async () => {
    const checkout = await newCheckout(); const before = fixture.createRequests;
    fixture.controls.failNextCreateAfterCommit = true;
    const failed = await checkout.client.json('/api/payments/razorpay/order', { ticket: checkout.ticket }); assert.equal(failed.status, 503);
    assert.equal((await orderFor(checkout.ticket)).gateway_create_state, 'uncertain');
    const recovered = await gateway(checkout); assert.match(recovered.orderId, /^order_/); assert.equal(fixture.createRequests, before + 1);
  });
  await check('A temporary provider outage keeps the webhook durable and authenticated maintenance retries it', async () => {
    const checkout = await newCheckout(); const provider = await gateway(checkout); const payment = fixture.payment(provider.orderId, 'captured');
    fixture.controls.failNextProviderRead = true;
    const accepted = await webhook({ event: 'payment.captured', payload: { payment: { entity: payment } } }, 'evt_http_retry'); assert.equal(accepted.status, 200);
    await until(async () => { const q = (await fixture.db.query("select state,attempts,last_error from public.elam_razorpay_inbox where event_key='webhook:test:evt_http_retry'")).rows[0]; return q?.state === 'pending' && q.attempts === 1 && q.last_error; });
    assert.equal((await orderFor(checkout.ticket)).payment_status, 'pending');
    const unauthorised = await customer().request('/api/maintenance/payments', { method: 'POST' }); assert.equal(unauthorised.status, 401);
    await fixture.db.exec("update public.elam_razorpay_inbox set next_attempt=now()-interval '1 second' where event_key='webhook:test:evt_http_retry'");
    const retry = await customer().request('/api/maintenance/payments', { method: 'POST', headers: { Authorization: 'Bearer ' + cfg.maintenanceSecret } });
    assert.equal(retry.status, 200, JSON.stringify(retry.data)); assert.equal(retry.data.processed, 1);
    assert.equal((await orderFor(checkout.ticket)).payment_status, 'paid');
    await queueDone('webhook:test:evt_http_retry');
  });
  await check('A failed refund can clear its pending flag through a fresh authenticated status observation', async () => {
    const checkout = await newCheckout(); const provider = await gateway(checkout); const payment = fixture.payment(provider.orderId, 'captured');
    const input = { ticket: checkout.ticket, razorpay_order_id: provider.orderId, razorpay_payment_id: payment.id, razorpay_signature: signature(provider.orderId, payment.id) };
    assert.equal((await checkout.client.json('/api/payments/razorpay/verify', input)).data.status, 'paid');
    const pending = fixture.refund(payment.id, 100, 'pending');
    const paused = await checkout.client.json('/api/payments/razorpay/verify', input);
    assert.equal(paused.status, 200); assert.equal(paused.data.status, 'review'); assert.equal(paused.data.refundPending, true);
    pending.status = 'failed';
    const checked = await checkout.client.json('/api/payments/razorpay/verify', input);
    assert.equal(checked.status, 200); assert.equal(checked.data.status, 'review'); assert.equal(checked.data.refundPending, false);
    assert.equal((await orderFor(checkout.ticket)).gateway_refunded_paise, 0);
  });
  let cancelledOrder;
  await check('Cancelled late payments stay in review and cannot silently consume stock', async () => {
    const checkout = await newCheckout(); const provider = await gateway(checkout);
    const order = await orderFor(checkout.ticket);
    await fixture.db.query('select public.elam_upi_cancel($1,$2,$3)', [order.id, cfg.owner, 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee']);
    const before = await stock(); const payment = fixture.payment(provider.orderId, 'captured');
    const result = await checkout.client.json('/api/payments/razorpay/verify', { ticket: checkout.ticket, razorpay_order_id: provider.orderId, razorpay_payment_id: payment.id, razorpay_signature: signature(provider.orderId, payment.id) });
    assert.equal(result.status, 200, JSON.stringify(result.data)); assert.equal(result.data.status, 'review');
    assert.deepEqual(await stock(), before); assert.equal((await orderFor(checkout.ticket)).inventory_committed, false);
    cancelledOrder = await orderFor(checkout.ticket);
  });
  await check('Only the signed-in owner can explicitly resume reviewed fulfilment after a fresh provider check', async () => {
    const fields = { id: cancelledOrder.id, action: 'resume', operation: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', confirmed: 'on' };
    const guest = await customer().form('/api/payments/razorpay/manage', fields); assert.equal(guest.status, 403);
    const owner = customer();
    const login = await owner.form('/api/session/login', { email: 'fixture@example.invalid', password: 'fixture-password-123' });
    assert.equal(login.status, 200, JSON.stringify(login.data)); assert.equal(login.data.next, '/admin');
    const missingAgreement = await owner.form('/api/payments/razorpay/manage', { ...fields, confirmed: '' });
    assert.equal(missingAgreement.status, 400);
    const before = await stock();
    const resumed = await owner.form('/api/payments/razorpay/manage', fields); assert.equal(resumed.status, 200, JSON.stringify(resumed.data));
    assert.equal((await orderFor(cancelledOrder.ticket)).payment_status, 'paid');
    assert.deepEqual(await stock(), { stock_on_hand: before.stock_on_hand - 1, reserved: before.reserved });
    assert.equal((await owner.form('/api/payments/razorpay/manage', fields)).status, 200);
    assert.deepEqual(await stock(), { stock_on_hand: before.stock_on_hand - 1, reserved: before.reserved });
  });
  // Keep the release-recovery scenarios after the original eleven groups: their
  // stock assertions deliberately use local snapshots rather than global totals.
  await check('A missing checkout proof column reports a safe schema diagnostic and the same attempt succeeds once after repair', async () => {
    const checkout = await unplacedCheckout();
    const before = { orders: await orderCount(), stock: await stock() };
    await fixture.db.exec('alter table public.elam_upi_orders rename column checkout_proof_hash to fixture_hidden_checkout_proof_hash');
    try {
      const failed = await checkout.client.form('/api/checkout/place', checkout.fields);
      assert.equal(failed.status, 503, JSON.stringify(failed.data));
      assert.equal(failed.data.code, 'ELAM-CHECKOUT-SCHEMA');
      assert.match(failed.data.message, /ELAM-CHECKOUT-SCHEMA/);
      assert.doesNotMatch(JSON.stringify(failed.data), /fixture_hidden_checkout_proof_hash|checkout_proof_hash|20 Recovery Street|987650/);
      assert.equal(await orderCount(), before.orders);
      assert.deepEqual(await stock(), before.stock);
    } finally {
      await fixture.db.exec('alter table public.elam_upi_orders rename column fixture_hidden_checkout_proof_hash to checkout_proof_hash');
    }
    await assertSingleRecoveredPlacement(checkout, before);
  });
  await check('A missing checkout RPC is a schema failure rather than a misleading PIN rejection and reuses its attempt after repair', async () => {
    const checkout = await unplacedCheckout();
    const before = { orders: await orderCount(), stock: await stock() };
    await fixture.db.exec('alter function public.elam_checkout_place(jsonb,jsonb,text,integer,uuid,text,text,text) rename to fixture_hidden_checkout_place');
    try {
      const failed = await checkout.client.form('/api/checkout/place', checkout.fields);
      assert.equal(failed.status, 503, JSON.stringify(failed.data));
      assert.equal(failed.data.code, 'ELAM-CHECKOUT-SCHEMA');
      assert.doesNotMatch(failed.data.message, /Check the delivery details|p_pin|p_details|elam_checkout_place/);
      assert.equal(await orderCount(), before.orders);
      assert.deepEqual(await stock(), before.stock);
    } finally {
      await fixture.db.exec('alter function public.fixture_hidden_checkout_place(jsonb,jsonb,text,integer,uuid,text,text,text) rename to elam_checkout_place');
    }
    await assertSingleRecoveredPlacement(checkout, before);
  });
  await check('A denied server lookup reports an access diagnostic without leaking database details and preserves retry identity', async () => {
    const checkout = await unplacedCheckout();
    const before = { orders: await orderCount(), stock: await stock() };
    assert.equal((await fixture.db.query("select has_table_privilege('service_role','public.elam_upi_orders','select') as allowed")).rows[0].allowed, true);
    await fixture.db.exec('revoke select on public.elam_upi_orders from service_role');
    try {
      const failed = await checkout.client.form('/api/checkout/place', checkout.fields);
      assert.equal(failed.status, 503, JSON.stringify(failed.data));
      assert.equal(failed.data.code, 'ELAM-CHECKOUT-ACCESS');
      assert.doesNotMatch(JSON.stringify(failed.data), /permission denied|elam_upi_orders|20 Recovery Street|sb_secret|987650/);
      assert.equal(await orderCount(), before.orders);
      assert.deepEqual(await stock(), before.stock);
    } finally {
      await fixture.db.exec('grant select on public.elam_upi_orders to service_role');
    }
    await assertSingleRecoveredPlacement(checkout, before);
  });
  await check('Review-again retires an unplaced attempt idempotently and fences its late placement before a fresh quote can proceed', async () => {
    const checkout = await unplacedCheckout();
    const operation = checkoutOperation(checkout.fields.attempt);
    const before = { orders: await orderCount(), stock: await stock() };
    assert.equal(await retiredCount(operation), 0);
    for (let replay = 0; replay < 2; replay++) {
      const reviewed = await checkout.client.json('/api/checkout/review-again', { attempt: checkout.fields.attempt });
      assert.equal(reviewed.status, 200, JSON.stringify(reviewed.data));
      assert.equal(reviewed.data.found, false);
      assert.equal(reviewed.data.retired, true);
      assert.equal(reviewed.data.next, undefined);
    }
    assert.equal(await retiredCount(operation), 1);
    const late = await checkout.client.form('/api/checkout/place', checkout.fields);
    assert.equal(late.status, 409, JSON.stringify(late.data));
    assert.equal(late.data.code, 'ELAM-CHECKOUT-RETIRED');
    assert.equal(await orderCount(), before.orders);
    assert.deepEqual(await stock(), before.stock);
    const newQuote = await checkout.client.form('/api/checkout/quote', { pin: '676504' });
    assert.equal(newQuote.status, 200, JSON.stringify(newQuote.data));
    assert.notEqual(checkoutOperation(newQuote.data.attempt), operation);
    await assertSingleRecoveredPlacement({ ...checkout, fields: { ...checkout.fields, attempt: newQuote.data.attempt } }, before);
  });
  await check('Review-again recovers an already placed order instead of retiring it or allocating a second order', async () => {
    const checkout = await newCheckout();
    const operation = checkoutOperation(checkout.fields.attempt);
    const before = { orders: await orderCount(), stock: await stock() };
    for (let replay = 0; replay < 2; replay++) {
      const reviewed = await checkout.client.json('/api/checkout/review-again', { attempt: checkout.fields.attempt });
      assert.equal(reviewed.status, 200, JSON.stringify(reviewed.data));
      assert.equal(reviewed.data.found, true);
      assert.equal(reviewed.data.retired, false);
      assert.equal(reviewed.data.next, checkout.placed.next);
    }
    assert.equal(await retiredCount(operation), 0);
    assert.equal(await orderCount(), before.orders);
    assert.deepEqual(await stock(), before.stock);
  });
  await check('Review-again rejects tampered proofs and foreign origins without retiring an authentic checkout', async () => {
    const checkout = await unplacedCheckout();
    const operation = checkoutOperation(checkout.fields.attempt);
    const before = { orders: await orderCount(), stock: await stock() };
    const tampered = await checkout.client.json('/api/checkout/review-again', { attempt: checkout.fields.attempt + 'x' });
    assert.equal(tampered.status, 409, JSON.stringify(tampered.data));
    const foreign = await checkout.client.json('/api/checkout/review-again', { attempt: checkout.fields.attempt }, { headers: { Origin: 'https://untrusted.example.invalid' } });
    assert.equal(foreign.status, 403, JSON.stringify(foreign.data));
    assert.equal(await retiredCount(operation), 0);
    assert.equal(await orderCount(), before.orders);
    assert.deepEqual(await stock(), before.stock);
    await assertSingleRecoveredPlacement(checkout, before);
  });
  await check('An expired signed quote can be retired safely without creating an order or reserving stock', async () => {
    const checkout = await unplacedCheckout();
    // The fixture signs an authentic but aged proof, avoiding a wall-clock wait.
    const proof = JSON.parse(Buffer.from(checkout.fields.attempt.split('.')[0], 'base64url').toString('utf8'));
    proof.issued -= 31 * 60;
    proof.expires -= 31 * 60;
    const body = Buffer.from(JSON.stringify(proof)).toString('base64url');
    const attempt = body + '.' + createHmac('sha256', cfg.bagSecret).update('elam-checkout-v1.' + body).digest('base64url');
    const before = { orders: await orderCount(), stock: await stock() };
    const expired = await checkout.client.form('/api/checkout/place', { ...checkout.fields, attempt });
    assert.equal(expired.status, 409, JSON.stringify(expired.data));
    assert.equal(expired.data.code, 'ELAM-CHECKOUT-EXPIRED');
    const retired = await checkout.client.json('/api/checkout/review-again', { attempt });
    assert.equal(retired.status, 200, JSON.stringify(retired.data));
    assert.equal(retired.data.retired, true);
    assert.equal(retired.data.found, false);
    assert.equal(await retiredCount(proof.operation), 1);
    assert.equal(await orderCount(), before.orders);
    assert.deepEqual(await stock(), before.stock);
  });
  await check('A delayed durable webhook response fails within the acknowledgement budget and retries without duplicate stock changes', async () => {
    const checkout = await newCheckout();
    const provider = await gateway(checkout);
    const payment = fixture.payment(provider.orderId, 'captured');
    const event = { event: 'payment.captured', payload: { payment: { entity: payment } } };
    const before = await stock();
    const key = 'webhook:test:evt_delayed_enqueue';
    fixture.controls.delayNextWebhookEnqueueReplyMs = 6000;
    const started = Date.now();
    const uncertain = await webhook(event, 'evt_delayed_enqueue');
    const elapsed = Date.now() - started;
    console.log(`Webhook acknowledgement: HTTP ${uncertain.status} after ${elapsed} ms with a committed enqueue response delayed by 6000 ms.`);
    assert.equal(uncertain.status, 503, 'an unconfirmed enqueue must not receive a success acknowledgement');
    assert.ok(elapsed < 5000, `the webhook response took ${elapsed} ms, outside Razorpay's five-second window`);
    assert.equal((await fixture.db.query('select state from public.elam_razorpay_inbox where event_key=$1', [key])).rows[0]?.state, 'pending');
    assert.equal((await orderFor(checkout.ticket)).payment_status, 'pending');
    const retried = await webhook(event, 'evt_delayed_enqueue');
    assert.equal(retried.status, 200, JSON.stringify(retried.data));
    await queueDone(key);
    assert.equal((await orderFor(checkout.ticket)).payment_status, 'paid');
    assert.deepEqual(await stock(), { stock_on_hand: before.stock_on_hand - 1, reserved: before.reserved - 1 });
    assert.equal((await fixture.db.query('select count(*)::int as count from public.elam_razorpay_inbox where event_key=$1', [key])).rows[0].count, 1);
    assert.equal((await webhook(event, 'evt_delayed_enqueue')).status, 200);
    await queueDone(key);
    assert.deepEqual(await stock(), { stock_on_hand: before.stock_on_hand - 1, reserved: before.reserved - 1 });
  });
  let diagnosticsOwner;
  await check('Razorpay connection diagnostics require administrator access and only read the deployed provider connection', async () => {
    const endpoint = '/api/payments/razorpay/connection';
    const before = await paymentState();
    const callsBefore = fixture.providerRequests.length;
    const guest = await customer().request(endpoint, { method: 'POST' });
    assert.equal(guest.status, 403, JSON.stringify(guest.data));
    for (const field of ['mode', 'selectedProvider', 'adminHelp']) assert.equal(Object.hasOwn(guest.data, field), false);
    diagnosticsOwner = customer();
    const login = await diagnosticsOwner.form('/api/session/login', { email: 'fixture@example.invalid', password: 'fixture-password-123' });
    assert.equal(login.status, 200, JSON.stringify(login.data));
    assert.equal(login.data.next, '/admin');
    const foreign = await diagnosticsOwner.request(endpoint, { method: 'POST', headers: { Origin: 'https://untrusted.example.invalid' } });
    assert.equal(foreign.status, 403, JSON.stringify(foreign.data));
    for (const field of ['mode', 'selectedProvider', 'adminHelp']) assert.equal(Object.hasOwn(foreign.data, field), false);
    assert.equal(fixture.providerRequests.length, callsBefore, 'Unauthorized diagnostics must not reach Razorpay');
    const connected = await diagnosticsOwner.request(endpoint, { method: 'POST' });
    assert.equal(connected.status, 200, JSON.stringify(connected.data));
    assert.equal(connected.data.ok, true);
    assert.equal(connected.data.mode, 'test');
    assert.equal(connected.data.selectedProvider, 'razorpay');
    assert.match(connected.data.adminHelp, /does not verify website approval, webhook delivery or payment capture/);
    assert.equal(connected.headers.get('Cache-Control'), 'private, no-store');
    assertPrivatePaymentValuesAbsent(connected.data);
    assert.deepEqual(fixture.providerRequests.slice(callsBefore), [{ method: 'GET', path: 'orders', query: 'count=1' }]);
    assert.deepEqual(await paymentState(), before, 'Connection diagnostics must not create orders, payments, refunds or stock changes');
  });
  await check('Authenticated diagnostics distinguish provider authentication, access and service failures without leaking response bodies', async () => {
    const before = await paymentState();
    const callsBefore = fixture.providerRequests.length;
    for (const [status, code] of [[401, 'ELAM-RAZORPAY-AUTH'], [403, 'ELAM-RAZORPAY-ACCESS'], [503, 'ELAM-RAZORPAY-SERVICE']]) {
      fixture.controls.rejectNextProviderStatus = status;
      const rejected = await diagnosticsOwner.request('/api/payments/razorpay/connection', { method: 'POST' });
      assert.equal(rejected.status, 503, JSON.stringify(rejected.data));
      assert.equal(rejected.data.ok, false);
      assert.equal(rejected.data.code, code);
      assert.equal(rejected.data.mode, 'test');
      assert.equal(rejected.data.selectedProvider, 'razorpay');
      assert.ok(typeof rejected.data.adminHelp === 'string' && rejected.data.adminHelp.length > 0);
      assertPrivatePaymentValuesAbsent(rejected.data);
      assert.equal(fixture.controls.rejectNextProviderStatus, 0);
    }
    assert.equal(fixture.providerRequests.length, callsBefore + 3);
    assert.ok(fixture.providerRequests.slice(callsBefore).every(call => call.method === 'GET' && call.path === 'orders' && call.query === 'count=1'));
    assert.deepEqual(await paymentState(), before);
  });
  await check('A rejected Razorpay order reports authentication failure and the same saved checkout retries without duplicates or false payment', async () => {
    const checkout = await newCheckout();
    const localOrder = await orderFor(checkout.ticket);
    const before = await paymentState();
    const callsBefore = fixture.providerRequests.length;
    fixture.controls.rejectNextProviderStatus = 401;
    const rejected = await checkout.client.json('/api/payments/razorpay/order', { ticket: checkout.ticket });
    assert.equal(rejected.status, 503, JSON.stringify(rejected.data));
    assert.equal(rejected.data.code, 'ELAM-RAZORPAY-AUTH');
    assert.match(rejected.data.message, /^Secure checkout could not open\./);
    assert.doesNotMatch(rejected.data.message, /We could not confirm the payment status/);
    assertPrivatePaymentValuesAbsent(rejected.data);
    const unbound = await orderFor(checkout.ticket);
    assert.equal(unbound.id, localOrder.id);
    assert.equal(unbound.payment_status, 'pending');
    assert.equal(unbound.inventory_committed, false);
    assert.equal(unbound.gateway_order_id, null);
    assert.equal(unbound.gateway_payment_id, null);
    assert.equal(unbound.gateway_create_state, 'idle', 'An authoritative rejected create can retry safely');
    assert.deepEqual(await paymentState(), before);
    const pending = await checkout.client.json('/api/payments/status', { ticket: checkout.ticket });
    assert.equal(pending.status, 200, JSON.stringify(pending.data));
    assert.equal(pending.data.status, 'pending');
    // The injected rejection is now cleared. Two customer retries must share
    // one provider order and preserve the original ELAM order/ticket.
    const recovered = await gateway(checkout);
    const replay = await gateway(checkout);
    assert.equal(replay.orderId, recovered.orderId);
    const bound = await orderFor(checkout.ticket);
    assert.equal(bound.id, localOrder.id);
    assert.equal(bound.ticket, checkout.ticket);
    assert.equal(bound.gateway_order_id, recovered.orderId);
    assert.equal(bound.gateway_create_state, 'ready');
    assert.equal(bound.payment_status, 'pending');
    assert.equal(bound.inventory_committed, false);
    assert.equal(bound.gateway_payment_id, null);
    assert.deepEqual(await paymentState(), { ...before, providerOrders: before.providerOrders + 1, providerCreates: before.providerCreates + 1 });
    const attemptedCreates = fixture.providerRequests.slice(callsBefore).filter(call => call.method === 'POST' && call.path === 'orders');
    assert.equal(attemptedCreates.length, 2, 'One rejected create and one successful create; no blind duplicate on replay');
  });
  await check('Saved orders from a different Razorpay mode fail explicitly before any provider calls or new payment setup', async () => {
    const checkout = await newCheckout();
    const original = await orderFor(checkout.ticket);
    const before = await paymentState();
    const callsBefore = fixture.providerRequests.length;
    // Fixture-only setup: an existing order was saved under another mode.
    // The application must reject it, never rewrite it to the current mode.
    await fixture.db.query("update public.elam_upi_orders set gateway_mode='live' where id=$1", [original.id]);
    try {
      for (const path of ['/api/payments/razorpay/order', '/api/payments/status']) {
        const mismatch = await checkout.client.json(path, { ticket: checkout.ticket });
        assert.equal(mismatch.status, 409, JSON.stringify(mismatch.data));
        assert.equal(mismatch.data.code, 'ELAM-RAZORPAY-MODE');
        assert.equal(mismatch.data.ok, false);
        assertPrivatePaymentValuesAbsent(mismatch.data);
      }
      const unchanged = await orderFor(checkout.ticket);
      assert.equal(unchanged.gateway_mode, 'live');
      assert.equal(unchanged.gateway_order_id, null);
      assert.equal(unchanged.gateway_payment_id, null);
      assert.equal(unchanged.gateway_create_state, 'idle');
      assert.equal(unchanged.payment_status, 'pending');
      assert.equal(unchanged.inventory_committed, false);
      assert.equal(fixture.providerRequests.length, callsBefore);
      assert.deepEqual(await paymentState(), before);
    } finally {
      await fixture.db.query('update public.elam_upi_orders set gateway_mode=$1 where id=$2', [original.gateway_mode, original.id]);
    }
  });
  if (process.argv.includes('--browser')) {
    const { runBrowserQa } = await import('./browser.mjs');
    browserResults = await runBrowserQa({ origin, fixture, outputDir });
    if (browserResults.some(result => !result.passed)) throw Error('Browser checks failed; see browser-results.json');
  }
  console.log('All isolated HTTP checks passed.');
} catch (error) {
  failure = error.stack || String(error);
  console.error(error.stack || String(error)); process.exitCode = 1;
} finally {
  await writeFile(outputDir + '/http-results.json', JSON.stringify({ isolated: true, passed: failure === null, failure, migrations: fixture.migrations, results, browserResults }, null, 2));
  child.kill('SIGTERM');
  await Promise.race([new Promise(resolve => child.once('exit', resolve)), wait(4000)]);
  if (child.exitCode === null) child.kill('SIGKILL');
  log.end(); await fixture.close();
}
