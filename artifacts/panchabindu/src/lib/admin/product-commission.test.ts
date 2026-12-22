import assert from 'node:assert/strict';
import test from 'node:test';
import {
  parseFixedCommissionPoisha,
  productCommissionBp,
  productMarginPoisha,
} from './product-commission';

test('fixed Taka commission parser converts ASCII & Bangla amounts into exact integer poisha', () => {
  assert.equal(parseFixedCommissionPoisha(0), 0);
  assert.equal(parseFixedCommissionPoisha(150), 15000);
  assert.equal(parseFixedCommissionPoisha('150.50'), 15050);
  assert.equal(parseFixedCommissionPoisha('২৫০.২৫'), 25025);
  assert.equal(parseFixedCommissionPoisha('1,200'), 120000);
  assert.equal(parseFixedCommissionPoisha(''), 0);
  for (const invalid of [-1, Number.NaN, '-10', '10.999', 'abc', '1e2']) {
    assert.throws(() => parseFixedCommissionPoisha(invalid), RangeError);
  }
});

test('legacy rate helpers remain exact for backward compatibility', () => {
  assert.equal(productCommissionBp('15'), 1500);
  assert.equal(productCommissionBp('12.34'), 1234);
  assert.equal(productCommissionBp('0'), 0);
  assert.equal(productCommissionBp(''), null);
  assert.equal(productMarginPoisha(1000, 200, 1500), 18000);
  assert.equal(productMarginPoisha(1.01, 0, 500), 5);
  assert.equal(productMarginPoisha(1.10, 0, 500), 6);
  for (const rate of ['-1', '101', '10.999', 'abc', '1e2']) {
    assert.throws(() => productCommissionBp(rate), RangeError);
  }
});