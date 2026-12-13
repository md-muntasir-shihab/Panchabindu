import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

(globalThis as unknown as { React: typeof React }).React = React;

/**
 * Reported bug: "এখানে কোন ভারিয়েন্টের কত পিস আছে কত পিস স্টক আর স্টক আউট কিনা
 * এসব ভাল ভাবে দেখা যাচ্ছে না" — the catalog table rolled every variant into one
 * aggregate number, so 23 reserved pieces made a product look healthy when only
 * 3 were sellable.
 *
 * These assertions pin the variant-first markup: one sub-row per variant, its own
 * sellable count, its own out/low/in-stock state, and a product-level roll-up.
 */

const makeVariant = (overrides: Record<string, unknown>) => ({
  variantId: 'v1',
  productId: 'p1',
  internalVendorSku: 'VND-1',
  publicSku: 'BG-T-1',
  titleBn: 'স্ট্যান্ডার্ড',
  titleEn: 'Standard',
  attributes: {},
  imageUrl: null,
  supplierCostPoisha: 1000,
  supplierProfitPoisha: 100,
  supplierPayablePoisha: 1100,
  platformMarginPoisha: 200,
  salePricePoisha: 1300,
  compareAtPricePoisha: null,
  weightGrams: 500,
  stockOnHand: 0,
  stockReserved: 0,
  stockInTransit: 0,
  stockDamaged: 0,
  stockAvailable: 0,
  ...overrides,
});

const baseProduct = {
  productId: 'p1',
  vendorId: 'v1',
  vendorCode: 'VND-001',
  vendorBusinessName: 'ভেন্ডর',
  categoryId: 'c1',
  slug: 's',
  nameBn: 'হাফ-সিল্ক শাড়ি',
  nameEn: 'Half-silk saree',
  descriptionBn: 'বর্ণনা',
  descriptionEn: 'desc',
  specs: [],
  variantAxes: ['সাইজ'],
  images: [],
  isFeatured: false,
  isFreeDelivery: false,
  requiresAdvanceCourierCharge: false,
  customAdvanceDepositPoisha: 0,
  lowStockThreshold: 5,
  leadTimeDays: 2,
  commissionOverrideBp: null,
  totalSoldCount: 0,
  totalReturnedCount: 0,
  ratingAvgBp: 500,
  reviewCount: 0,
  status: 'active' as const,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  variants: [
    // 26 on hand, 23 reserved -> only 3 sellable (the exact reported case)
    makeVariant({
      variantId: 'v-m',
      publicSku: 'BG-JAM-M',
      attributes: { 'সাইজ': 'M' },
      stockOnHand: 26,
      stockReserved: 23,
      stockAvailable: 3,
      lowStockThreshold: 5,
    }),
    // Fully sold out
    makeVariant({
      variantId: 'v-l',
      publicSku: 'BG-JAM-L',
      attributes: { 'সাইজ': 'L' },
      stockOnHand: 0,
      stockReserved: 0,
      stockAvailable: 0,
    }),
    // Healthy
    makeVariant({
      variantId: 'v-xl',
      publicSku: 'BG-JAM-XL',
      attributes: { 'সাইজ': 'XL' },
      stockOnHand: 40,
      stockReserved: 0,
      stockAvailable: 40,
      stockInTransit: 6,
    }),
  ],
};

async function renderProducts(products: unknown[], locale: 'bn' | 'en', initialTab: 'products' | 'overview' = 'products') {
  const { ProductManagementStudioPanel } = await import('@/components/admin/product-studio-panel');
  return renderToStaticMarkup(
    React.createElement(ProductManagementStudioPanel as never, {
      products,
      categories: [],
      vendors: [],
      moderatedReviews: [],
      onRefresh: async () => {},
      currentUserId: 'u1',
      userRole: 'super_admin',
      initialTab,
      locale,
    } as never)
  );
}

async function renderStudio(locale: 'bn' | 'en') {
  return renderProducts([baseProduct], locale);
}

/** Pull one stock-health tile so an assertion cannot match a neighbouring tile. */
function healthTile(html: string, key: string): string {
  const start = html.indexOf(`data-testid="stock-health-${key}"`);
  assert.ok(start > -1, `stock-health-${key} tile missing`);
  const end = html.indexOf('data-testid="stock-health-', start + 10);
  return html.slice(start, end > -1 ? end : undefined);
}

test('every variant gets its own stock sub-row, tagged with its own state', async () => {
  const html = await renderStudio('bn');
  for (const [variantId, state] of [
    ['v-m', 'low'],
    ['v-l', 'out'],
    ['v-xl', 'ok'],
  ]) {
    assert.match(
      html,
      new RegExp(`data-testid="variant-stock-${variantId}" data-stock-state="${state}"`),
      `variant ${variantId} must render its own row marked "${state}"`
    );
  }
});

