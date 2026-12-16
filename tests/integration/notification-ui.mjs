// Focused acceptance against a production Next build and disposable PGlite DB.
// Notifications are disabled, credentials are synthetic, and all network access
// is restricted to the loopback fixture. No provider/account/payment is used.
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { access, mkdir, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { expect } from 'playwright/test';
import { fixtureConfig as cfg, project, startFixture } from './fixture.mjs';

const outputDir = process.env.ELAM_NOTIFICATION_UI_OUTPUT_DIR
  || fileURLToPath(new URL('../../test-results/notification-ui/', import.meta.url));
const httpOnly = process.argv.includes('--http-only');
await mkdir(outputDir, { recursive: true });
await access(project + '.next/BUILD_ID');
const fixture = await startFixture();
await fixture.db.query('update public.elam_business set details=details||$1::jsonb', [JSON.stringify({
  supportPhone: '+916238933779', supportWhatsApp: '916238933779', supportEmail: '', supportHours: '',
})]);
const probe = net.createServer();
await new Promise(resolve => probe.listen(0, '127.0.0.1', resolve));
const port = probe.address().port;
await new Promise(resolve => probe.close(resolve));
const origin = 'http://127.0.0.1:' + port;
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
  !/^(SUPABASE|ELAM|RAZORPAY|RESEND|TELEGRAM|WHATSAPP|SHOPIFY|NEXT_PUBLIC)_|^(SITE_URL|ENABLE_CHECKOUT|NODE_OPTIONS|CONTEXT|NETLIFY_CONTEXT)$/.test(key)));
