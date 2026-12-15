// Focused acceptance for the launch catalogue against the actual production build.
// All credentials, cooking capacity, shipping weights, addresses and orders are
// disposable fixture data. Network access is restricted to loopback. No payment is made.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { expect } from 'playwright/test';
import { fixtureConfig as cfg, project, startFixture } from './fixture.mjs';

const outputDir = process.env.ELAM_CATALOGUE_OUTPUT_DIR || fileURLToPath(new URL('../../test-results/catalogue-launch/', import.meta.url));
const httpOnly = process.argv.includes('--http-only');
await mkdir(outputDir, { recursive: true });
await access(project + '.next/BUILD_ID');
const buildId = (await readFile(project + '.next/BUILD_ID', 'utf8')).trim();
const plan = JSON.parse(await readFile(project + 'docs/catalogue/launch-catalogue-data.json', 'utf8'));
const fixture = await startFixture();
await fixture.db.exec("update public.elam_delivery_regions set enabled=false where state_code='KL'");
await fixture.db.exec(await readFile(project + 'supabase/seeds/20261215_launch_catalogue.sql', 'utf8'));
await fixture.db.exec(await readFile(project + 'supabase/seeds/20261215_delivery_rates.sql', 'utf8'));
const product = (await fixture.db.query("select * from public.elam_products where handle='mixed-pickle'")).rows[0];
const packs = (await fixture.db.query('select * from public.elam_packs where product_id=$1 and deleted_at is null order by net_grams', [product.id])).rows;
const syntheticWeights = { 200: 350, 500: 700, 1000: 1200 };
const syntheticCapacity = 3;
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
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
  ELAM_PAYMENT_PROVIDER: 'manual_upi', ELAM_MERCHANT_UPI_ID: 'fixture-only@invalid', ELAM_UPI_PAYEE_NAME: 'Isolated Fixture Only',
  RAZORPAY_KEY_ID: '', RAZORPAY_KEY_SECRET: '', RAZORPAY_WEBHOOK_SECRET: '', ELAM_QA_FIXTURE_ORIGIN: fixture.origin,
});
const log = createWriteStream(outputDir + '/next.log');
const app = spawn(process.execPath, ['--import', project + 'tests/integration/fetch-hook.mjs',
  project + 'node_modules/next/dist/bin/next', 'start', '--hostname', '127.0.0.1', '--port', String(port)],
{ cwd: project, env, stdio: ['ignore', 'pipe', 'pipe'] });
app.stdout.pipe(log); app.stderr.pipe(log);
const results = [], measurements = [], errors = [], screenshots = [], blockedRequests = [];
let browser, lastPage, failure, checkoutEvidence;

