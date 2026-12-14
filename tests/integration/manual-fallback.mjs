// Actual Next acceptance for automatic payment selection. All credentials and
// bank references below are synthetic and are used only in a loopback fixture.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { access, mkdir, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';
import { fixtureConfig as cfg, project, startFixture } from './fixture.mjs';

const outputDir = fileURLToPath(new URL('../../test-results/integration/', import.meta.url));
await mkdir(outputDir, { recursive: true });
await access(project + '.next/BUILD_ID');
const fixture = await startFixture();
const manual = { id: 'fixture-only@invalid', name: 'Isolated Fixture Only' };
const results = [];
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
let currentApp = null;
let failure = null;
let customerNumber = 0;

async function until(test, timeout = 30_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) { if (await test()) return; await wait(40); }
  throw Error('The isolated application did not become ready; see its test log.');
}
async function stopApp() {
  if (!currentApp) return;
  const { child, log } = currentApp;
  currentApp = null;
  if (child.exitCode === null && child.signalCode === null) {
    const exited = new Promise(resolve => child.once('exit', resolve));
    child.kill('SIGTERM');
    await Promise.race([exited, wait(4000)]);
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGKILL');
      await Promise.race([exited, wait(1000)]);
    }
  }
  log.end();
}
async function startApp(label, paymentEnv = {}) {
  await stopApp();
  const probe = net.createServer();
  await new Promise(resolve => probe.listen(0, '127.0.0.1', resolve));
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  const origin = 'http://127.0.0.1:' + port;
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(SUPABASE|ELAM|RAZORPAY|SHOPIFY|NEXT_PUBLIC)_|^(SITE_URL|ENABLE_CHECKOUT|NODE_OPTIONS)$/.test(key)));
  Object.assign(env, {
    NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1', SITE_URL: origin, ENABLE_CHECKOUT: 'true',
    SUPABASE_URL: fixture.origin, SUPABASE_PUBLISHABLE_KEY: cfg.publicKey, SUPABASE_SECRET_KEY: cfg.serviceKey,
    ELAM_BAG_SECRET: cfg.bagSecret, ELAM_MAINTENANCE_SECRET: cfg.maintenanceSecret,
    ELAM_PAYMENT_PROVIDER: '', RAZORPAY_KEY_ID: '', RAZORPAY_KEY_SECRET: '', RAZORPAY_WEBHOOK_SECRET: '',
    ELAM_MERCHANT_UPI_ID: manual.id, ELAM_UPI_PAYEE_NAME: manual.name,
    ELAM_QA_FIXTURE_ORIGIN: fixture.origin, ...paymentEnv,
  });
  const log = createWriteStream(outputDir + '/manual-fallback-' + label + '.log');
  const child = spawn(process.execPath, ['--import', fileURLToPath(new URL('./fetch-hook.mjs', import.meta.url)),
    project + 'node_modules/next/dist/bin/next', 'start', '--hostname', '127.0.0.1', '--port', String(port)], {
    cwd: project, env, stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.pipe(log); child.stderr.pipe(log);
  let spawnError = null;
  child.once('error', error => { spawnError = error; });
  currentApp = { child, log, origin };
  await until(async () => {
    if (spawnError || child.exitCode !== null || child.signalCode !== null) throw Error('The isolated application exited before startup; see its test log.');
    try { return (await fetch(origin + '/version')).ok; } catch { return false; }
  });
  return origin;
}
async function check(name, run) {
  const began = Date.now();
  try { await run(); results.push({ name, passed: true, ms: Date.now() - began }); console.log('PASS ' + name); }
  catch (error) { results.push({ name, passed: false, ms: Date.now() - began, error: error.stack || String(error) }); console.error('FAIL ' + name); throw error; }
}
function customer(origin) {
  const cookies = new Map();
  return {
    async request(path, options = {}) {
      const headers = { Accept: 'application/json', Origin: origin,
        ...(cookies.size ? { Cookie: [...cookies].map(([key, value]) => key + '=' + value).join('; ') } : {}), ...options.headers };
      const response = await fetch(origin + path, { redirect: 'manual', ...options, headers });
      for (const value of response.headers.getSetCookie()) { const [pair] = value.split(';'); const index = pair.indexOf('='); cookies.set(pair.slice(0, index), pair.slice(index + 1)); }
      const raw = await response.text(); let data; try { data = JSON.parse(raw); } catch { data = raw; }
      return { status: response.status, data };
    },
    form(path, input) { return this.request(path, { method: 'POST', body: new URLSearchParams(input) }); },
    json(path, input) { return this.request(path, { method: 'POST', body: JSON.stringify(input), headers: { 'Content-Type': 'application/json' } }); },
  };
}
async function orderFor(ticket) { return (await fixture.db.query('select * from public.elam_upi_orders where ticket=$1', [ticket])).rows[0]; }
async function stock() { return (await fixture.db.query('select stock_on_hand,reserved from public.elam_packs where id=$1', [cfg.pack])).rows[0]; }
async function newCheckout(origin) {
  const client = customer(origin);
  const added = await client.form('/api/bag/add', { handle: 'fixture-pickle', variant: cfg.pack, quantity: '1' });
  assert.equal(added.status, 200, 'An orderable product can be added with the selected payment configuration.');
  const quoted = await client.form('/api/checkout/quote', { pin: '676504' });
  assert.equal(quoted.status, 200, 'Checkout can obtain an authoritative total.');
  assert.equal(quoted.data.total, 8500);
  const details = { attempt: quoted.data.attempt, pin: '676504', name: 'Fixture Fallback Customer', phone: String(9908800000 + ++customerNumber),
    email: '', address1: '10 Isolated Test Street', address2: '', city: 'Kodur' };
  const placed = await client.form('/api/checkout/place', details);
  assert.equal(placed.status, 200, 'Checkout succeeds without public business profile fields.');
  assert.match(placed.data.next, /^\/pay\/[a-f0-9-]{36}$/);
  const ticket = placed.data.next.slice('/pay/'.length);
  return { client, ticket, order: await orderFor(ticket) };
}
async function expectManualPayment(origin, checkout) {
  const client = customer(origin);
  const row = await orderFor(checkout.ticket);
  assert.equal(row.payment_provider, 'manual_upi');
  assert.equal(row.gateway_mode, null); assert.equal(row.gateway_order_id, null); assert.equal(row.gateway_payment_id, null);
  const page = await client.request('/pay/' + checkout.ticket);
  assert.equal(page.status, 200);
  assert.equal(typeof page.data, 'string');
  assert.ok(page.data.includes('Pay with a UPI app'), 'The manual payment action renders.');
  assert.ok(page.data.includes('manual UPI verification'), 'The manual confirmation requirement is visible.');
  assert.ok(!page.data.includes('Pay securely with Razorpay'), 'A manual order keeps its own payment method.');
  const match = /href="(upi:\/\/pay\?[^\"]+)"/.exec(page.data);
  assert.ok(match, 'The payment page contains a UPI application URI.');
  const uri = match[1].replaceAll('&amp;', '&');
  const parsed = new URL(uri);
  const reference = 'EL-' + String(row.order_no).padStart(6, '0');
  assert.ok(parsed.searchParams.get('pa') === manual.id && parsed.searchParams.get('pn') === manual.name, 'UPI uses the isolated configured receiving details.');
  assert.equal(parsed.searchParams.get('am'), '85.00'); assert.equal(parsed.searchParams.get('cu'), 'INR'); assert.equal(parsed.searchParams.get('tn'), reference);
  const expectedQr = await QRCode.toDataURL(uri, { width: 300, margin: 2, errorCorrectionLevel: 'M' });
  assert.ok(page.data.includes(expectedQr), 'The rendered QR encodes the same exact UPI URI.');
  const pending = await client.json('/api/payments/status', { ticket: checkout.ticket });
  assert.equal(pending.status, 200); assert.equal(pending.data.status, 'pending');
  assert.ok(pending.data.message.includes('bank credit'), 'Status explains that administrator confirmation is required.');
}
async function confirmManually(origin, checkout, inspectBusinessSettings = false) {
  const order = await orderFor(checkout.ticket);
  const form = { id: order.id, utr: 'FIXTURE-' + String(order.order_no).padStart(8, '0'), operation: randomUUID(), bank_checked: 'on' };
  const guest = await customer(origin).form('/api/pantry/admin/verify', form);
  assert.equal(guest.status, 403, 'Public customers cannot mark their own manual payments paid.');
  const owner = customer(origin);
  const login = await owner.form('/api/session/login', { email: 'fixture@example.invalid', password: 'fixture-password-123' });
  assert.equal(login.status, 200); assert.equal(login.data.next, '/admin');
  if (inspectBusinessSettings) {
    const settings = await owner.request('/admin?tab=business');
    assert.equal(settings.status, 200, 'The signed-in owner can open the business settings page.');
    const html = settings.data.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '').replace(/<!--[\s\S]*?-->/g, '');
    const heading = /<h2\b[^>]*id="ordering-status-title"[^>]*>([\s\S]*?)<\/h2>/.exec(html);
    assert.ok(heading, 'Shop status is rendered in the actual administrator HTML.');
    assert.equal(heading[1].replace(/<[^>]*>/g, ''), 'Online ordering is open.');
    assert.ok(html.includes('Normal UPI payment (manual verification)'), 'The active manual payment method is explained.');
    assert.ok(html.includes('Check the bank credit and confirm payment in Orders.'), 'The required confirmation step is explained.');
    const optional = /<details\b([^>]*)>\s*<summary\b[^>]*>Optional shop details[^<]*<\/summary>/.exec(html);
    assert.ok(optional, 'Public shop details are grouped in an optional section.');
    assert.ok(!/\bopen(?:\s|=|$)/i.test(optional[1]), 'Optional public details are initially collapsed.');
    const savePosition = html.indexOf('Save ordering setting');
    assert.ok(savePosition >= 0 && savePosition < optional.index, 'The ordering save action comes before optional public details.');
    assert.deepEqual((await fixture.db.query('select details from public.elam_business')).rows[0].details, { open: true });
    assert.ok(![manual.id, manual.name, cfg.keySecret, cfg.serviceKey].some(value => html.includes(value)), 'Administrator setup copy does not reveal environment values.');
  }
  const unchecked = await owner.form('/api/pantry/admin/verify', { ...form, bank_checked: '' });
  assert.equal(unchecked.status, 400, 'The receiving-bank confirmation is required.');
  const before = await stock();
  const confirmed = await owner.form('/api/pantry/admin/verify', form);
  assert.equal(confirmed.status, 200, 'An authenticated owner can record the simulated verified bank credit.');
  const replay = await owner.form('/api/pantry/admin/verify', form);
  assert.equal(replay.status, 200, 'Repeating the same confirmation is idempotent.');
  assert.deepEqual(await stock(), { stock_on_hand: before.stock_on_hand - 1, reserved: before.reserved - 1 });
  const result = await customer(origin).json('/api/payments/status', { ticket: checkout.ticket });
  assert.equal(result.status, 200); assert.equal(result.data.status, 'paid'); assert.equal(result.data.next, '/track/' + checkout.ticket);
  const saved = await orderFor(checkout.ticket);
  assert.equal(saved.payment_provider, 'manual_upi'); assert.equal(saved.inventory_committed, true);
  assert.equal(saved.gateway_payment_id, null); assert.equal(saved.gateway_order_id, null);
  const tracking = await customer(origin).request('/track/' + checkout.ticket);
  assert.equal(tracking.status, 200); assert.ok(tracking.data.includes('Payment verified'));
}

