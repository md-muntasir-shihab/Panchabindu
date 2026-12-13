import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  countStockAlerts,
  describeVariantAxes,
  summarizeProductStock,
  summarizeStockAlertCounts,
  summarizeVariantStock,
  variantStockLabel,
} from './variant-stock';

it('counts only non-archived low or out-of-stock variants and respects a zero threshold', () => {
  const sample = [
    { status: 'active', lowStockThreshold: 0, variants: [{ stockAvailable: 0 }, { stockAvailable: 1 }] },
    { status: 'draft', variants: [{ stockOnHand: 8, stockReserved: 3 }, { stockAvailable: 6 }] },
    { status: 'archived', variants: [{ stockAvailable: 0 }] },
  ];
  assert.equal(countStockAlerts(sample), 2);
  assert.deepEqual(summarizeStockAlertCounts(sample), { total: 2, low: 1, out: 1 });
});

/**
 * The catalog bug was arithmetic, not styling: "কোন ভ্যারিয়েন্টের কত পিস আছে"
 * could not be answered because reserved pieces were counted as sellable.
 */
describe('summarizeVariantStock', () => {
  it('reports available = onHand - reserved, never negative', () => {
    const summary = summarizeVariantStock({ stockOnHand: 26, stockReserved: 23 });
    assert.equal(summary.onHand, 26);
    assert.equal(summary.reserved, 23);
    assert.equal(summary.available, 3);

    const oversold = summarizeVariantStock({ stockOnHand: 2, stockReserved: 9 });
    assert.equal(oversold.available, 0, 'reserved pieces must never make stock negative');
    assert.equal(oversold.state, 'out');
  });

  it('trusts a server-provided stockAvailable but falls back safely', () => {
    assert.equal(
      summarizeVariantStock({ stockOnHand: 10, stockReserved: 0, stockAvailable: 4 }).available,
      4
    );
    assert.equal(
      summarizeVariantStock({ stockOnHand: 10, stockReserved: 0, stockAvailable: null }).available,
      10
    );
  });

  it('classifies out / low / ok against the product threshold', () => {
    assert.equal(summarizeVariantStock({ stockOnHand: 0, stockReserved: 0 }, 5).state, 'out');
    assert.equal(summarizeVariantStock({ stockOnHand: 3, stockReserved: 0 }, 5).state, 'low');
    assert.equal(summarizeVariantStock({ stockOnHand: 5, stockReserved: 0 }, 5).state, 'low');
    assert.equal(summarizeVariantStock({ stockOnHand: 6, stockReserved: 0 }, 5).state, 'ok');
  });

  it('carries in-transit and damaged counts through for the details popover', () => {
    const summary = summarizeVariantStock({
      stockOnHand: 12,
      stockReserved: 2,
      stockInTransit: 5,
      stockDamaged: 1,
    });
    assert.equal(summary.inTransit, 5);
    assert.equal(summary.damaged, 1);
    assert.equal(summary.available, 10);
  });

  it('survives junk numbers instead of rendering NaN', () => {
    const summary = summarizeVariantStock(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      { stockOnHand: undefined, stockReserved: Number.NaN } as any
    );
    assert.equal(summary.onHand, 0);
    assert.equal(summary.reserved, 0);
    assert.equal(summary.available, 0);
  });
});

describe('summarizeProductStock', () => {
  it('rolls variants up and counts how many are fully sold out', () => {
    const rollup = summarizeProductStock(
      [
        { variantId: 'a', stockOnHand: 26, stockReserved: 23 },
        { variantId: 'b', stockOnHand: 0, stockReserved: 0 },
        { variantId: 'c', stockOnHand: 0, stockReserved: 0 },
      ],
      5
    );
    assert.equal(rollup.variantCount, 3);
    assert.equal(rollup.onHand, 26);
    assert.equal(rollup.available, 3);
    assert.equal(rollup.outOfStockVariants, 2);
    assert.equal(rollup.state, 'low');
  });

  it('marks a product out of stock only when nothing is sellable', () => {
    const rollup = summarizeProductStock(
      [
        { stockOnHand: 4, stockReserved: 4 },
        { stockOnHand: 0, stockReserved: 0 },
      ],
      5
    );
    assert.equal(rollup.available, 0);
    assert.equal(rollup.state, 'out');
  });
});

describe('labels', () => {
  it('localises every state in Bangla and English', () => {
    assert.equal(variantStockLabel('out', true), 'স্টক আউট');
    assert.equal(variantStockLabel('low', true), 'কম স্টক');
    assert.equal(variantStockLabel('ok', true), 'স্টকে আছে');
    assert.equal(variantStockLabel('out', false), 'Out of stock');
    assert.equal(variantStockLabel('low', false), 'Low stock');
    assert.equal(variantStockLabel('ok', false), 'In stock');
  });

  it('summarises variant axes without leaking empty values', () => {
    assert.equal(describeVariantAxes({ 'সাইজ': 'M', 'রং': 'লাল' }), 'সাইজ: M · রং: লাল');
    assert.equal(describeVariantAxes({ 'সাইজ': 'M', 'রং': '' }, 'স্ট্যান্ডার্ড'), 'সাইজ: M');
    assert.equal(describeVariantAxes({}, 'স্ট্যান্ডার্ড'), 'স্ট্যান্ডার্ড');
    assert.equal(describeVariantAxes(null, 'ডিফল্ট'), 'ডিফল্ট');
  });
});
