// Pointer/touch acceptance against the actual production app and isolated fixture.
// Run after npm run build. No real provider, customer or production data is used.
import assert from 'node:assert/strict';
import { createWriteStream } from 'node:fs';
import { access, mkdir, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { fixtureConfig as cfg, project, startFixture } from './fixture.mjs';

const outputDir = fileURLToPath(new URL('../../test-results/cardamom-runner/', import.meta.url));
await mkdir(outputDir, { recursive: true });
await access(project + '.next/BUILD_ID');
const fixture = await startFixture();
const probe = net.createServer();
await new Promise(resolve => probe.listen(0, '127.0.0.1', resolve));
const port = probe.address().port;
await new Promise(resolve => probe.close(resolve));
const origin = 'http://127.0.0.1:' + port;
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
  !/^(SUPABASE|ELAM|RAZORPAY|SHOPIFY|NEXT_PUBLIC)_|^(SITE_URL|ENABLE_CHECKOUT|NODE_OPTIONS)$/.test(key)));
Object.assign(env, {
  NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1', SITE_URL: origin, ENABLE_CHECKOUT: 'true',
  SUPABASE_URL: fixture.origin, SUPABASE_PUBLISHABLE_KEY: cfg.publicKey, SUPABASE_SECRET_KEY: cfg.serviceKey,
  ELAM_BAG_SECRET: cfg.bagSecret, ELAM_MAINTENANCE_SECRET: cfg.maintenanceSecret,
  ELAM_PAYMENT_PROVIDER: 'manual_upi', ELAM_MERCHANT_UPI_ID: 'fixture-only@invalid',
  ELAM_UPI_PAYEE_NAME: 'Isolated Fixture Only', RAZORPAY_KEY_ID: '', RAZORPAY_KEY_SECRET: '',
  RAZORPAY_WEBHOOK_SECRET: '', ELAM_QA_FIXTURE_ORIGIN: fixture.origin,
});
const log = createWriteStream(outputDir + '/next.log');
const app = spawn(process.execPath, [
  '--import', fileURLToPath(new URL('./fetch-hook.mjs', import.meta.url)),
  project + 'node_modules/next/dist/bin/next', 'start', '--hostname', '127.0.0.1', '--port', String(port),
], { cwd: project, env, stdio: ['ignore', 'pipe', 'pipe'] });
app.stdout.pipe(log); app.stderr.pipe(log);
let startupError, browser, failure;
app.on('error', error => { startupError = error; });
const results = [], errors = [], measurements = [];
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(predicate, timeout = 25000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) { if (await predicate()) return; await wait(50); }
  throw Error('Timed out waiting for isolated application');
}
async function check(name, run) {
  const start = Date.now();
  try {
    await run(); results.push({ name, passed: true, ms: Date.now() - start });
    console.log('PASS ' + name);
  } catch (error) {
    results.push({ name, passed: false, error: error.stack || String(error) });
    console.error('FAIL ' + name); throw error;
  }
}
async function context(options = {}) {
  const ctx = await browser.newContext({ baseURL: origin, viewport: { width: 1366, height: 900 }, ...options });
  await ctx.route('**/*', route => {
    const host = new URL(route.request().url()).hostname;
    return ['127.0.0.1', 'localhost'].includes(host) ? route.continue() : route.abort();
  });
  await ctx.addInitScript(() => {
    window.__runnerQaRaf = 0;
    const request = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = callback => request(time => { window.__runnerQaRaf++; callback(time); });
  });
  ctx.on('page', page => {
    page.on('pageerror', error => errors.push({ url: page.url(), message: error.message }));
    page.on('console', message => { if (/hydration|hydrated.*didn.t match/i.test(message.text())) errors.push(message.text()); });
  });
  return ctx;
}
async function open(ctx, path = '/story') {
  const page = await ctx.newPage();
  await page.goto(path);
  await page.waitForFunction(() => document.documentElement.classList.contains('motion-ready'));
  await page.waitForSelector('.cardamom-runner', { state: 'attached' });
  await page.locator('h1').first().waitFor({ state: 'visible' });
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  return page;
}
async function runnerState(page) {
  return page.locator('.cardamom-runner').evaluate(element => {
    const rect = element.getBoundingClientRect(), style = getComputedStyle(element);
    return {
      active: element.dataset.active, running: element.dataset.running, input: element.dataset.input,
      left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height,
      center: { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 },
      pointerEvents: style.pointerEvents, opacity: Number(style.opacity),
    };
  });
}
async function active(page, value = true) {
  await page.waitForFunction(value => document.querySelector('.cardamom-runner')?.dataset.active === String(value), value);
}
async function settled(page) {
  await page.waitForFunction(() => document.querySelector('.cardamom-runner')?.dataset.running === 'false', null, { timeout: 7000 });
}
async function plainPoint(page, preferred = { x: 160, y: 360 }) {
  return page.evaluate(preferred => {
    const blocked = 'a,button,input,textarea,select,label,[contenteditable="true"],[role="button"],header';
    const candidates = [preferred];
    for (let y = 180; y < innerHeight - 70; y += 70) {
      for (let x = 35; x < innerWidth - 35; x += Math.max(50, innerWidth / 7)) candidates.push({ x, y });
    }
    const point = candidates.find(({ x, y }) => x < innerWidth && y < innerHeight && !document.elementFromPoint(x, y)?.closest(blocked));
    if (!point) throw Error('No ordinary page area available for pointer fixture');
    return point;
  }, preferred);
}
function distance(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
async function nativeTouch(cdp, type, points = []) {
  await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(point => ({ radiusX: 2, radiusY: 2, force: 1, ...point })) });
}
async function noActivity(page) {
  await wait(250);
  assert.equal((await runnerState(page)).active, 'false');
}