Object.assign(env, {
  NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1', SITE_URL: origin, ENABLE_CHECKOUT: 'true',
  SUPABASE_URL: fixture.origin, SUPABASE_PUBLISHABLE_KEY: cfg.publicKey, SUPABASE_SECRET_KEY: cfg.serviceKey,
  ELAM_BAG_SECRET: cfg.bagSecret, ELAM_MAINTENANCE_SECRET: cfg.maintenanceSecret,
  ELAM_PAYMENT_PROVIDER: 'manual_upi', ELAM_MERCHANT_UPI_ID: 'fixture-only@invalid', ELAM_UPI_PAYEE_NAME: 'Isolated Fixture Only',
  ELAM_NOTIFICATIONS_ENABLED: 'false', ELAM_NOTIFICATION_RUNTIME: '', ELAM_RUN_MAINTENANCE: 'false',
  ELAM_QA_FIXTURE_ORIGIN: fixture.origin,
});
const log = createWriteStream(outputDir + '/next.log');
const app = spawn(process.execPath, ['--import', project + 'tests/integration/fetch-hook.mjs',
  project + 'node_modules/next/dist/bin/next', 'start', '--hostname', '127.0.0.1', '--port', String(port)],
{ cwd: project, env, stdio: ['ignore', 'pipe', 'pipe'] });
app.stdout.pipe(log); app.stderr.pipe(log);
const results = [], measurements = [], browserErrors = [], externalRequests = [];
let browser, failure, order;
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check, timeout = 30_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) { if (await check()) return; await wait(50); }
  throw new Error('The isolated UI fixture did not become ready. See next.log.');
}
async function check(name, action) {
  const started = Date.now();
  try { await action(); results.push({ name, passed: true, ms: Date.now() - started }); console.log('PASS ' + name); }
  catch (error) { results.push({ name, passed: false, ms: Date.now() - started, error: error.stack || String(error) }); throw error; }
}
async function context(options = {}) {
  const ctx = await browser.newContext({ baseURL: origin, viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce', ...options });
  ctx.setDefaultTimeout(10_000); ctx.setDefaultNavigationTimeout(20_000);
  await ctx.route('**/*', route => {
    if (['127.0.0.1', 'localhost'].includes(new URL(route.request().url()).hostname)) return route.continue();
    externalRequests.push(new URL(route.request().url()).hostname); return route.abort();
  });
  ctx.on('page', page => {
    page.on('pageerror', error => browserErrors.push(String(error)));
    page.on('console', message => { if (/hydration|hydrated.*didn.t match/i.test(message.text())) browserErrors.push(message.text()); });
  });
  return ctx;
}
async function seedBag(ctx) {
  const payload = Buffer.from(JSON.stringify([{ pack: cfg.pack, quantity: 1 }])).toString('base64url');
  await ctx.addCookies([{ name: 'elam_bag', value: payload + '.' + createHmac('sha256', cfg.bagSecret).update(payload).digest('base64url'),
    url: origin, httpOnly: true, sameSite: 'Lax' }]);
}
async function inspectLayout(page, label) {
  const state = await page.evaluate(() => {
    const viewport = document.documentElement.clientWidth;
    const outside = [...document.querySelectorAll('main h1, main h2, main input, main select, main textarea, main button, main .panel, main .admin-card, main .support-actions a')]
      .filter(element => { const style = getComputedStyle(element), rect = element.getBoundingClientRect();
        return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0; })
      .map(element => ({ tag: element.tagName, text: (element.textContent || element.getAttribute('name') || '').trim().slice(0, 80),
        left: element.getBoundingClientRect().left, right: element.getBoundingClientRect().right }))
      .filter(element => element.left < -1 || element.right > viewport + 1);
    return { viewport, scrollWidth: document.documentElement.scrollWidth, outside };
  });
  measurements.push({ label, ...state });
  assert.ok(state.scrollWidth <= state.viewport + 1, label + ' horizontal overflow: ' + JSON.stringify(state));
  assert.deepEqual(state.outside, [], label + ' has clipped headings or controls');
}
async function login(ctx) {
  const page = await ctx.newPage(); await page.goto('/admin/login');
  await page.getByLabel('Email address').fill('fixture@example.invalid');
  await page.getByLabel('Password', { exact: true }).fill('fixture-password-123');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.waitForURL(origin + '/admin'); return page;
}

function httpClient() {
  const cookies = new Map();
  return {
    async request(path, options = {}) {
      const headers = { Accept: 'application/json', Origin: origin,
        ...(cookies.size ? { Cookie: [...cookies].map(([key, value]) => key + '=' + value).join('; ') } : {}),
        ...options.headers };
      const response = await fetch(origin + path, { redirect: 'manual', ...options, headers });
      for (const value of response.headers.getSetCookie()) {
        const [pair] = value.split(';'), index = pair.indexOf('=');
        cookies.set(pair.slice(0, index), pair.slice(index + 1));
      }
      const raw = await response.text(); let data;
      try { data = JSON.parse(raw); } catch { data = raw; }
      return { status: response.status, data, raw, headers: response.headers };
    },
    form(path, values) { return this.request(path, { method: 'POST', body: new URLSearchParams(values) }); },
  };
}
const renderedHtml = text => text.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '').replace(/<!--[\s\S]*?-->/g, '');

async function runHttpChecks() {
  const guest = httpClient(), admin = httpClient();
  await check('HTTP contact has the confirmed WhatsApp/call links without needing an email', async () => {
    const page = await guest.request('/contact'); assert.equal(page.status, 200);
    const html = renderedHtml(page.raw);
    assert.match(html, /href="https:\/\/wa\.me\/916238933779\?text=/);
    assert.match(html, /href="tel:\+916238933779"/);
    assert.match(html, /WhatsApp us/); assert.match(html, /Ask about wholesale/);
    assert.doesNotMatch(html, /opening soon|href="mailto:|24\/7|instant repl/i);
    assert.match(html, /target="_blank" rel="noopener noreferrer"/);
    await writeFile(outputDir + '/http-contact.html', page.raw);
  });
  await check('HTTP home, story and FAQ tell the aunt/Jannath story consistently', async () => {
    for (const path of ['/', '/story', '/faq']) {
      const page = await guest.request(path); assert.equal(page.status, 200);
      const html = renderedHtml(page.raw);
      assert.match(html, /aunt/); assert.match(html, /Jannath Food Products/); assert.match(html, /Kottakkal/);
      assert.doesNotMatch(html, /mother(?:’|&#x27;|'|&apos;)/i);
      if (path === '/story') {
        assert.match(html, /Down Hill/); assert.match(html, /Up Hill/);
        await writeFile(outputDir + '/http-story.html', page.raw);
      }
    }
  });
  await check('HTTP notification management requires sign-in and shows disabled empty setup', async () => {
    const denied = await guest.request('/admin/notifications');
    // Next may have started streaming before needAdmin redirects. In that case
    // the response is 200 with a redirect instruction rather than HTTP 307.
    assert.ok(denied.status === 307 || denied.status === 200);
    assert.ok((denied.headers.get('location') || '').includes('/admin/login')
      || /NEXT_REDIRECT[^<]*\/admin\/login/.test(denied.raw)
      || /http-equiv="refresh"[^>]*\/admin\/login/.test(denied.raw));
    assert.doesNotMatch(renderedHtml(denied.raw), /Saved notifications|notification-list/);
    const login = await admin.form('/api/session/login', { email: 'fixture@example.invalid', password: 'fixture-password-123' });
    assert.equal(login.status, 200);
    const page = await admin.request('/admin/notifications'); assert.equal(page.status, 200);
    const html = renderedHtml(page.raw);
    assert.match(html, /Finish notification setup/); assert.match(html, /No notification deliveries yet/);
    assert.doesNotMatch(html, /Notification queue is unavailable/);
    assert.match(html, /<button[^>]*disabled[^>]*>[\s\S]*?Process due updates now/);
    const dispatch = await admin.form('/api/admin/notifications', { action: 'dispatch' });
    assert.equal(dispatch.status, 409); assert.match(dispatch.data.message, /Configure and enable/);
  });
  await check('HTTP guest checkout keeps email optional and commits through the delayed notification-aware RPC', async () => {
    assert.equal((await guest.form('/api/bag/add', { handle: 'fixture-pickle', variant: cfg.pack, quantity: '1' })).status, 200);
    const page = await guest.request('/checkout'); assert.equal(page.status, 200);
    const html = renderedHtml(page.raw), email = /<input[^>]*name="email"[^>]*>/.exec(html)?.[0];
    assert.ok(email); assert.doesNotMatch(email, /\brequired(?:=|\s|>)/);
    assert.match(html, /Email \(optional\)/); assert.match(html, /Keep the private order link shown after checkout/);
    assert.doesNotMatch(html, /name="whatsapp_updates"/);
    await writeFile(outputDir + '/http-checkout.html', page.raw);
    const quote = await guest.form('/api/checkout/quote', { pin: '676504' });
    assert.equal(quote.status, 200); assert.equal(quote.data.total, 8500);
    fixture.controls.delayNextCheckoutPlaceMs = 400;
    const started = Date.now();
    const placed = await guest.form('/api/checkout/place', { attempt: quote.data.attempt, pin: '676504',
      name: 'HTTP Notification Customer', phone: '9876500492', email: '',
      address1: 'Isolated Test House', address2: '', city: 'Kodur' });
    assert.equal(placed.status, 200, JSON.stringify(placed.data));
    assert.ok(Date.now() - started >= 350); assert.equal(fixture.controls.delayNextCheckoutPlaceMs, 0);
    const ticket = placed.data.next.slice('/pay/'.length);
    order = (await fixture.db.query('select * from public.elam_upi_orders where ticket=$1', [ticket])).rows[0];
    assert.equal(order.email, ''); assert.equal(order.whatsapp_opt_in, false); assert.equal(order.notification_version, 1);
    assert.equal(order.payment_status, 'pending'); assert.equal(order.payment_provider, 'manual_upi');
    assert.equal((await fixture.db.query('select count(*)::int as n from public.elam_notification_events where order_id=$1', [order.id])).rows[0].n, 1);
    assert.equal((await fixture.db.query('select count(*)::int as n from public.elam_notification_deliveries')).rows[0].n, 0);
    const pay = await guest.request('/pay/' + ticket); assert.equal(pay.status, 200);
    assert.match(renderedHtml(pay.raw), /Your order updates/);
  });
  await check('HTTP admin displays the saved joined event and supports an exact order filter', async () => {
    await fixture.db.query("select public.elam_notification_expand(array['telegram']::text[],array[]::text[],false,100)");
    const page = await admin.request('/admin/notifications?order=' + order.id);
    assert.equal(page.status, 200); const html = renderedHtml(page.raw);
    assert.match(html, /Recent updates for this order/); assert.match(html, /Waiting to send/);
    assert.ok(html.includes('EL-' + String(order.order_no).padStart(6, '0')));
    assert.doesNotMatch(html, /Notification queue is unavailable/);
    await writeFile(outputDir + '/http-admin-notifications.html', page.raw);
    const other = await admin.request('/admin/notifications?order=' + randomUUID());
    assert.equal(other.status, 200); assert.match(renderedHtml(other.raw), /No notification deliveries yet/);
    const pending = (await fixture.db.query("select count(*)::int as n from public.elam_notification_deliveries where state='pending'")).rows[0].n;
    assert.equal(pending, 1);
  });
  await check('HTTP private-page permission withdrawal works with provider settings disabled', async () => {
    await fixture.db.query("update public.elam_upi_orders set whatsapp_opt_in=true,whatsapp_opt_in_at=now(),whatsapp_opt_in_version='order-updates-v1' where id=$1", [order.id]);
    const page = await guest.request('/track/' + order.ticket); assert.equal(page.status, 200);
    const html = renderedHtml(page.raw);
    assert.match(html, /Stop WhatsApp updates for this order/);
    assert.doesNotMatch(html, /WhatsApp updates are enabled/);
    await writeFile(outputDir + '/http-track.html', page.raw);
    const stopped = await guest.form('/api/order/notifications', { ticket: order.ticket, action: 'stop-whatsapp' });
    assert.equal(stopped.status, 200); assert.match(stopped.data.message, /WhatsApp updates are off/);
    const saved = (await fixture.db.query('select whatsapp_opt_in,payment_status,stage from public.elam_upi_orders where id=$1', [order.id])).rows[0];
    assert.equal(saved.whatsapp_opt_in, false); assert.equal(saved.payment_status, order.payment_status); assert.equal(saved.stage, order.stage);
    const refreshed = await guest.request('/track/' + order.ticket);
    assert.doesNotMatch(renderedHtml(refreshed.raw), /Stop WhatsApp updates for this order/);
    assert.match(renderedHtml(refreshed.raw), /Your order updates/);
  });
  await check('HTTP acceptance leaves every notification unsent and uses no payment provider', async () => {
    assert.equal(fixture.providerRequests.length, 0);
    assert.equal((await fixture.db.query("select count(*)::int as n from public.elam_notification_deliveries where state in ('processing','sent')")).rows[0].n, 0);
  });
}

try {
  await until(async () => {
    if (app.exitCode !== null) throw new Error('Next exited before startup. See next.log.');
    try { return (await fetch(origin + '/version')).ok; } catch { return false; }
  });
  if (httpOnly) await runHttpChecks();
  else {
  browser = await chromium.launch({ headless: true, args: ['--no-sandbox'],
    ...(process.env.ELAM_TEST_BROWSER_EXECUTABLE ? { executablePath: process.env.ELAM_TEST_BROWSER_EXECUTABLE } : {}) });

  await check('Contact, story and optional checkout details fit 1440, 390 and 320 pixels', async () => {
    for (const width of [1440, 390, 320]) {
      const ctx = await context({ viewport: { width, height: width === 1440 ? 1000 : 844 } });
      await seedBag(ctx); const page = await ctx.newPage();
      assert.equal((await page.goto('/contact')).status(), 200);
      const support = page.getByRole('link', { name: /^WhatsApp us/ });
      const chat = new URL(await support.getAttribute('href'));
      assert.equal(chat.origin, 'https://wa.me'); assert.equal(chat.pathname, '/916238933779');
      assert.match(chat.searchParams.get('text'), /question about your pickles or an order/);
      assert.match(await support.getAttribute('rel'), /noopener/);
      assert.equal(await page.getByRole('link', { name: /^Call \+91/ }).getAttribute('href'), 'tel:+916238933779');
      assert.match(new URL(await page.getByRole('link', { name: /^Ask about wholesale/ }).getAttribute('href')).searchParams.get('text'), /Delivery PIN:/);
      assert.equal(await page.locator('a[href^="mailto:"]').count(), 0);
      assert.doesNotMatch(await page.locator('main').innerText(), /opening soon|24\/7|instant repl/i);
      await inspectLayout(page, 'contact ' + width);
      if (width === 390) await page.screenshot({ path: outputDir + '/390-contact.png', fullPage: true });
      assert.equal((await page.goto('/story')).status(), 200);
      const story = await page.locator('main').innerText();
      for (const text of ['aunt’s kitchen', 'Jannath Food Products', 'Down Hill', 'Up Hill', 'Kottakkal']) assert.ok(story.includes(text));
      assert.doesNotMatch(story, /mother/i); await inspectLayout(page, 'story ' + width);
      if (width === 1440) await page.screenshot({ path: outputDir + '/1440-story.png', fullPage: true });
      assert.equal((await page.goto('/checkout')).status(), 200);
      const email = page.getByLabel('Email (optional)', { exact: true });
      await expect(email).toBeVisible(); assert.equal(await email.getAttribute('required'), null);
      assert.equal(await page.locator('[name="whatsapp_updates"]').count(), 0);
      await expect(page.getByText(/Keep the private order link shown after checkout/)).toBeVisible();
      await inspectLayout(page, 'checkout ' + width);
      if (width === 320) await page.screenshot({ path: outputDir + '/320-checkout.png', fullPage: true });
      await ctx.close();
    }
  });

  const adminContext = await context(), adminPage = await login(adminContext);
  await check('Authenticated notifications page explains disabled setup and an empty queue', async () => {
    assert.equal((await adminPage.goto('/admin/notifications')).status(), 200);
    await expect(adminPage.getByRole('heading', { name: 'Finish notification setup' })).toBeVisible();
    await expect(adminPage.getByText('No notification deliveries yet.', { exact: false })).toBeVisible();
    await expect(adminPage.getByRole('button', { name: 'Process due updates now', exact: true })).toBeDisabled();
    assert.equal(await adminPage.locator('a[aria-current="page"][href="/admin/notifications"]').count(), 1);
    for (const width of [1440, 390, 320]) {
      await adminPage.setViewportSize({ width, height: width === 1440 ? 1000 : 844 });
      await inspectLayout(adminPage, 'empty admin notifications ' + width);
    }
  });

  await check('Guest checkout accepts blank email and records the new atomic order without sending', async () => {
    const ctx = await context({ viewport: { width: 390, height: 844 } });
    await seedBag(ctx); const page = await ctx.newPage(); await page.goto('/checkout');
    for (const [name, value] of Object.entries({ name: 'Notification UI Customer', phone: '9876500491',
      address1: 'Isolated Test House', city: 'Kodur', pin: '676504' })) await page.locator('[name="' + name + '"]').fill(value);
    await page.getByRole('button', { name: 'Check delivery and total', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Review your total' })).toBeVisible();
    fixture.controls.delayNextCheckoutPlaceMs = 400;
    const started = Date.now();
    await page.getByRole('button', { name: 'Place order and continue to payment', exact: true }).click();
    await expect(page.locator('[name="name"]')).toBeDisabled();
    await page.waitForURL('**/pay/**');
    assert.ok(Date.now() - started >= 350, 'the new RPC must retain the existing controlled placement delay');
    assert.equal(fixture.controls.delayNextCheckoutPlaceMs, 0);
    const ticket = new URL(page.url()).pathname.split('/').at(-1);
    order = (await fixture.db.query('select * from public.elam_upi_orders where ticket=$1', [ticket])).rows[0];
    assert.equal(order.email, ''); assert.equal(order.whatsapp_opt_in, false); assert.equal(order.notification_version, 1);
    assert.equal(order.payment_status, 'pending'); assert.equal(order.payment_provider, 'manual_upi');
    assert.equal((await fixture.db.query('select count(*)::int as n from public.elam_notification_events where order_id=$1', [order.id])).rows[0].n, 1);
    assert.equal((await fixture.db.query('select count(*)::int as n from public.elam_notification_deliveries')).rows[0].n, 0);
    await expect(page.getByRole('heading', { name: 'Your order updates' })).toBeVisible();
    await expect(page.getByText(/without an account/).last()).toBeVisible();
    await ctx.close();
  });

  await check('Admin queue renders joined events and filters by order while sends stay disabled', async () => {
    await fixture.db.query("select public.elam_notification_expand(array['telegram']::text[],array[]::text[],false,100)");
    assert.equal((await adminPage.goto('/admin/notifications?order=' + order.id)).status(), 200);
    await expect(adminPage.getByRole('heading', { name: 'Recent updates for this order' })).toBeVisible();
    await expect(adminPage.locator('.notification-list')).toContainText('EL-' + String(order.order_no).padStart(6, '0'));
    await expect(adminPage.locator('.notification-list')).toContainText('Waiting to send');
    await expect(adminPage.getByRole('button', { name: 'Process due updates now', exact: true })).toBeDisabled();
    for (const width of [1440, 390, 320]) {
      await adminPage.setViewportSize({ width, height: width === 1440 ? 1000 : 844 });
      await inspectLayout(adminPage, 'populated admin notifications ' + width);
      if (width === 390) await adminPage.screenshot({ path: outputDir + '/390-admin-notifications.png', fullPage: true });
    }
    await adminPage.goto('/admin/notifications?order=' + randomUUID());
    assert.equal(await adminPage.locator('.notification-list > li').count(), 0);
    assert.equal((await fixture.db.query("select count(*)::int as n from public.elam_notification_deliveries where state='pending'")).rows[0].n, 1);
  });

  await check('Private order page can withdraw WhatsApp permission even while the provider is disabled', async () => {
    await fixture.db.query("update public.elam_upi_orders set whatsapp_opt_in=true,whatsapp_opt_in_at=now(),whatsapp_opt_in_version='order-updates-v1' where id=$1", [order.id]);
    const ctx = await context(), page = await ctx.newPage();
    assert.equal((await page.goto('/track/' + order.ticket)).status(), 200);
    await expect(page.getByRole('heading', { name: 'Your order updates' })).toBeVisible();
    const stop = page.getByRole('button', { name: 'Stop WhatsApp updates for this order', exact: true });
    await expect(stop).toBeVisible();
    assert.doesNotMatch(await page.locator('main').innerText(), /WhatsApp updates are enabled/);
    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: width === 1440 ? 1000 : 844 });
      await inspectLayout(page, 'private order updates ' + width);
      if (width === 320) await page.screenshot({ path: outputDir + '/320-order-opt-out.png', fullPage: true });
    }
    await stop.click();
    await until(async () => (await fixture.db.query('select whatsapp_opt_in from public.elam_upi_orders where id=$1', [order.id])).rows[0].whatsapp_opt_in === false);
    await page.reload(); await expect(page.getByRole('button', { name: 'Stop WhatsApp updates for this order', exact: true })).toHaveCount(0);
    const saved = (await fixture.db.query('select payment_status,stage from public.elam_upi_orders where id=$1', [order.id])).rows[0];
    assert.equal(saved.payment_status, order.payment_status); assert.equal(saved.stage, order.stage);
    await ctx.close();
  });

  await adminContext.close();
  await check('Browser is clean and notification/provider side effects remain absent', async () => {
    assert.deepEqual(browserErrors, []); assert.deepEqual(externalRequests, []); assert.equal(fixture.providerRequests.length, 0);
    const counts = (await fixture.db.query("select count(*)::int as n from public.elam_notification_deliveries where state in ('processing','sent')")).rows[0];
    assert.equal(counts.n, 0);
  });
  }
} catch (error) {
  failure = error.stack || String(error); console.error(failure); process.exitCode = 1;
} finally {
  await browser?.close();
  await writeFile(outputDir + '/results.json', JSON.stringify({ isolated: true, mode: httpOnly ? 'http-only' : 'browser',
    browserRendered: !httpOnly, notificationSendsEnabled: false,
    passed: !failure, failure, results, measurements, browserErrors, externalRequests }, null, 2));
  if (app.exitCode === null) {
    const exited = new Promise(resolve => app.once('exit', resolve)); app.kill('SIGTERM');
    await Promise.race([exited, wait(4_000)]);
    if (app.exitCode === null && app.signalCode === null) app.kill('SIGKILL');
  }
  log.end(); await fixture.close();
}
