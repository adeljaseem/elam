import { test } from 'node:test';
import assert from 'node:assert/strict';
import { familyRange, firstPrice } from '../src/lib/catalog';
import { businessComplete, emptyBusiness } from '../src/lib/business-model';
test('eight confirmed varieties have illustrations and no fabricated pack, price or photograph', () => {
  assert.equal(familyRange.length, 8);
  for (const p of familyRange) {
    assert.equal(p.image, null);
    assert.equal(firstPrice(p), '');
    assert.ok(p.art);
  }
});
test('profile completeness remains informational when public details are blank', () => {
  assert.equal(businessComplete({ ...emptyBusiness, open: true }), false);
});