try {
  await until(async () => {
    if (startupError || app.exitCode !== null) throw Error('Next app exited; see next.log');
    try { return (await fetch(origin + '/version')).ok; } catch { return false; }
  }, 40000);
  browser = await chromium.launch({
    headless: true,
    ...(process.env.ELAM_TEST_BROWSER_EXECUTABLE ? { executablePath: process.env.ELAM_TEST_BROWSER_EXECUTABLE } : {}),
    args: ['--no-sandbox', ...(process.env.ELAM_TEST_SOFTWARE_GL === '1'
      ? ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : [])],
  });

  await check('Desktop mascot approaches the pointer, settles and stops scheduling idle frames', async () => {
    const ctx = await context(), page = await open(ctx);
    assert.equal(await page.locator('.motion-toggle').count(), 0);
    const first = await plainPoint(page, { x: 150, y: 370 });
    await page.mouse.move(first.x, first.y); await active(page); await settled(page);
    const before = await runnerState(page);
    const target = await plainPoint(page, { x: 1100, y: 570 });
    await page.mouse.move(target.x, target.y);
    await page.waitForFunction(() => document.querySelector('.cardamom-runner')?.dataset.running === 'true');
    await settled(page);
    const after = await runnerState(page);
    assert.ok(distance(after.center, target) < distance(before.center, target) - 100, 'Must actually approach the new point');
    assert.ok(distance(after.center, target) < 110, 'Must stop near, rather than far from, the target');
    assert.ok(after.left >= 0 && after.top >= 0 && after.right <= 1367 && after.bottom <= 901);
    assert.equal(after.pointerEvents, 'none');
    // The runner finishes a short landing pose after its running flag clears.
    await wait(250);
    const rafBefore = await page.evaluate(() => window.__runnerQaRaf);
    await wait(400);
    const rafAfter = await page.evaluate(() => window.__runnerQaRaf);
    assert.equal(rafAfter, rafBefore, 'No perpetual idle requestAnimationFrame loop');
    measurements.push({ name: 'desktop', before, after, idleRafDelta: rafAfter - rafBefore });
    await page.screenshot({ path: outputDir + '/desktop.png' });
    await ctx.close();
  });

  await check('The visible mascot cannot intercept a button underneath it', async () => {
    const ctx = await context(), page = await open(ctx);
    const target = await plainPoint(page, { x: 700, y: 470 });
    await page.mouse.move(target.x, target.y); await active(page); await settled(page);
    const { center } = await runnerState(page);
    await page.evaluate(center => {
      const button = document.createElement('button');
      button.id = 'runner-click-through-fixture';
      button.textContent = 'Test click';
      button.style.cssText = `position:fixed;left:${center.x - 30}px;top:${center.y - 16}px;width:60px;height:32px;min-height:0;padding:0;z-index:1`;
      window.__runnerButtonClicks = 0;
      button.addEventListener('click', () => { window.__runnerButtonClicks++; });
      document.body.append(button);
    }, center);
    assert.equal(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.id, center), 'runner-click-through-fixture');
    await page.mouse.click(center.x, center.y);
    assert.equal(await page.evaluate(() => window.__runnerButtonClicks), 1);
    await ctx.close();
  });

  await check('A genuine mobile tap runs toward the touch without overflowing the viewport', async () => {
    const ctx = await context({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const page = await open(ctx), point = await plainPoint(page, { x: 70, y: 380 });
    await page.touchscreen.tap(point.x, point.y); await active(page); await settled(page);
    const state = await runnerState(page);
    assert.equal(state.input, 'touch');
    assert.ok(distance(state.center, point) < 110);
    assert.ok(state.left >= 0 && state.top >= 0 && state.right <= 391 && state.bottom <= 845);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    measurements.push({ name: 'mobile-tap', state });
    await page.screenshot({ path: outputDir + '/mobile.png' });
    await active(page, false); // Touch visitors should not retain a permanent overlay.
    await ctx.close();
  });

  await check('Mobile swipes, cancelled touches and multiple fingers do not start a chase', async () => {
    const ctx = await context({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const page = await open(ctx), cdp = await ctx.newCDPSession(page);
    const point = await plainPoint(page, { x: 70, y: 590 });
    const beforeScroll = await page.evaluate(() => scrollY);
    await nativeTouch(cdp, 'touchStart', [{ ...point, id: 1 }]);
    for (const dy of [35, 95, 155]) { await nativeTouch(cdp, 'touchMove', [{ x: point.x, y: point.y - dy, id: 1 }]); await wait(25); }
    await nativeTouch(cdp, 'touchEnd'); await noActivity(page);
    assert.ok(await page.evaluate(before => scrollY > before, beforeScroll), 'Swipe must retain normal page scrolling');
    const cancelPoint = await plainPoint(page, { x: 80, y: 360 });
    await nativeTouch(cdp, 'touchStart', [{ ...cancelPoint, id: 2 }]);
    await nativeTouch(cdp, 'touchCancel'); await noActivity(page);
    await nativeTouch(cdp, 'touchStart', [{ ...cancelPoint, id: 3 }]);
    await nativeTouch(cdp, 'touchStart', [{ ...cancelPoint, id: 3 }, { x: cancelPoint.x + 50, y: cancelPoint.y + 30, id: 4 }]);
    await nativeTouch(cdp, 'touchEnd'); await noActivity(page);
    await ctx.close();
  });

  await check('Menu, typing and device reduced motion suppress the decorative runner', async () => {
    const ctx = await context({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const page = await open(ctx), point = await plainPoint(page, { x: 70, y: 380 });
    await page.touchscreen.tap(point.x, point.y); await active(page);
    await page.getByRole('button', { name: 'Open menu', exact: true }).click();
    await active(page, false);
    assert.equal(await page.locator('html').evaluate(element => element.classList.contains('menu-open')), true);
    await page.keyboard.press('Escape');
    await page.goto('/delivery');
    await page.waitForFunction(() => document.documentElement.classList.contains('motion-ready'));
    const other = await plainPoint(page, { x: 50, y: 330 });
    await page.touchscreen.tap(other.x, other.y); await active(page);
    await page.getByLabel('Kerala postal PIN').focus(); await active(page, false);
    await page.getByLabel('Kerala postal PIN').fill('676504');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.waitForFunction(() => document.documentElement.dataset.motion === 'off');
    await page.touchscreen.tap(other.x, other.y); await noActivity(page);
    assert.equal(await page.locator('.motion-toggle').count(), 0);
    await page.screenshot({ path: outputDir + '/reduced-motion.png' });
    await ctx.close();
  });

  await check('The retired stored toggle is ignored and route changes reset the runner without duplicates', async () => {
    const ctx = await context();
    await ctx.addInitScript(origin => { if (location.origin === origin) localStorage.setItem('elam-motion', 'off'); }, origin);
    const page = await open(ctx);
    assert.equal(await page.locator('html').getAttribute('data-motion'), 'on');
    assert.equal(await page.locator('html').getAttribute('data-motion-preference'), 'system');
    assert.equal(await page.getByRole('button', { name: /^Animations (on|off)$/ }).count(), 0);
    const point = await plainPoint(page, { x: 250, y: 400 });
    await page.mouse.move(point.x, point.y); await active(page);
    await page.locator('.desktop-nav a[href="/shop"]').click(); await page.waitForURL('**/shop');
    await active(page, false); assert.equal(await page.locator('.cardamom-runner').count(), 1);
    const next = await plainPoint(page, { x: 120, y: 400 });
    await page.mouse.move(next.x, next.y); await active(page); await settled(page);
    await page.goto('/checkout');
    assert.equal(await page.locator('.cardamom-runner').count(), 0);
    await page.goto('/admin/login');
    assert.equal(await page.locator('.cardamom-runner').count(), 0);
    await ctx.close();
  });

  await check('No uncaught page or hydration errors', async () => assert.deepEqual(errors, []));
} catch (error) {
  failure = error.stack || String(error); console.error(failure); process.exitCode = 1;
} finally {
  await browser?.close();
  await writeFile(outputDir + '/results.json', JSON.stringify({ isolated: true, passed: !failure, failure, results, measurements, errors }, null, 2));
  if (app.exitCode === null && app.signalCode === null) {
    const exited = new Promise(resolve => app.once('exit', resolve)); app.kill('SIGTERM');
    await Promise.race([exited, wait(4000)]);
    if (app.exitCode === null && app.signalCode === null) { app.kill('SIGKILL'); await Promise.race([exited, wait(1000)]); }
  }
  log.end(); await fixture.close();
}
