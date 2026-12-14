import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatPackWeight, parsePackWeight } from '../src/lib/pack-weight';

test('pack labels use actual grams and kilograms', () => {
  for (const [grams, label] of [[1, '1 g'], [200, '200 g'], [999, '999 g'], [1000, '1 kg'], [1200, '1.2 kg'], [1250, '1.25 kg'], [5000, '5 kg']] as const)
    assert.equal(formatPackWeight(grams), label);
  for (const grams of [0, -1, 1.5, NaN, Infinity]) assert.throws(() => formatPackWeight(grams));
});

test('admin weight entry converts units without floating-point rounding', () => {
  for (const [amount, unit, grams] of [['200', 'g', 200], ['200.00', 'g', 200], ['1', 'kg', 1000], ['1.001', 'kg', 1001], ['1.2500', 'kg', 1250], ['0.2', 'kg', 200], ['.2', 'kg', 200], ['0.001', 'kg', 1], ['5', 'kg', 5000]] as const)
    assert.equal(parsePackWeight(amount, unit), grams);
});

test('invalid sizes and partial grams are rejected', () => {
  for (const [amount, unit] of [['', 'g'], ['0', 'g'], ['-1', 'g'], ['1.1', 'g'], ['0.0001', 'kg'], ['1.0001', 'kg'], ['5.001', 'kg'], ['5001', 'g'], ['1e3', 'g'], ['1,000', 'g'], ['NaN', 'g'], ['1', 'lb'], ['99999999999999999999999999999999999', 'kg']])
    assert.throws(() => parsePackWeight(amount, unit));
});