async function until(check, timeout = 40_000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) { if (await check()) return; await wait(60); }
  throw Error('Timed out awaiting the isolated production build.');
}
async function check(name, run) {
  const started = Date.now();
  try { await run(); results.push({ name, passed: true, ms: Date.now() - started }); console.log('PASS ' + name); }
  catch (error) { results.push({ name, passed: false, ms: Date.now() - started, error: error.stack || String(error) }); throw error; }
}
async function context(options = {}) {
  const ctx = await browser.newContext({ baseURL: origin, viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce', ...options });
  ctx.setDefaultTimeout(10_000); ctx.setDefaultNavigationTimeout(20_000);
  await ctx.route('**/*', route => {
    const request = route.request();
    if (['127.0.0.1', 'localhost'].includes(new URL(request.url()).hostname)) return route.continue();
    blockedRequests.push(request.url());
    return route.abort();
  });
  ctx.on('page', page => {
    page.on('pageerror', error => errors.push(String(error)));
    page.on('console', message => { if (/hydration|hydrated.*didn.t match/i.test(message.text())) errors.push(message.text()); });
  });
  return ctx;
}
async function login(ctx) {
  const page = await ctx.newPage(); lastPage = page;
  await page.goto('/admin/login');
  await page.getByLabel('Email address').fill('fixture@example.invalid');
  await page.getByLabel('Password', { exact: true }).fill('fixture-password-123');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.waitForURL(origin + '/admin');
  await expect(page.getByRole('heading', { name: 'Your pantry.', exact: true })).toBeVisible();
  return page;
}
async function inspectLayout(page, label) {
  const state = await page.evaluate(() => {
    const viewport = document.documentElement.clientWidth;
    const visible = element => { const style = getComputedStyle(element), box = element.getBoundingClientRect(); return style.display !== 'none' && style.visibility !== 'hidden' && box.width > 0 && box.height > 0; };
    const outside = [...document.querySelectorAll('main h1,main h2,main input,main select,main textarea,main button,main form,main fieldset,main .admin-card,main .cart-line,main .cart-summary')]
      .filter(visible).map(element => { const box = element.getBoundingClientRect(); return { tag: element.tagName, text: (element.getAttribute('name') || element.textContent || '').trim().slice(0, 80), left: box.left, right: box.right }; })
      .filter(element => element.left < -1 || element.right > viewport + 1);
    return { viewport, scrollWidth: document.documentElement.scrollWidth, outside };
  });
  measurements.push({ label, ...state });
  assert.ok(state.scrollWidth <= state.viewport + 1, label + ' has horizontal page overflow: ' + JSON.stringify(state));
  assert.deepEqual(state.outside, [], label + ' has a clipped form, control or heading');
}
async function screenshot(page, name, locator) {
  const path = outputDir + '/' + name;
  if (locator) await locator.screenshot({ path }); else await page.screenshot({ path, fullPage: true });
  screenshots.push(name);
}
async function submit(page, form, path, label) {
  const response = page.waitForResponse(result => new URL(result.url()).pathname === path && result.request().method() === 'POST');
  await form.getByRole('button', { name: label, exact: true }).click();
  const received = await response, body = await received.json();
  assert.equal(received.status(), 200, JSON.stringify(body));
  assert.equal(body.ok, true, JSON.stringify(body));
  await expect(form).toHaveAttribute('aria-busy', 'false');
  return body;
}

function httpClient() {
  const cookies = new Map();
  return {
    async request(path, options = {}) {
      const response = await fetch(origin + path, { redirect: 'manual', ...options, headers: {
        Accept: 'application/json', Origin: origin,
        ...(cookies.size ? { Cookie: [...cookies].map(([key, value]) => key + '=' + value).join('; ') } : {}), ...options.headers,
      } });
      for (const value of response.headers.getSetCookie()) {
        const pair = value.split(';')[0], index = pair.indexOf('='); cookies.set(pair.slice(0, index), pair.slice(index + 1));
      }
      const raw = await response.text(); let data; try { data = JSON.parse(raw); } catch { data = raw; }
      return { status: response.status, data };
    },
    form(path, fields) { return this.request(path, { method: 'POST', body: new URLSearchParams(fields) }); },
  };
}
async function runHttpAcceptance() {
  const admin = httpClient(), buyer = httpClient();
  const bandFields = { max_weight_kg: '5' };
  for (const [index, band] of plan.delivery.bands.entries()) {
    bandFields['tier_' + index + '_max_kg'] = String(band.max_weight_grams / 1000);
    bandFields['tier_' + index + '_postage'] = (band.postal_including_gst_paise / 100).toFixed(2);
    bandFields['tier_' + index + '_packing'] = ((band.customer_charge_paise - band.postal_including_gst_paise) / 100).toFixed(2);
  }
  await check('HTTP: staged rates render for an authenticated owner and cannot activate without verification', async () => {
    const login = await admin.form('/api/session/login', { email: 'fixture@example.invalid', password: 'fixture-password-123' });
    assert.equal(login.status, 200, JSON.stringify(login.data)); assert.equal(login.data.next, '/admin');
    const page = await admin.request('/admin/delivery');
    assert.equal(page.status, 200); assert.match(page.data, /Some saved rates are awaiting review/);
    for (let i = 0; i < 7; i++) assert.ok(page.data.includes('name="tier_' + i + '_max_kg"'));
    const denied = await admin.form('/api/pantry/admin/weight-rates', bandFields);
    assert.equal(denied.status, 400); assert.equal(denied.data.ok, false);
    assert.deepEqual((await fixture.db.query("select enabled,rate_mode from public.elam_delivery_regions where state_code='KL'")).rows[0], { enabled: false, rate_mode: 'flat' });
    const pin = await buyer.request('/api/upi/pin?pin=676504');
    assert.equal(pin.status, 200); assert.equal(pin.data.available, false);
  });
  await check('HTTP: verified admin rate form activates exactly seven reviewed bands', async () => {
    const saved = await admin.form('/api/pantry/admin/weight-rates', { ...bandFields, verified: 'on' });
    assert.equal(saved.status, 200, JSON.stringify(saved.data)); assert.equal(saved.data.ok, true);
    assert.deepEqual((await fixture.db.query("select enabled,rate_mode from public.elam_delivery_regions where state_code='KL'")).rows[0], { enabled: true, rate_mode: 'weight_tiers' });
    const rows = (await fixture.db.query('select * from public.elam_delivery_weight_rates order by max_weight_grams')).rows;
    assert.equal(rows.length, 7);
    for (const [index, band] of rows.entries()) {
      assert.ok(band.reviewed_at); assert.equal(band.max_weight_grams, plan.delivery.bands[index].max_weight_grams);
      assert.equal(band.postage_paise + band.packing_paise, plan.delivery.bands[index].customer_charge_paise);
    }
    const page = await admin.request('/admin/delivery');
    assert.equal(page.status, 200); assert.match(page.data, /Weight bands for delivery and packing/);
    assert.doesNotMatch(page.data, /Some saved rates are awaiting review/);
    const pin = await buyer.request('/api/upi/pin?pin=676504');
    assert.equal(pin.status, 200); assert.deepEqual(pin.data, { available: true });
  });
  await check('HTTP: three blank-weight draft forms render and actual admin actions activate only the synthetic fixture', async () => {
    const page = await admin.request('/admin/products/' + product.id);
    assert.equal(page.status, 200);
    const forms = [...page.data.matchAll(/<form(?=[^>]*action="\/api\/pantry\/admin\/pack")[^>]*>[\s\S]*?<\/form>/g)].map(match => match[0]).filter(form => form.includes('name="id"'));
    assert.equal(forms.length, 3);
    for (const form of forms) {
      const shipping = form.match(/<input\b[^>]*\bname="shipping"[^>]*>/)?.[0];
      assert.ok(shipping); assert.match(shipping, /value=""/);
    }
    const draftQuote = await buyer.form('/api/bag/add', { handle: 'mixed-pickle', variant: packs[0].id, quantity: '1' });
    assert.equal(draftQuote.status, 409, 'Unpublished drafts must remain unavailable.');
    for (const size of packs) {
      const saved = await admin.form('/api/pantry/admin/pack', { product: product.id, id: size.id,
        net: String(size.net_grams >= 1000 ? size.net_grams / 1000 : size.net_grams), net_unit: size.net_grams >= 1000 ? 'kg' : 'g',
        shipping: String(syntheticWeights[size.net_grams]), price: (size.price_paise / 100).toFixed(2), active: 'on' });
      assert.equal(saved.status, 200, JSON.stringify(saved.data)); assert.equal(saved.data.ok, true);
      const stock = await admin.form('/api/pantry/admin/stock', { pack: size.id, delta: String(syntheticCapacity),
        reason: 'Synthetic HTTP fixture capacity only', operation: randomUUID() });
      assert.equal(stock.status, 200, JSON.stringify(stock.data)); assert.equal(stock.data.ok, true);
    }
    const published = await admin.form('/api/pantry/admin/publish', { id: product.id, published: 'true' });
    assert.equal(published.status, 200, JSON.stringify(published.data)); assert.equal(published.data.ok, true);
    const rows = (await fixture.db.query('select net_grams,shipping_grams,stock_on_hand,reserved,active from public.elam_packs where product_id=$1 order by net_grams', [product.id])).rows;
    assert.deepEqual(rows, packs.map(size => ({ net_grams: size.net_grams, shipping_grams: syntheticWeights[size.net_grams], stock_on_hand: syntheticCapacity, reserved: 0, active: true })));
  });
  await check('HTTP: actual shop, three-size product selector, mixed cart and checkout HTML render', async () => {
    const shop = await buyer.request('/shop'), detail = await buyer.request('/pickles/mixed-pickle');
    assert.equal(shop.status, 200); assert.equal(detail.status, 200);
    assert.ok(shop.data.includes('href="/pickles/mixed-pickle"'));
    for (const size of packs) {
      const label = size.net_grams >= 1000 ? size.net_grams / 1000 + ' kg' : size.net_grams + ' g';
      assert.match(detail.data, new RegExp('<option[^>]*value="' + size.id + '"[^>]*>' + label + '</option>'));
      const added = await buyer.form('/api/bag/add', { handle: 'mixed-pickle', variant: size.id, quantity: '1' });
      assert.equal(added.status, 200, JSON.stringify(added.data)); assert.equal(added.data.ok, true);
    }
    const cart = await buyer.request('/cart');
    assert.equal(cart.status, 200); assert.equal((cart.data.match(/class="cart-line"/g) || []).length, 3); assert.ok(cart.data.includes('₹597'));
    const checkout = await buyer.request('/checkout');
    assert.equal(checkout.status, 200); assert.ok(checkout.data.includes('name="pin"')); assert.ok(checkout.data.includes('name="address1"'));
  });
  await check('HTTP: quote, placement, payment-page amount and retry agree on one gross-weight band without a payment', async () => {
    const quoted = await buyer.form('/api/checkout/quote', { pin: '676504' });
    assert.equal(quoted.status, 200, JSON.stringify(quoted.data));
    const expected = { subtotal: 59700, postage: 33900, total: 93600 };
    assert.deepEqual({ subtotal: quoted.data.subtotal, postage: quoted.data.postage, total: quoted.data.total }, expected);
    const fields = { attempt: quoted.data.attempt, name: 'Catalogue HTTP Fixture', phone: '9876500652', email: 'catalogue@example.invalid',
      address1: 'Fixture House, QA Lane', address2: '', city: 'Kodur', pin: '676504' };
    const placed = await buyer.form('/api/checkout/place', fields);
    assert.equal(placed.status, 200, JSON.stringify(placed.data)); assert.match(placed.data.next, /^\/pay\/[a-f0-9-]{36}$/);
    const ticket = placed.data.next.slice('/pay/'.length);
    const order = (await fixture.db.query('select * from public.elam_upi_orders where ticket=$1', [ticket])).rows[0];
    assert.deepEqual({ subtotal: order.subtotal_paise, postage: order.postage_paise, total: order.total_paise }, expected);
    assert.equal(order.payment_status, 'pending'); assert.equal(order.payment_provider, 'manual_upi'); assert.equal(order.inventory_committed, false);
    const lines = (await fixture.db.query('select pack_id,quantity,unit_paise,preparation from public.elam_upi_lines where order_id=$1', [order.id])).rows;
    assert.equal(lines.length, 3);
    for (const size of packs) assert.deepEqual(lines.find(line => line.pack_id === size.id), { pack_id: size.id, quantity: 1, unit_paise: size.price_paise, preparation: 'to_order' });
    const payment = await buyer.request(placed.data.next);
    assert.equal(payment.status, 200); assert.match(payment.data, /Delivery &amp; packing/); assert.ok(payment.data.includes('₹339')); assert.ok(payment.data.includes('₹936'));
    const replay = await buyer.form('/api/checkout/place', fields);
    assert.equal(replay.status, 200); assert.equal(replay.data.next, placed.data.next);
    assert.equal((await fixture.db.query('select count(*)::int as n from public.elam_upi_orders')).rows[0].n, 1);
    const reservations = (await fixture.db.query('select net_grams,stock_on_hand,reserved from public.elam_packs where product_id=$1 order by net_grams', [product.id])).rows;
    assert.ok(reservations.every(size => size.stock_on_hand === syntheticCapacity && size.reserved === 1));
    assert.equal(fixture.providerRequests.length, 0); assert.equal(fixture.createRequests, 0);
    checkoutEvidence = { netGrams: 1700, syntheticPackedGrams: 2250, selectedBandGrams: 3000, ...expected,
      orderAmountsMatch: true, replayDidNotDuplicate: true, paymentStatus: order.payment_status, reservations };
  });
}

try {
  await until(async () => { if (app.exitCode !== null) throw Error('Next exited during startup; inspect next.log'); try { return (await fetch(origin + '/version')).ok; } catch { return false; } });
  if (httpOnly) {
    await runHttpAcceptance();
  } else {
  browser = await chromium.launch({ headless: true, ...(process.env.ELAM_TEST_BROWSER_EXECUTABLE ? { executablePath: process.env.ELAM_TEST_BROWSER_EXECUTABLE } : {}), args: ['--no-sandbox'] });
  const adminContext = await context(), admin = await login(adminContext);

  await check('Staged seven-band delivery profile appears in admin and stays paused until verified', async () => {
    await admin.goto('/admin/delivery');
    await expect(admin.getByText('Some saved rates are awaiting review.', { exact: false })).toBeVisible();
    const form = admin.locator('form[action="/api/pantry/admin/weight-rates"]');
    for (const [index, expected] of plan.delivery.bands.entries()) {
      assert.equal(Number(await form.locator('[name="tier_' + index + '_max_kg"]').inputValue()) * 1000, expected.max_weight_grams);
      assert.equal(Math.round(Number(await form.locator('[name="tier_' + index + '_postage"]').inputValue()) * 100), expected.postal_including_gst_paise);
      assert.equal(Math.round(Number(await form.locator('[name="tier_' + index + '_packing"]').inputValue()) * 100), expected.customer_charge_paise - expected.postal_including_gst_paise);
    }
    await form.getByRole('button', { name: 'Add weight band', exact: true }).click();
    await expect(form.locator('[name="tier_7_max_kg"]')).toBeVisible();
    await form.getByRole('button', { name: 'Remove band 8', exact: true }).click();
    await expect(form.locator('[name="tier_7_max_kg"]')).toHaveCount(0);
    await form.getByRole('button', { name: 'Save and use weight bands', exact: true }).click();
    assert.deepEqual((await fixture.db.query("select enabled,rate_mode from public.elam_delivery_regions where state_code='KL'")).rows[0], { enabled: false, rate_mode: 'flat' });
    for (const width of [1440, 390, 320]) {
      await admin.setViewportSize({ width, height: width === 1440 ? 1000 : 844 });
      await inspectLayout(admin, 'staged-delivery ' + width);
    }
    await admin.setViewportSize({ width: 1440, height: 1000 });
    await screenshot(admin, '1440-delivery-staged.png');
    await form.locator('[name="verified"]').check();
    await submit(admin, form, '/api/pantry/admin/weight-rates', 'Save and use weight bands');
    await expect(admin.getByText('Some saved rates are awaiting review.', { exact: false })).toHaveCount(0);
    assert.deepEqual((await fixture.db.query("select enabled,rate_mode from public.elam_delivery_regions where state_code='KL'")).rows[0], { enabled: true, rate_mode: 'weight_tiers' });
    assert.equal((await fixture.db.query('select count(*)::int as n from public.elam_delivery_weight_rates where reviewed_at is null')).rows[0].n, 0);
  });

  await check('All three blank-weight draft size editors fit 1440px, 390px and 320px', async () => {
    for (const width of [1440, 390, 320]) {
      await admin.setViewportSize({ width, height: width === 1440 ? 1000 : 844 });
      await admin.goto('/admin/products/' + product.id);
      await expect(admin.getByRole('heading', { name: 'Product details · Draft', exact: true })).toBeVisible();
      const forms = admin.locator('form[action="/api/pantry/admin/pack"]:has(input[name="id"])');
      await expect(forms).toHaveCount(3);
      for (const [index, size] of packs.entries()) {
        const form = forms.nth(index);
        await expect(form.locator('[name="shipping"]')).toHaveValue('');
        await expect(form.locator('[name="active"]')).not.toBeChecked();
        assert.equal(Number(await form.locator('[name="price"]').inputValue()) * 100, size.price_paise);
      }
      await inspectLayout(admin, 'draft-three-sizes ' + width);
      if (width === 390 || width === 320) {
        const sizes = admin.locator('section.admin-card').filter({ has: admin.getByRole('heading', { name: 'Sizes, prices and capacity', exact: true }) });
        await screenshot(admin, width + '-draft-sizes.png', sizes);
      }
    }
  });

  await check('Admin forms save synthetic measured weights and publish the three-size fixture product', async () => {
    await admin.setViewportSize({ width: 1440, height: 1000 });
    await admin.goto('/admin/products/' + product.id);
    for (const size of packs) {
      const form = admin.locator('form[action="/api/pantry/admin/pack"]:has(input[name="id"][value="' + size.id + '"])');
      await form.locator('[name="shipping"]').fill(String(syntheticWeights[size.net_grams]));
      await form.locator('[name="active"]').check();
      await submit(admin, form, '/api/pantry/admin/pack', 'Save size');
      await fixture.db.query("select public.elam_upi_stock($1,$2,'Synthetic browser fixture capacity only',$3,$4)", [size.id, syntheticCapacity, cfg.owner, randomUUID()]);
    }
    await submit(admin, admin.locator('form[action="/api/pantry/admin/publish"]'), '/api/pantry/admin/publish', 'Publish after review');
    await expect(admin.getByRole('heading', { name: 'Product details · Live', exact: true })).toBeVisible();
    const active = (await fixture.db.query('select net_grams,shipping_grams,stock_on_hand,reserved,active from public.elam_packs where product_id=$1 order by net_grams', [product.id])).rows;
    assert.deepEqual(active, packs.map(size => ({ net_grams: size.net_grams, shipping_grams: syntheticWeights[size.net_grams], stock_on_hand: syntheticCapacity, reserved: 0, active: true })));
  });
  await adminContext.close();

  await check('Actual shop and product pages expose all three size prices on desktop and narrow screens', async () => {
    for (const width of [1440, 390, 320]) {
      const ctx = await context({ viewport: { width, height: width === 1440 ? 1000 : 844 }, ...(width < 500 ? { isMobile: true, hasTouch: true } : {}) });
      const page = await ctx.newPage(); lastPage = page;
      await page.goto('/shop');
      const card = page.locator('a.product-card[href="/pickles/mixed-pickle"]');
      await expect(card).toContainText('Mixed Pickle');
      await expect(card).toContainText('₹89');
      await inspectLayout(page, 'live-shop ' + width);
      await card.click();
      await page.waitForURL('**/pickles/mixed-pickle');
      const selector = page.getByRole('combobox', { name: 'Pickle weight', exact: true });
      assert.deepEqual(await selector.locator('option').allTextContents(), ['200 g', '500 g', '1 kg']);
      for (const size of packs) {
        await selector.selectOption(size.id);
        await expect(page.locator('.detail-price')).toHaveText('₹' + size.price_paise / 100);
      }
      await expect(page.getByText('Preparation slots available', { exact: true })).toBeVisible();
      await inspectLayout(page, 'live-three-size-product ' + width);
      if (width === 1440) await screenshot(page, '1440-active-product.png');
      await ctx.close();
    }
  });

  await check('Mixed-size mobile checkout applies the gross-weight band once and saves the exact reviewed total', async () => {
    const ctx = await context({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const page = await ctx.newPage(); lastPage = page;
    for (const size of packs) {
      await page.goto('/pickles/mixed-pickle');
      await page.getByRole('combobox', { name: 'Pickle weight', exact: true }).selectOption(size.id);
      await page.getByRole('button', { name: 'Add to bag', exact: true }).tap();
      await page.waitForURL('**/cart');
    }
    await expect(page.locator('.cart-line')).toHaveCount(3);
    const subtotal = packs.reduce((sum, size) => sum + size.price_paise, 0);
    const grams = packs.reduce((sum, size) => sum + syntheticWeights[size.net_grams], 0);
    const band = plan.delivery.bands.find(rate => rate.max_weight_grams >= grams);
    const expected = { subtotal, postage: band.customer_charge_paise, total: subtotal + band.customer_charge_paise };
    assert.deepEqual(expected, { subtotal: 59700, postage: 33900, total: 93600 });
    await expect(page.locator('.cart-summary')).toContainText('₹597');
    await inspectLayout(page, 'mixed-size-cart 390');
    await page.getByRole('link', { name: 'Continue to delivery', exact: true }).tap();
    await page.waitForURL('**/checkout');
    const details = { name: 'Catalogue Fixture Customer', phone: '9876500651', email: 'catalogue@example.invalid',
      address1: 'Fixture House, QA Lane', address2: '', city: 'Kodur', pin: '676504' };
    for (const [name, value] of Object.entries(details)) await page.locator('[name="' + name + '"]').fill(value);
    const quoteResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/checkout/quote' && response.request().method() === 'POST');
    await page.getByRole('button', { name: 'Check delivery and total', exact: true }).tap();
    const quotedResponse = await quoteResponse, quoted = await quotedResponse.json();
    assert.equal(quotedResponse.status(), 200, JSON.stringify(quoted));
    assert.deepEqual({ subtotal: quoted.subtotal, postage: quoted.postage, total: quoted.total }, expected);
    const review = page.locator('.checkout-form .panel[role="status"]');
    await expect(review).toContainText('Delivery & packing: ₹339.00');
    await expect(review).toContainText('Exact amount to pay: ₹936.00');
    await inspectLayout(page, 'reviewed-checkout 390');
    await screenshot(page, '390-checkout-review.png');
    const placementResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/checkout/place' && response.request().method() === 'POST');
    await page.getByRole('button', { name: 'Place order and continue to payment', exact: true }).tap();
    const placedResponse = await placementResponse, placed = await placedResponse.json();
    assert.equal(placedResponse.status(), 200, JSON.stringify(placed));
    await page.waitForURL('**/pay/**');
    const ticket = new URL(page.url()).pathname.split('/').at(-1);
    const order = (await fixture.db.query('select * from public.elam_upi_orders where ticket=$1', [ticket])).rows[0];
    assert.deepEqual({ subtotal: order.subtotal_paise, postage: order.postage_paise, total: order.total_paise }, expected);
    assert.equal(order.payment_provider, 'manual_upi'); assert.equal(order.payment_status, 'pending');
    assert.equal(order.inventory_committed, false); assert.equal(order.gateway_order_id, null);
    const savedLines = (await fixture.db.query('select pack_id,quantity,unit_paise,preparation from public.elam_upi_lines where order_id=$1', [order.id])).rows;
    assert.equal(savedLines.length, 3);
    for (const size of packs) {
      const line = savedLines.find(item => item.pack_id === size.id);
      assert.deepEqual(line, { pack_id: size.id, quantity: 1, unit_paise: size.price_paise, preparation: 'to_order' });
    }
    await expect(page.locator('main')).toContainText('Delivery & packing: ₹339');
    await expect(page.getByRole('link', { name: 'Pay with a UPI app', exact: true })).toBeVisible();
    const replay = await ctx.request.post('/api/checkout/place', { headers: { Origin: origin, Accept: 'application/json' }, form: { ...details, attempt: quoted.attempt } });
    assert.equal(replay.status(), 200);
    assert.equal((await replay.json()).next, placed.next);
    assert.equal((await fixture.db.query('select count(*)::int as n from public.elam_upi_orders')).rows[0].n, 1);
    const reservations = (await fixture.db.query('select net_grams,stock_on_hand,reserved from public.elam_packs where product_id=$1 order by net_grams', [product.id])).rows;
    assert.ok(reservations.every(size => size.stock_on_hand === syntheticCapacity && size.reserved === 1));
    checkoutEvidence = { netGrams: 1700, syntheticPackedGrams: grams, selectedBandGrams: band.max_weight_grams, ...expected,
      orderAmountsMatch: true, replayDidNotDuplicate: true, paymentStatus: order.payment_status, reservations };
    await ctx.close();
  });

  await check('No browser exception, hydration mismatch, external request or provider payment', async () => {
    assert.deepEqual(errors, []); assert.deepEqual(blockedRequests, []);
    assert.equal(fixture.providerRequests.length, 0); assert.equal(fixture.createRequests, 0);
  });
  }
} catch (error) {
  failure = error.stack || String(error); console.error(failure); process.exitCode = 1;
  if (lastPage && !lastPage.isClosed()) await screenshot(lastPage, 'failure.png').catch(() => {});
} finally {
  await browser?.close();
  await writeFile(outputDir + (httpOnly ? '/http-results.json' : '/results.json'), JSON.stringify({
    isolated: true, noPaymentMade: true, buildId, mode: httpOnly ? 'http-only' : 'browser',
    visualChecks: httpOnly ? 'Not executed in HTTP-only mode.' : measurements.length ? 'Executed; inspect results.' : 'Not executed; browser startup failed.',
    browserExecutable: process.env.ELAM_TEST_BROWSER_EXECUTABLE || 'Playwright Chromium',
    passed: !failure, failure, results, measurements, screenshots, errors, blockedRequests,
    syntheticWeights, syntheticCapacity, checkoutEvidence, migrations: fixture.migrations,
  }, null, 2));
  if (app.exitCode === null) {
    const exited = new Promise(resolve => app.once('exit', resolve)); app.kill('SIGTERM');
    await Promise.race([exited, wait(4000)]); if (app.exitCode === null) app.kill('SIGKILL');
  }
  log.end(); await fixture.close();
}