let firstManual, secondManual, existingGateway;
try {
  // No registration, address, policy, support, licence or footer fields are seeded.
  await fixture.db.exec("update public.elam_business set details='{\"open\":true}'::jsonb");
  const firstOrigin = await startApp('absent-keys');
  await check('Default selection with no Razorpay credentials accepts orders with a blank public business profile', async () => {
    const profile = (await fixture.db.query('select details from public.elam_business')).rows[0].details;
    assert.deepEqual(profile, { open: true });
    firstManual = await newCheckout(firstOrigin);
    await expectManualPayment(firstOrigin, firstManual);
    assert.equal(fixture.createRequests, 0);
  });
  await check('Manual QR and UPI payment remains pending until authenticated bank confirmation, then persists as paid', async () => {
    await confirmManually(firstOrigin, firstManual, true);
    assert.equal(fixture.createRequests, 0);
  });

  const partialOrigin = await startApp('partial-keys-explicit-razorpay', {
    ELAM_PAYMENT_PROVIDER: 'razorpay', RAZORPAY_KEY_ID: cfg.keyId, RAZORPAY_KEY_SECRET: cfg.keySecret,
    RAZORPAY_WEBHOOK_SECRET: '',
  });
  await check('Explicit legacy Razorpay selection with incomplete credentials falls back only for the new order', async () => {
    const persisted = await customer(partialOrigin).json('/api/payments/status', { ticket: firstManual.ticket });
    assert.equal(persisted.status, 200); assert.equal(persisted.data.status, 'paid');
    assert.equal((await orderFor(firstManual.ticket)).payment_provider, 'manual_upi');
    secondManual = await newCheckout(partialOrigin);
    await expectManualPayment(partialOrigin, secondManual);
    assert.equal(fixture.createRequests, 0);
  });

  const fullOrigin = await startApp('complete-auto-credentials', {
    ELAM_PAYMENT_PROVIDER: 'auto', RAZORPAY_KEY_ID: cfg.keyId, RAZORPAY_KEY_SECRET: cfg.keySecret,
    RAZORPAY_WEBHOOK_SECRET: cfg.webhookSecret,
  });
  await check('Complete automatic configuration creates Razorpay orders and retains the previous manual checkout', async () => {
    await expectManualPayment(fullOrigin, secondManual);
    await confirmManually(fullOrigin, secondManual);
    existingGateway = await newCheckout(fullOrigin);
    assert.equal(existingGateway.order.payment_provider, 'razorpay'); assert.equal(existingGateway.order.gateway_mode, 'test');
    const page = await customer(fullOrigin).request('/pay/' + existingGateway.ticket);
    assert.equal(page.status, 200); assert.ok(page.data.includes('Pay securely with Razorpay'));
    assert.ok(!page.data.includes('upi://pay?'), 'A Razorpay checkout does not expose a manual payment alternative.');
  });
  await check('Provider API uncertainty cannot switch an existing Razorpay order to manual UPI', async () => {
    const client = customer(fullOrigin);
    fixture.controls.failNextCreateAfterCommit = true;
    const uncertain = await client.json('/api/payments/razorpay/order', { ticket: existingGateway.ticket });
    assert.equal(uncertain.status, 503);
    let row = await orderFor(existingGateway.ticket);
    assert.equal(row.payment_provider, 'razorpay'); assert.equal(row.gateway_create_state, 'uncertain'); assert.equal(row.payment_status, 'pending');
    const recovered = await client.json('/api/payments/razorpay/order', { ticket: existingGateway.ticket });
    assert.equal(recovered.status, 200); assert.ok(typeof recovered.data.orderId === 'string' && recovered.data.orderId.startsWith('order_'));
    row = await orderFor(existingGateway.ticket);
    assert.equal(row.payment_provider, 'razorpay'); assert.equal(row.gateway_order_id, recovered.data.orderId);
    assert.equal(fixture.createRequests, 1, 'Recovery reused the existing provider order.');
  });

  const removedOrigin = await startApp('credentials-removed-after-order', { ELAM_PAYMENT_PROVIDER: 'auto' });
  await check('Removing credentials keeps stored Razorpay orders unchanged while allowing new manual orders', async () => {
    const client = customer(removedOrigin);
    const page = await client.request('/pay/' + existingGateway.ticket);
    assert.equal(page.status, 200); assert.ok(page.data.includes('Pay securely with Razorpay'));
    assert.ok(!page.data.includes('upi://pay?'), 'An existing gateway order cannot become payable to a second destination.');
    const unavailable = await client.json('/api/payments/razorpay/order', { ticket: existingGateway.ticket });
    assert.equal(unavailable.status, 503);
    const status = await client.json('/api/payments/status', { ticket: existingGateway.ticket });
    assert.equal(status.status, 503);
    assert.equal((await orderFor(existingGateway.ticket)).payment_provider, 'razorpay');
    for (const old of [firstManual, secondManual]) {
      const paid = await client.json('/api/payments/status', { ticket: old.ticket });
      assert.equal(paid.status, 200); assert.equal(paid.data.status, 'paid');
      assert.equal((await orderFor(old.ticket)).payment_provider, 'manual_upi');
    }
    const freshManual = await newCheckout(removedOrigin);
    await expectManualPayment(removedOrigin, freshManual);
    assert.equal(fixture.createRequests, 1);
  });
  console.log('All isolated automatic-payment fallback checks passed.');
} catch (error) {
  failure = error.stack || String(error);
  console.error(failure); process.exitCode = 1;
} finally {
  await writeFile(outputDir + '/manual-fallback-results.json', JSON.stringify({ isolated: true, passed: failure === null, failure, migrations: fixture.migrations, results }, null, 2));
  await stopApp(); await fixture.close();
}
