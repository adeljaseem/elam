// Browser acceptance against the isolated local Postgres/provider fixture only.
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { expect } from 'playwright/test';
import { fixtureConfig } from './fixture.mjs';

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const storageKey = 'elam.checkout.pending.v1';
async function until(predicate, timeout = 10_000) {
  const limit = Date.now() + timeout;
  while (Date.now() < limit) { if (await predicate()) return; await wait(30); }
  throw Error('Fixture condition did not complete');
}

export async function runBrowserQa({ origin, fixture, outputDir }) {
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(origin)) throw Error('Use the isolated loopback application only');
  await mkdir(outputDir, { recursive: true });
  // Default to Playwright's installed matching browser; optionally use a known
  // real executable. A distro wrapper alone is not proof that Chromium exists.
  const browser = await chromium.launch({ ...(process.env.ELAM_TEST_BROWSER_EXECUTABLE ? { executablePath: process.env.ELAM_TEST_BROWSER_EXECUTABLE } : {}), headless: true, args: ['--no-sandbox'] });
  const results = [], errors = [];
  let checkoutCounter = 0;
  async function context(options = {}) {
    const ctx = await browser.newContext({ baseURL: origin, viewport: { width: 1440, height: 1000 }, ...options });
    await ctx.route('**/*', async route => {
      const host = new URL(route.request().url()).hostname;
      if (host !== '127.0.0.1' && host !== 'localhost') return route.abort();
      return route.continue();
    });
    ctx.on('page', page => {
      page.on('pageerror', e => errors.push(String(e)));
      page.on('console', msg => { if (/hydration|hydrated.*didn.t match/i.test(msg.text())) errors.push(msg.text()); });
    });
    return ctx;
  }
  async function check(name, work) {
    const start = Date.now();
    try { await work(); results.push({ name, passed: true, ms: Date.now() - start }); }
    catch (error) { results.push({ name, passed: false, error: error.stack || String(error), ms: Date.now() - start }); }
    console.log((results.at(-1).passed ? 'PASS ' : 'FAIL ') + name);
  }
  async function fillCheckout(page) {
    for (const [name, value] of Object.entries({ name: 'Fixture Browser Customer', phone: String(9000000100 + ++checkoutCounter), email: 'browser@example.invalid', address1: 'Fixture House, Test Lane', city: 'Kodur', pin: '676504' })) {
      await page.locator(`[name="${name}"]`).fill(value);
    }
  }
  async function seedBag(ctx) {
    const document = Buffer.from(JSON.stringify([{ pack: fixtureConfig.pack, quantity: 1 }])).toString('base64url');
    const value = document + '.' + createHmac('sha256', fixtureConfig.bagSecret).update(document).digest('base64url');
    await ctx.addCookies([{ name: 'elam_bag', value, url: origin, httpOnly: true, sameSite: 'Lax' }]);
  }

  try {
    await check('Mobile menu traps focus, inerts background, closes with Escape and at desktop width', async () => {
      const ctx = await context({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
      await ctx.addInitScript(() => {
        const observer = new MutationObserver(() => {
          if (document.body) {
            document.body.setAttribute('data-new-gr-c-s-check-loaded', 'fixture');
            document.body.setAttribute('data-gr-ext-installed', '');
            observer.disconnect();
          }
        });
        observer.observe(document, { subtree: true, childList: true });
      });
      const page = await ctx.newPage();
      await page.goto('/');
      await page.waitForFunction(() => document.documentElement.classList.contains('motion-ready'));
      const animations = await page.locator('.page-enter').first().evaluate(el => getComputedStyle(el).animationDuration);
      assert.notEqual(animations, '0s');
      await page.getByRole('button', { name: 'Open menu', exact: true }).click();
      await expect(page.getByRole('dialog', { name: 'Navigation menu' })).toBeVisible();
      assert.equal(await page.locator('#main-content').evaluate(el => el.inert), true);
      for (let i = 0; i < 14; i++) {
        await page.keyboard.press('Tab');
        assert.equal(await page.evaluate(() => document.querySelector('header.mast').contains(document.activeElement)), true);
      }
      await page.keyboard.press('Escape');
      await expect(page.getByRole('button', { name: 'Open menu', exact: true })).toBeFocused();
      assert.equal(await page.locator('#main-content').evaluate(el => el.inert), false);
      await page.getByRole('button', { name: 'Open menu', exact: true }).click();
      await page.setViewportSize({ width: 1200, height: 900 });
      await expect(page.locator('#mobile-nav')).toBeHidden();
      await page.setViewportSize({ width: 390, height: 844 });
      await page.screenshot({ path: outputDir + '/mobile-home.png', fullPage: true });
      await ctx.close();
    });

    await check('Global animation switch is absent; device motion preference replaces the retired stored toggle', async () => {
      const ctx = await context({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
      await ctx.addInitScript(origin => { if (location.origin === origin) localStorage.setItem('elam-motion', 'off'); }, origin);
      const page = await ctx.newPage(); await page.goto('/');
      await expect(page.locator('html')).toHaveAttribute('data-motion', 'on');
      await expect(page.locator('html')).toHaveAttribute('data-motion-preference', 'system');
      await expect(page.locator('.motion-toggle')).toHaveCount(0);
      await expect(page.getByRole('button', { name: /^Animations (on|off)$/ })).toHaveCount(0);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await expect(page.locator('html')).toHaveAttribute('data-motion', 'on');
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await expect(page.locator('html')).toHaveAttribute('data-motion', 'off');
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await expect(page.locator('html')).toHaveAttribute('data-motion', 'on');
      await ctx.close();
      const reduced = await context({ reducedMotion: 'reduce', viewport: { width: 390, height: 844 }, isMobile: true });
      const reducedPage = await reduced.newPage(); await reducedPage.goto('/');
      await expect(reducedPage.locator('html')).toHaveAttribute('data-motion', 'off');
      await expect(reducedPage.locator('.motion-toggle')).toHaveCount(0);
      await expect(reducedPage.getByRole('button', { name: 'Motion reduced by your device' })).toHaveCount(0);
      await reduced.close();
    });

    await check('Image failure settles to a labelled fallback; successful image clears feedback', async () => {
      const ctx = await context(); const page = await ctx.newPage();
      await page.route('**/editorial/heritage-pickle-*.webp', route => route.abort());
      await page.goto('/');
      await expect(page.locator('.heritage-hero-image [data-image-state="error"]')).toBeVisible();
      await expect(page.getByRole('img', { name: /^Photo unavailable: Mango pickle/ })).toBeVisible();
      await page.unroute('**/editorial/heritage-pickle-*.webp');
      await page.reload();
      await expect(page.locator('.heritage-hero-image [data-image-state="loaded"]')).toBeVisible();
      await expect(page.locator('.heritage-hero-image .image-feedback')).toHaveCount(0);
      await page.screenshot({ path: outputDir + '/desktop-home.png', fullPage: true });
      await ctx.close();
    });

    await check('Navigation displays feedback while product route is delayed', async () => {
      const ctx = await context(); const page = await ctx.newPage();
      let release; const gate = new Promise(resolve => { release = resolve; });
      await page.route('**/pickles/fixture-pickle*', async route => { await gate; await route.continue(); });
      await page.goto('/shop');
      await page.locator('a[href="/pickles/fixture-pickle"]').first().click();
      await expect(page.locator('.navigation-feedback[data-pending="true"], .route-loading').first()).toBeVisible();
      release();
      await page.waitForURL('**/pickles/fixture-pickle');
      await expect(page.getByRole('heading', { name: 'Fixture Pickle', exact: true })).toBeVisible();
      await expect(page.locator('.navigation-feedback')).toHaveAttribute('data-pending', 'false');
      await ctx.close();
    });

    await check('PIN checking disables inputs, shows pending feedback, recovers from failure and succeeds', async () => {
      const ctx = await context(); const page = await ctx.newPage();
      let calls = 0;
      await page.route('**/api/upi/pin?*', async route => {
        calls++; await wait(600);
        if (calls === 1) return route.abort();
        return route.continue();
      });
      await page.goto('/delivery');
      const input = page.getByLabel('Kerala postal PIN');
      await input.fill('676504');
      await page.getByRole('button', { name: 'Check delivery', exact: true }).click();
      await expect(input).toBeDisabled();
      await expect(page.getByRole('button', { name: 'Checking this PIN…', exact: true })).toBeDisabled();
      await expect(page.getByText('Could not check this PIN right now. Please try again.')).toBeVisible();
      await expect(input).toBeEnabled();
      await page.getByRole('button', { name: 'Check delivery', exact: true }).click();
      await expect(page.getByText('This Kerala PIN is open for orders. Checkout shows the exact total.')).toBeVisible();
      assert.equal(calls, 2);
      await ctx.close();
    });

    await check('Checkout slow quote locks delivery inputs; interrupted place and reload reuse one exact operation', async () => {
      const ctx = await context(); await seedBag(ctx); const page = await ctx.newPage();
      let quoteCount = 0, placeBodies = [], firstPlace;
      const placing = new Promise(resolve => { firstPlace = resolve; });
      fixture.controls.delayNextCheckoutPlaceMs = 5000;
      await page.route('**/api/checkout/quote', async route => { quoteCount++; await wait(700); await route.continue(); });
      await page.route('**/api/checkout/place', async route => {
        placeBodies.push(route.request().postData());
        if (placeBodies.length === 1) firstPlace();
        await route.continue();
      });
      await page.goto('/checkout'); await fillCheckout(page);
      await page.getByRole('button', { name: 'Check delivery and total', exact: true }).click();
      await expect(page.locator('[name="pin"]')).toBeDisabled();
      await expect(page.getByRole('button', { name: 'Checking delivery and total…', exact: true })).toBeDisabled();
      await expect(page.getByRole('button', { name: 'Place order and continue to payment', exact: true })).toBeEnabled();
      await page.getByRole('button', { name: 'Place order and continue to payment', exact: true }).click();
      await placing;
      await until(() => fixture.controls.delayNextCheckoutPlaceMs === 0);
      const saved = await page.evaluate(key => JSON.parse(sessionStorage.getItem(key)), storageKey);
      assert.equal(saved.details.name, 'Fixture Browser Customer');
      const operation = JSON.parse(Buffer.from(saved.quote.attempt.split('.')[0], 'base64url').toString()).operation;
      // The actual first place request is now waiting inside the local RPC
      // transport. A reload and negative recovery lookup race its eventual commit.
      await fixture.db.exec("update public.elam_business set details=jsonb_set(details,'{open}','false'::jsonb)");
      try {
        await page.reload();
        await expect(page.getByRole('button', { name: 'Retry this same order', exact: true })).toBeEnabled();
        await expect(page.locator('[name="name"]')).toHaveValue('Fixture Browser Customer');
        await expect(page.locator('[name="name"]')).toBeDisabled();
        await expect(page.locator('[name="pin"]')).toBeDisabled();
        await page.getByRole('button', { name: 'Retry this same order', exact: true }).click();
        await expect(page.locator('.feedback[role="alert"]')).toContainText('could not confirm whether your order was placed');
        await expect(page.getByRole('button', { name: 'Retry this same order', exact: true })).toBeEnabled();
        // SQL also checks the ordering switch. Let the original delayed request
        // commit with sales open, then pause again before recovering its result.
        await fixture.db.exec("update public.elam_business set details=jsonb_set(details,'{open}','true'::jsonb)");
        await until(async () => (await fixture.db.query('select count(*)::int as count from public.elam_upi_orders where client_operation=$1', [operation])).rows[0].count === 1);
        await fixture.db.exec("update public.elam_business set details=jsonb_set(details,'{open}','false'::jsonb)");
        // Recovery precedes the paused shop check, so the confirmed first order
        // remains reachable without re-opening sales or creating another order.
        await page.getByRole('button', { name: 'Retry this same order', exact: true }).click();
        await page.waitForURL('**/pay/**');
      } finally { await fixture.db.exec("update public.elam_business set details=jsonb_set(details,'{open}','true'::jsonb)"); }
      assert.equal(quoteCount, 1);
      assert.ok(placeBodies.length >= 2);
      // Multipart boundaries differ between retries; compare the text fields.
      const fields = value => Object.fromEntries([...value.matchAll(/name="([^"]+)"\r\n\r\n([^\r]*)/g)].map(match => [match[1], match[2]]));
      assert.deepEqual(fields(placeBodies[0]), fields(placeBodies[1]));
      assert.equal(await page.evaluate(key => sessionStorage.getItem(key), storageKey), null);
      const count = await fixture.db.query('select count(*)::int as count from public.elam_upi_orders where client_operation=$1', [operation]);
      assert.equal(count.rows[0].count, 1);
      await page.screenshot({ path: outputDir + '/payment-ready.png', fullPage: true });
      await ctx.close();
    });

    await check('Uncertain order response locks original details; retry recovers the same order without duplicate reservation', async () => {
      const ctx = await context(); await seedBag(ctx); const page = await ctx.newPage();
      let calls = 0;
      await page.route('**/api/checkout/place', async route => {
        calls++;
        if (calls === 1) {
          const actual = await route.fetch();
          assert.equal(actual.status(), 200);
          await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ ok: false, message: 'Fixture lost response' }) });
        } else await route.continue();
      });
      await page.goto('/checkout'); await fillCheckout(page);
      await page.getByRole('button', { name: 'Check delivery and total', exact: true }).click();
      await page.getByRole('button', { name: 'Place order and continue to payment', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Retry this same order', exact: true })).toBeEnabled();
      await expect(page.locator('[name="address1"]')).toBeDisabled();
      await expect(page.locator('.feedback[role="alert"]')).toContainText('could not confirm whether your order was placed');
      const saved = await page.evaluate(key => JSON.parse(sessionStorage.getItem(key)), storageKey);
      await page.getByRole('button', { name: 'Retry this same order', exact: true }).click();
      await page.waitForURL('**/pay/**');
      assert.equal(calls, 2);
      const operation = JSON.parse(Buffer.from(saved.quote.attempt.split('.')[0], 'base64url').toString()).operation;
      const count = await fixture.db.query('select count(*)::int as count from public.elam_upi_orders where client_operation=$1', [operation]);
      assert.equal(count.rows[0].count, 1);
      await ctx.close();
    });

    await check('Razorpay SDK failure is retryable; verified fixture capture updates the real order and tracking UI', async () => {
      const ctx = await context(); await seedBag(ctx); const page = await ctx.newPage();
      await page.exposeFunction('fixtureCapture', async orderId => {
        const payment = fixture.payment(orderId, 'captured');
        const signature = createHmac('sha256', fixtureConfig.keySecret).update(orderId + '|' + payment.id).digest('hex');
        return { razorpay_order_id: orderId, razorpay_payment_id: payment.id, razorpay_signature: signature };
      });
      let sdkCalls = 0, verifyCalls = 0;
      await page.route('https://checkout.razorpay.com/v1/checkout.js', async route => {
        sdkCalls++;
        if (sdkCalls === 1) return route.abort();
        return route.fulfill({ contentType: 'application/javascript', body: `
          window.Razorpay=class {
            constructor(options){ this.options=options; }
            on(){}
            open(){
              const box=document.createElement('section'); box.setAttribute('role','dialog'); box.setAttribute('aria-label','Fixture payment');
              box.style='position:fixed;inset:15%;background:white;z-index:99999;padding:30px;border:2px solid black';
              const close=document.createElement('button');close.textContent='Close fixture payment';close.onclick=()=>{box.remove();this.options.modal.ondismiss();};box.append(close);
              const pay=document.createElement('button');pay.textContent='Confirm fixture payment';pay.onclick=async()=>{pay.disabled=true;const result=await window.fixtureCapture(this.options.order_id);box.remove();this.options.handler(result);};box.append(pay);document.body.append(box);this.box=box;
            }
            close(){this.box?.remove();}
          };
        ` });
      });
      await page.route('**/api/payments/razorpay/verify', async route => { verifyCalls++; await wait(800); await route.continue(); });
      await page.goto('/checkout'); await fillCheckout(page);
      await page.getByRole('button', { name: 'Check delivery and total', exact: true }).click();
      await page.getByRole('button', { name: 'Place order and continue to payment', exact: true }).click();
      await page.waitForURL('**/pay/**');
      const ticket = new URL(page.url()).pathname.split('/').at(-1);
      const pay = page.getByRole('button', { name: 'Pay securely with Razorpay', exact: true });
      await pay.click();
      await expect(page.getByText(/Secure payment could not load/)).toBeVisible();
      await expect(pay).toBeEnabled();
      await pay.click();
      await expect(page.getByRole('dialog', { name: 'Fixture payment' })).toBeVisible();
      await page.getByRole('button', { name: 'Close fixture payment' }).click();
      await expect(page.getByText(/Payment window closed/)).toBeVisible();
      const before = (await fixture.db.query('select payment_status from public.elam_upi_orders where ticket=$1', [ticket])).rows[0];
      assert.equal(before.payment_status, 'pending');
      await pay.click();
      await page.getByRole('button', { name: 'Confirm fixture payment' }).click();
      await expect(page.getByRole('button', { name: 'Confirming your payment…', exact: true })).toBeDisabled();
      await page.waitForURL('**/track/' + ticket);
      await expect(page.getByRole('heading', { name: 'Order received.', exact: true })).toBeVisible();
      const order = (await fixture.db.query('select payment_status,inventory_committed,gateway_payment_id from public.elam_upi_orders where ticket=$1', [ticket])).rows[0];
      assert.equal(order.payment_status, 'paid'); assert.equal(order.inventory_committed, true); assert.ok(order.gateway_payment_id);
      assert.equal(verifyCalls, 1); assert.equal(sdkCalls, 2);
      await page.screenshot({ path: outputDir + '/payment-verified.png', fullPage: true });
      await ctx.close();
    });

    await check('No hydration mismatch or uncaught browser exception', async () => { assert.deepEqual(errors, []); });
  } finally {
    await browser.close();
    await writeFile(outputDir + '/browser-results.json', JSON.stringify({ results, errors }, null, 2));
  }
  return results;
}
