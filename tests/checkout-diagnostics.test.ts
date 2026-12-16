import test from 'node:test';
import assert from 'node:assert/strict';
import { checkoutDatabaseDiagnostic, checkoutIssueMessage } from '../src/lib/checkout-diagnostics';

test('missing checkout columns, functions and stale API schema have actionable upgrade diagnostics', () => {
  for (const code of ['42703', '42P01', '42883', 'PGRST202', 'PGRST203', 'PGRST204', 'PGRST205']) {
    const issue = checkoutDatabaseDiagnostic({ code, message: 'Missing function public.elam_checkout_place(p_pin, p_details)' });
    assert.equal(issue.code, 'ELAM-CHECKOUT-SCHEMA');
    assert.match(issue.action, /015_order_notifications\.sql/);
    assert.equal(checkoutIssueMessage(issue.code), issue.message);
  }
});

test('permission failures are separated from missing-schema and transient failures', () => {
  for (const error of [{ code: '42501' }, { code: 'PGRST301' }, { status: 401 }, { status: 403 }]) {
    const issue = checkoutDatabaseDiagnostic(error);
    assert.equal(issue.code, 'ELAM-CHECKOUT-ACCESS');
    assert.match(issue.action, /SUPABASE_SECRET_KEY/);
  }
  for (const code of ['08006', '57014', '53300', 'PGRST003']) {
    const issue = checkoutDatabaseDiagnostic({ code });
    assert.equal(issue.code, 'ELAM-CHECKOUT-CONNECTION');
    assert.match(issue.message, /same order/);
    assert.match(issue.action, /already have committed/);
  }
});

test('diagnostics never copy database messages, private SQL values, credentials or arbitrary codes', () => {
  const privateValue = 'private-address-and-secret-that-must-not-appear';
  for (const error of [undefined, null, Error(privateValue), privateValue,
    { code: privateValue, message: privateValue, details: privateValue, hint: privateValue },
    { code: '42703', message: privateValue, query: privateValue, details: privateValue },
  ]) {
    const issue = checkoutDatabaseDiagnostic(error);
    assert.equal(JSON.stringify(issue).includes(privateValue), false);
  }
  for (const input of ['__proto__', 'constructor', 'toString', '<script>', {}, null, undefined]) {
    assert.equal(checkoutIssueMessage(input), null);
  }
});

test('unknown errors preserve uncertain-order recovery rather than asserting no order exists', () => {
  for (const error of [null, { code: '23505' }, { code: 'P0001', message: 'unexpected' }]) {
    const issue = checkoutDatabaseDiagnostic(error);
    assert.equal(issue.code, 'ELAM-CHECKOUT-UNKNOWN');
    assert.match(issue.message, /could not confirm whether/);
    assert.match(issue.message, /retry the same order/);
  }
});
