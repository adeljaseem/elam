import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { inspectLaunch } from '../scripts/check-production.mjs';

const live = {
  SITE_URL: 'https://shop.elam-kitchen.co.in', SUPABASE_URL: 'https://projectref.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_fixture_public', SUPABASE_SECRET_KEY: 'sb_secret_fixture_private',
  ELAM_BAG_SECRET: 'a'.repeat(64), ENABLE_CHECKOUT: 'true', ELAM_INDEXING_ENABLED: 'true',
  ELAM_PAYMENT_PROVIDER: 'auto', RAZORPAY_KEY_ID: 'rzp_live_Fixture1234', RAZORPAY_KEY_SECRET: 'fixture-server-secret',
  RAZORPAY_WEBHOOK_SECRET: 'b'.repeat(64), ELAM_MAINTENANCE_SECRET: 'c'.repeat(64), ELAM_RUN_MAINTENANCE: 'true',
};
test('launch check detects accidental manual fallback and mismatched test mode without changing runtime behavior', () => {
  assert.deepEqual(inspectLaunch(live).errors, []);
  const incomplete = inspectLaunch({ ...live, RAZORPAY_WEBHOOK_SECRET: '' });
  assert(incomplete.errors.some(item => item.includes('select manual UPI')));
  assert(inspectLaunch({ ...live, RAZORPAY_KEY_ID: 'rzp_test_Fixture1234' }).errors.some(item => item.includes('matching live key')));
  assert(inspectLaunch(live, { payment: 'razorpay-test', stage: 'live' }).errors.some(item => item.includes('cannot use Razorpay test')));
});
test('closed unindexed HTTPS preview can pass with intentional test credentials', () => {
  const env = { ...live, ENABLE_CHECKOUT: 'false', ELAM_INDEXING_ENABLED: 'false', RAZORPAY_KEY_ID: 'rzp_test_Fixture1234' };
  assert.deepEqual(inspectLaunch(env, { payment: 'razorpay-test', stage: 'preview' }).errors, []);
  assert(inspectLaunch({ ...env, ELAM_INDEXING_ENABLED: 'true' }, { payment: 'razorpay-test', stage: 'preview' }).errors.some(item => item.includes('keep false')));
});
test('intentional manual UPI launch needs its own readiness, not Razorpay credentials', () => {
  const env = { ...live, ELAM_PAYMENT_PROVIDER: 'manual_upi', ELAM_MERCHANT_UPI_ID: 'fixture@bank', ELAM_UPI_PAYEE_NAME: 'Fixture Kitchen',
    RAZORPAY_KEY_ID: '', RAZORPAY_KEY_SECRET: '', RAZORPAY_WEBHOOK_SECRET: '', ELAM_RUN_MAINTENANCE: 'false', ELAM_MAINTENANCE_SECRET: '' };
  assert.deepEqual(inspectLaunch(env, { payment: 'manual-upi' }).errors, []);
  assert(inspectLaunch({ ...env, ELAM_MERCHANT_UPI_ID: '' }, { payment: 'manual-upi' }).errors.length > 0);
});
test('production check rejects private origins, placeholder keys, reused secrets and public-only database access', () => {
  for (const url of ['http://127.0.0.1:3107', 'https://localhost', 'https://192.168.1.1', 'https://example.com', 'https://elam.co.in/admin', 'https://user:password@elam.co.in', 'https://elam.co.in?q=1']) {
    assert(inspectLaunch({ ...live, SITE_URL: url }).errors.some(item => item.startsWith('SITE_URL:')));
  }
  assert(inspectLaunch({ ...live, RAZORPAY_KEY_SECRET: 'YOUR_ACTUAL_LIVE_SECRET' }).errors.some(item => item.startsWith('RAZORPAY_KEY_SECRET:')));
  assert(inspectLaunch({ ...live, ELAM_MAINTENANCE_SECRET: live.ELAM_BAG_SECRET }).errors.some(item => item.includes('different secrets')));
  assert(inspectLaunch({ ...live, SUPABASE_SECRET_KEY: live.SUPABASE_PUBLISHABLE_KEY }).errors.some(item => item.includes('not the public key')));
});
test('CLI failure is actionable without leaking credentials or attempted URL userinfo', () => {
  const privateUrl = 'https://sensitive:do-not-print@shop.elam-kitchen.co.in';
  const result = spawnSync(process.execPath, ['scripts/check-production.mjs'], { env: { ...process.env, ...live, SITE_URL: privateUrl }, encoding: 'utf8' });
  assert.equal(result.status, 1);
  const output = result.stdout + result.stderr;
  assert.match(output, /SITE_URL/);
  for (const secret of [privateUrl, live.ELAM_BAG_SECRET, live.RAZORPAY_KEY_SECRET, live.SUPABASE_SECRET_KEY]) assert(!output.includes(secret));
});
test('Netlify launch accepts its separate scheduler without requiring an always-on process', () => {
  const env = { ...live, ELAM_MAINTENANCE_DRIVER: 'netlify', ELAM_RUN_MAINTENANCE: 'false' };
  const result = inspectLaunch(env);
  assert.deepEqual(result.errors, []);
  assert(result.warnings.some(item => item.includes('cannot be verified')));
  assert(inspectLaunch({ ...env, ELAM_RUN_MAINTENANCE: 'true' }).errors.some(item => item.includes('use false on Netlify')));
  assert(inspectLaunch({ ...env, ELAM_MAINTENANCE_SECRET: '' }).errors.some(item => item.startsWith('ELAM_MAINTENANCE_SECRET:')));
  assert(inspectLaunch({ ...env, ELAM_MAINTENANCE_DRIVER: 'external' }).errors.some(item => item.startsWith('ELAM_MAINTENANCE_DRIVER:')));
  assert(inspectLaunch({ ...live, ELAM_RUN_MAINTENANCE: 'false' }).errors.some(item => item.includes('always-on Node')));
});
test('maintenance authentication can be sent as an HTTP header, including on manual-only Netlify deployments', () => {
  const env = { ...live, ELAM_MAINTENANCE_DRIVER: 'netlify', ELAM_RUN_MAINTENANCE: 'false',
    ELAM_PAYMENT_PROVIDER: 'manual_upi', ELAM_MERCHANT_UPI_ID: 'fixture@bank', ELAM_UPI_PAYEE_NAME: 'Fixture Kitchen',
    RAZORPAY_KEY_ID: '', RAZORPAY_KEY_SECRET: '', RAZORPAY_WEBHOOK_SECRET: '' };
  assert.deepEqual(inspectLaunch(env, { payment: 'manual-upi' }).errors, []);
  for (const secret of ['a'.repeat(31) + ' ', 'a'.repeat(32) + '\n', 'a'.repeat(32) + 'é']) {
    assert(inspectLaunch({ ...env, ELAM_MAINTENANCE_SECRET: secret }, { payment: 'manual-upi' }).errors.some(item => item.startsWith('ELAM_MAINTENANCE_SECRET:')));
  }
});
