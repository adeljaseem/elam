import { test } from 'node:test';
import assert from 'node:assert/strict';
import { familyRange, firstPrice } from '../src/lib/catalog';
import { businessComplete, emptyBusiness } from '../src/lib/business-model';
test('twelve confirmed variety names have no fabricated preview pack, price or photograph', () => {
  assert.equal(familyRange.length, 12);
  assert.equal(new Set(familyRange.map(p => p.handle)).size, 12);
  for (const p of familyRange) {
    assert.equal(p.image, null);
    assert.equal(firstPrice(p), '');
    assert.deepEqual(p.variants, []);
  }
  assert.equal(familyRange.filter(p => p.art).length, 8);
  assert.deepEqual(familyRange.filter(p => p.category === 'In Brine').map(p => p.handle),
    ['kanthari-nellikka-brine', 'mango-brine']);
});
test('profile completeness remains informational when public details are blank', () => {
  assert.equal(businessComplete({ ...emptyBusiness, open: true }), false);
});
