import assert from 'node:assert/strict';
import test from 'node:test';
import { addSmartOrderCartItem } from './smart-order-cart';

test('smart order cart keeps distinct product variants together in one order', () => {
  const first = { productId: 'product-1', variantId: 'variant-1', quantity: 2 };
  const second = { productId: 'product-2', variantId: 'variant-2', quantity: 1 };
  assert.deepEqual(addSmartOrderCartItem([first], second, 8), [first, second]);
});

test('adding an already selected variant increments its quantity without exceeding available stock', () => {
  const items = [{ productId: 'product-1', variantId: 'variant-1', quantity: 2 }];
  assert.deepEqual(
    addSmartOrderCartItem(items, { ...items[0]!, quantity: 3 }, 4),
    [{ ...items[0]!, quantity: 4 }],
  );
  assert.deepEqual(
    addSmartOrderCartItem(items, { productId: 'product-1', variantId: 'variant-1', quantity: 1 }, 0),
    items,
  );
  assert.deepEqual(
    addSmartOrderCartItem([], { productId: 'product-3', variantId: 'variant-3', quantity: 150 }, 500),
    [{ productId: 'product-3', variantId: 'variant-3', quantity: 100 }],
    'quantity respects the create-order API maximum',
  );
});
