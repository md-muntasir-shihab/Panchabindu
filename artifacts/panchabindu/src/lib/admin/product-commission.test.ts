import assert from 'node:assert/strict';
import test from 'node:test';
import { productCommissionBp, productMarginPoisha } from './product-commission';

test('product rate is the sole editable basis and uses exact poisha rounding', () => {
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