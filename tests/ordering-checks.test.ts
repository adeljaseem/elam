import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkOrdering } from '../src/lib/ordering-checks';
import { emptyBusiness, missingBusinessFields } from '../src/lib/business-model';

const blankOpenShop = { ...emptyBusiness, footerCredit: '', open: true };
const completeShop = {
  ...blankOpenShop,
  legalName: 'Fixture Kitchen',
  address: 'Test address',
  dispatch: 'Test town',
  grievance: 'Test contact',
  foodLicence: 'Test licence',
  delivery: 'Test delivery',
  returns: 'Test returns',
  privacy: 'Test privacy',
  terms: 'Test terms',
  supportEmail: 'test@example.test',
};
const env = {
  ENABLE_CHECKOUT: 'true',
  ELAM_PAYMENT_PROVIDER: 'manual_upi',
  ELAM_BAG_SECRET: 'local-test-value-only-'.repeat(3),
  ELAM_MERCHANT_UPI_ID: 'fixture@example',
  ELAM_UPI_PAYEE_NAME: 'Fixture kitchen',
  SUPABASE_URL: 'https://example.test',
  SUPABASE_PUBLISHABLE_KEY: 'fixture-public',
  SUPABASE_SECRET_KEY: 'fixture-private',
};
const setup = { siteOrigin: true, delivery: 'open' as const, businessAvailable: true };
const blockedIds = (result: ReturnType<typeof checkOrdering>) => result.checks.filter((check) => !check.ready).map((check) => check.id);

test('blank and partially filled public profiles permit ordering when the saved switch and technical setup are ready', () => {
  for (const profile of [
    blankOpenShop,
    { ...blankOpenShop, legalName: 'Jannath Food Products' },
    { ...blankOpenShop, dispatch: 'Kodur', supportEmail: 'hello@example.test' },
    completeShop,
  ]) {
    const result = checkOrdering(profile, env, setup);
    assert.equal(result.open, true);
    assert.deepEqual(blockedIds(result), []);
    const business = result.checks.find((check) => check.id === 'business');
    assert.ok(business);
    assert.equal(business.label, 'Shop settings available');
    assert.equal(business.ready, true);
  }
  // Callers that have already loaded settings may omit the optional availability flag.
  assert.equal(checkOrdering(blankOpenShop, env, { siteOrigin: true, delivery: 'open' }).open, true);
});

test('missing profile, licence and policy details remain informational rather than ordering blockers', () => {
  assert.ok(missingBusinessFields(blankOpenShop).length > 0);
  assert.deepEqual(
    missingBusinessFields({ ...completeShop, foodLicence: ' ', supportEmail: '' }),
    ['food licence or registration', 'valid customer care email'],
  );
  const result = checkOrdering({
    ...completeShop,
    legalName: '', address: '', dispatch: '', grievance: '', foodLicence: '',
    delivery: '', returns: '', privacy: '', terms: '', supportEmail: '', supportPhone: '',
  }, env, setup);
  assert.equal(result.open, true);
  assert.deepEqual(blockedIds(result), []);
});

test('both saved and environment ordering switches remain required with a blank public profile', () => {
  const savedClosed = checkOrdering({ ...blankOpenShop, open: false }, env, setup);
  assert.equal(savedClosed.open, false);
  assert.deepEqual(blockedIds(savedClosed), ['shop']);
  for (const value of [undefined, '', 'false', 'TRUE', ' true ']) {
    const result = checkOrdering(blankOpenShop, { ...env, ENABLE_CHECKOUT: value }, setup);
    assert.equal(result.open, false);
    assert.deepEqual(blockedIds(result), ['environment']);
  }
});

test('blank profiles do not bypass missing or invalid signing, payment and database configuration', () => {
  const checksForKeys = {
    ELAM_BAG_SECRET: 'bag',
    ELAM_MERCHANT_UPI_ID: 'payment',
    ELAM_UPI_PAYEE_NAME: 'payment',
    SUPABASE_URL: 'database',
    SUPABASE_PUBLISHABLE_KEY: 'database',
    SUPABASE_SECRET_KEY: 'database',
  } as const;
  for (const [key, checkId] of Object.entries(checksForKeys)) {
    const result = checkOrdering(blankOpenShop, { ...env, [key]: '' }, setup);
    assert.equal(result.open, false, key);
    assert.deepEqual(blockedIds(result), [checkId], key);
  }
  for (const [changes, checkId] of [
    [{ ELAM_UPI_PAYEE_NAME: '  ' }, 'payment'],
    [{ ELAM_MERCHANT_UPI_ID: 'invalid' }, 'payment'],
    [{ ELAM_MERCHANT_UPI_ID: 'fixture@example with-spaces' }, 'payment'],
    [{ ELAM_BAG_SECRET: 'x'.repeat(31) }, 'bag'],
  ] as const) {
    const result = checkOrdering(blankOpenShop, { ...env, ...changes }, setup);
    assert.equal(result.open, false);
    assert.deepEqual(blockedIds(result), [checkId]);
  }
});

test('site, delivery and shop-settings load failures continue to close ordering', () => {
  for (const [changes, checkId] of [
    [{ siteOrigin: false }, 'site'],
    [{ delivery: 'closed' }, 'delivery'],
    [{ delivery: 'unavailable' }, 'delivery'],
    [{ businessAvailable: false }, 'business'],
  ] as const) {
    for (const profile of [blankOpenShop, completeShop]) {
      const result = checkOrdering(profile, env, { ...setup, ...changes });
      assert.equal(result.open, false);
      assert.deepEqual(blockedIds(result), [checkId]);
    }
  }
  const unavailable = checkOrdering(blankOpenShop, env, { ...setup, businessAvailable: false });
  assert.match(unavailable.checks.find((check) => check.id === 'business')!.help, /could not be loaded/i);
});

test('ready and blocked ordering checklists never expose configured credential or payment values', () => {
  const results = [
    checkOrdering(blankOpenShop, env, setup),
    checkOrdering({ ...blankOpenShop, open: false }, env, setup),
    checkOrdering(blankOpenShop, env, { siteOrigin: false, delivery: 'unavailable', businessAvailable: false }),
  ];
  for (const result of results) {
    const publicOutput = JSON.stringify(result);
    for (const [key, value] of Object.entries(env)) {
      if (!['ENABLE_CHECKOUT','ELAM_PAYMENT_PROVIDER'].includes(key)) assert.ok(!publicOutput.includes(value), `${key} leaked into the checklist`);
    }
  }
});
