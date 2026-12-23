import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addSmartOrderCartItem,
  resolveProductVariantImage,
  setSmartOrderCartItemQuantity,
  switchSmartOrderCartVariant,
  type SmartOrderCartItem,
} from './smart-order-cart';

const PLACEHOLDER_PATH = '/assets/product-placeholder.svg';

test('resolveProductVariantImage prefers variant image, falls back to product cover, then placeholder', () => {
  assert.equal(
    resolveProductVariantImage(
      { images: ['/images/product-cover.jpg'] },
      { imageUrl: '/images/variant-red.jpg' },
    ),
    '/images/variant-red.jpg',
  );

  assert.equal(
    resolveProductVariantImage(
      { images: ['/images/product-cover.jpg'] },
      { imageUrl: null },
    ),
    '/images/product-cover.jpg',
  );

  assert.equal(
    resolveProductVariantImage({ images: [] }, { imageUrl: '' }),
    PLACEHOLDER_PATH,
  );

  // Blocks unsafe javascript: URLs via productImageUrl sanitization
  assert.equal(
    resolveProductVariantImage(
      { images: ['javascript:alert(1)'] },
      { imageUrl: 'javascript:alert(2)' },
    ),
    PLACEHOLDER_PATH,
  );
});

test('addSmartOrderCartItem merges duplicates and respects available stock', () => {
  const initial: SmartOrderCartItem[] = [];
  const step1 = addSmartOrderCartItem(
    initial,
    { productId: 'p1', variantId: 'v1', quantity: 2 },
    5,
  );
  assert.deepEqual(step1, [{ productId: 'p1', variantId: 'v1', quantity: 2 }]);

  const step2 = addSmartOrderCartItem(
    step1,
    { productId: 'p1', variantId: 'v1', quantity: 10 },
    5,
  );
  assert.deepEqual(step2, [{ productId: 'p1', variantId: 'v1', quantity: 5 }]);

  // Zero-stock item is ignored
  const step3 = addSmartOrderCartItem(
    step2,
    { productId: 'p2', variantId: 'v2', quantity: 1 },
    0,
  );
  assert.deepEqual(step3, step2);
});

test('setSmartOrderCartItemQuantity clamps between 1 and stockAvailable (max 100)', () => {
  const cart: SmartOrderCartItem[] = [
    { productId: 'p1', variantId: 'v1', quantity: 2 },
  ];

  assert.deepEqual(setSmartOrderCartItemQuantity(cart, 'v1', 0, 10), [
    { productId: 'p1', variantId: 'v1', quantity: 1 },
  ]);
  assert.deepEqual(setSmartOrderCartItemQuantity(cart, 'v1', 25, 8), [
    { productId: 'p1', variantId: 'v1', quantity: 8 },
  ]);
  assert.deepEqual(setSmartOrderCartItemQuantity(cart, 'v1', Number.NaN, 8), [
    { productId: 'p1', variantId: 'v1', quantity: 1 },
  ]);
});

test('switchSmartOrderCartVariant replaces variant or merges quantities without exceeding target stock', () => {
  const cart: SmartOrderCartItem[] = [
    { productId: 'p1', variantId: 'v1', quantity: 4 },
  ];

  // Switch to new variant with smaller stock -> clamped
  const switched = switchSmartOrderCartVariant(cart, 'v1', 'v2', 'p1', 3);
  assert.deepEqual(switched, [{ productId: 'p1', variantId: 'v2', quantity: 3 }]);

  // Switch when target variant is already in cart -> merges and clamps
  const multiCart: SmartOrderCartItem[] = [
    { productId: 'p1', variantId: 'v1', quantity: 3 },
    { productId: 'p1', variantId: 'v2', quantity: 4 },
  ];
  const merged = switchSmartOrderCartVariant(multiCart, 'v1', 'v2', 'p1', 6);
  assert.deepEqual(merged, [{ productId: 'p1', variantId: 'v2', quantity: 6 }]);

  // Switching to out-of-stock target keeps cart unchanged
  assert.deepEqual(switchSmartOrderCartVariant(cart, 'v1', 'v3', 'p1', 0), cart);
});