/** Pull one variant's rendered sub-row so assertions cannot match a neighbour. */
function variantRow(html: string, variantId: string): string {
  const start = html.indexOf(`data-testid="variant-stock-${variantId}"`);
  assert.ok(start > -1, `variant ${variantId} row missing`);
  const end = html.indexOf('data-testid="variant-stock-', start + 10);
  return html.slice(start, end > -1 ? end : start + 2500);
}

test('the sold-out variant is named as such instead of hiding in an aggregate', async () => {
  const html = await renderStudio('bn');
  const soldOut = variantRow(html, 'v-l');
  assert.match(soldOut, /স্টক আউট/, 'the empty variant must say স্টক আউট');

  // 26 on hand with 23 reserved leaves 3 sellable — never 26.
  const partial = variantRow(html, 'v-m');
  assert.match(partial, /৩/);
  assert.match(partial, /কম স্টক/);
  assert.match(partial, /২৩/);
});

test('product-level roll-up shows sellable, on-hand and reserved separately', async () => {
  const html = await renderStudio('bn');
  assert.match(html, /বিক্রয়যোগ্য/);
  assert.match(html, /পিস বিক্রয়যোগ্য/);
  // 43 sellable (3 + 0 + 40), 66 on hand, 23 reserved.
  assert.match(html, /৬৬/);
  assert.match(html, /৪৩/);
  assert.match(html, /২৩/);
  // Only one variant is fully out.
  assert.match(html, /১ টি ভ্যারিয়েন্ট শেষ/);
});

test('the stock health strip summarises out and low variants', async () => {
  const html = await renderProducts([baseProduct], 'bn', 'overview');
  assert.match(html, /data-testid="stock-health-out"/);
  assert.match(html, /data-testid="stock-health-low"/);
  assert.match(html, /data-testid="stock-health-available"/);
  assert.match(html, /স্টক আউট ভ্যারিয়েন্ট/);
});

test('English locale carries the same variant-level detail', async () => {
  const html = await renderStudio('en');
  assert.match(html, /Out of stock/);
  assert.match(html, /sellable/i);
  assert.match(html, /variant out/);
  // The cramped legacy columns must be gone.
  assert.doesNotMatch(html, /3-Tier Pricing Breakdown/);
});

/**
 * The price column shows a ৳min – ৳max range across variants, so the supplier
 * payable under it must cover the same variants. It used to print variants[0] only,
 * which contradicted the range on any product whose variants cost different amounts.
 */
test('the price column pairs the retail range with the matching supplier payable range', async () => {
  const html = await renderProducts(
    [
      {
        ...baseProduct,
        productId: 'p-two',
        nameBn: 'দুই দামের পণ্য',
        nameEn: 'Two-price product',
        variants: [
          makeVariant({
            variantId: 'price-a',
            publicSku: 'BG-PR-A',
            supplierPayablePoisha: 800_000,
            salePricePoisha: 900_000,
          }),
          makeVariant({
            variantId: 'price-b',
            publicSku: 'BG-PR-B',
            supplierPayablePoisha: 820_000,
            salePricePoisha: 950_000,
          }),
        ],
      },
    ],
    'bn'
  );
  assert.match(html, /৳ ৯,০০০ – ৳ ৯,৫০০/);
  assert.match(html, /সাপ্লায়ার প্রদেয় ৳ ৮,০০০ – ৳ ৮,২০০/);
  // The single-variant figure must not survive next to a range.
  assert.doesNotMatch(html, /সাপ্লায়ার প্রদেয় ৳ ৮,০০০(?! –)/);
});

/**
 * Archived products are off the storefront, so their units are not sellable. The
 * health strip used to add them in, inflating "বিক্রয়যোগ্য পিস".
 */
test('the stock health strip leaves archived products out of the sellable totals', async () => {
  const html = await renderProducts(
    [
      {
        ...baseProduct,
        productId: 'p-live',
        variants: [
          makeVariant({
            variantId: 'live-1',
            publicSku: 'BG-LIVE-1',
            stockOnHand: 7,
            stockAvailable: 7,
          }),
        ],
      },
      {
        ...baseProduct,
        productId: 'p-archived',
        status: 'archived' as const,
        variants: [
          makeVariant({
            variantId: 'archived-1',
            publicSku: 'BG-ARC-1',
            stockOnHand: 50,
            stockAvailable: 50,
          }),
        ],
      },
    ],
    'bn',
    'overview'
  );
  const available = healthTile(html, 'available');
  assert.match(available, /৭/, 'the live product\u2019s 7 sellable pieces must be counted');
  assert.doesNotMatch(available, /৫৭|৫০/, 'archived stock must not be counted as sellable');
  assert.match(html, /সক্রিয় ও ড্রাফট পণ্য \(আর্কাইভড বাদে\)/);
});
