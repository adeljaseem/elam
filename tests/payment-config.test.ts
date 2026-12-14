import test from 'node:test';
import assert from 'node:assert/strict';
import { paymentProvider, paymentReadiness, razorpayConfigured, razorpayConfigurationIssues } from '../src/lib/payment-config';
import { checkOrdering } from '../src/lib/ordering-checks';
import { emptyBusiness } from '../src/lib/business-model';

const upi = { ELAM_MERCHANT_UPI_ID: 'fixture@bank', ELAM_UPI_PAYEE_NAME: 'Fixture Kitchen' };
const gateway = {
  RAZORPAY_KEY_ID: 'rzp_test_Fixture12345',
  RAZORPAY_KEY_SECRET: 'private-fixture-api-secret',
  RAZORPAY_WEBHOOK_SECRET: 'private-fixture-webhook-secret-at-least-32-characters',
};
const operational = {
  ENABLE_CHECKOUT: 'true', ELAM_BAG_SECRET: 'private-fixture-bag-secret-at-least-32-characters',
  SUPABASE_URL: 'https://fixture.example.test', SUPABASE_PUBLISHABLE_KEY: 'fixture-public', SUPABASE_SECRET_KEY: 'fixture-private',
};
const setup = { siteOrigin: true, delivery: 'open' as const, businessAvailable: true };

test('blank public profile and no Razorpay settings can open ordering with the existing UPI account', () => {
  for (const selection of [undefined, '', 'auto', 'razorpay']) {
    const env = { ...operational, ...upi, ELAM_PAYMENT_PROVIDER: selection };
    assert.equal(paymentProvider(env), 'manual_upi');
    assert.equal(paymentReadiness(env).ready, true);
    assert.match(paymentReadiness(env).help, /new orders use normal UPI/);
    const status = checkOrdering({ ...emptyBusiness, footerCredit: '', open: true }, env, setup);
    assert.equal(status.open, true);
    assert.deepEqual(status.checks.filter(item => !item.ready), []);
  }
});

test('partial or blank gateway configuration falls back to UPI even with the previous razorpay setting', () => {
  const incomplete = [
    { RAZORPAY_KEY_ID: '' }, { RAZORPAY_KEY_ID: 'wrong-key-format' },
    { RAZORPAY_KEY_SECRET: '' }, { RAZORPAY_KEY_SECRET: '   ' },
    { RAZORPAY_WEBHOOK_SECRET: '' }, { RAZORPAY_WEBHOOK_SECRET: 'short' }, { RAZORPAY_WEBHOOK_SECRET: ' '.repeat(40) },
  ];
  for (const changes of incomplete) {
    const env = { ...gateway, ...upi, ...changes, ELAM_PAYMENT_PROVIDER: 'razorpay' };
    assert.equal(razorpayConfigured(env), false);
    assert.equal(paymentProvider(env), 'manual_upi');
    assert.equal(paymentReadiness(env).ready, true);
  }
});

test('complete gateway settings select their mode and do not require manual UPI credentials', () => {
  for (const mode of ['test', 'live']) {
    for (const selection of [undefined, 'auto', 'razorpay']) {
      const env = { ...gateway, RAZORPAY_KEY_ID: 'rzp_' + mode + '_Fixture12345', ELAM_PAYMENT_PROVIDER: selection };
      assert.equal(razorpayConfigured(env), true);
      assert.equal(paymentProvider(env), 'razorpay');
      assert.equal(paymentReadiness(env).ready, true);
      if (mode === 'test') assert.match(paymentReadiness(env).help, /do not collect real money/);
    }
  }
});

test('explicit manual UPI stays selected even after gateway keys have been added', () => {
  const env = { ...upi, ...gateway, ELAM_PAYMENT_PROVIDER: 'manual_upi' };
  assert.equal(paymentProvider(env), 'manual_upi');
  assert.equal(paymentReadiness(env).ready, true);
  assert.match(paymentReadiness(env).help, /Normal UPI is selected/);
});

test('fallback does not invent a receiving account or bypass another operational requirement', () => {
  for (const changes of [ { ELAM_MERCHANT_UPI_ID: '' }, { ELAM_MERCHANT_UPI_ID: 'invalid' }, { ELAM_UPI_PAYEE_NAME: ' ' } ]) {
    const env = { ...operational, ...upi, ...changes, ELAM_PAYMENT_PROVIDER: 'auto' };
    assert.equal(paymentReadiness(env).ready, false);
    assert.equal(checkOrdering({ ...emptyBusiness, open: true }, env, setup).open, false);
  }
  assert.equal(checkOrdering({ ...emptyBusiness, open: true }, { ...operational, ...upi, ENABLE_CHECKOUT: 'false' }, setup).open, false);
  assert.equal(checkOrdering({ ...emptyBusiness, open: false }, { ...operational, ...upi }, setup).open, false);
  assert.equal(checkOrdering({ ...emptyBusiness, open: true }, { ...operational, ...upi }, { ...setup, delivery: 'closed' }).open, false);
  assert.equal(paymentReadiness({ ...upi, ...gateway, ELAM_PAYMENT_PROVIDER: 'unknown' }).ready, false);
});

test('payment checklist explains the selected method without exposing any receiving details or secret values', () => {
  for (const env of [{ ...upi }, { ...gateway }, { ...upi, ...gateway, RAZORPAY_WEBHOOK_SECRET: '' }]) {
    const output = JSON.stringify(paymentReadiness(env));
    for (const value of Object.values(env)) if (value) assert.equal(output.includes(value), false);
  }
});

test('manual fallback identifies exactly the unfinished Razorpay setting without making it mandatory', () => {
  const env = { ...operational, ...upi, ...gateway, RAZORPAY_WEBHOOK_SECRET: '' };
  assert.deepEqual(razorpayConfigurationIssues(env), ['RAZORPAY_WEBHOOK_SECRET needs a separate secret of at least 32 characters']);
  assert.match(paymentReadiness(env).help, /Optional Razorpay setup remaining: RAZORPAY_WEBHOOK_SECRET/);
  assert.equal(checkOrdering({ ...emptyBusiness, open: true }, env, setup).open, true);
  assert.deepEqual(razorpayConfigurationIssues(gateway), []);
});
