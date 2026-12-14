import test from 'node:test';
import assert from 'node:assert/strict';
import { productHandle } from '../src/lib/product-handle';

test('product name becomes a stable, valid store address', () => {
  assert.equal(productHandle('Mango Pickle'), 'mango-pickle');
  assert.equal(productHandle('  Mother’s Lemon & Garlic Pickle  '), 'mother-s-lemon-garlic-pickle');
  assert.equal(productHandle('Café Chilli Pickle'), 'cafe-chilli-pickle');
  assert.match(productHandle('Pickle '.repeat(30)), /^[a-z0-9][a-z0-9-]{0,119}$/);
});
