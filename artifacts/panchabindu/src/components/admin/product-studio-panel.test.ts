import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// Some child panels rely on the classic JSX runtime during SSR; expose React globally.
(globalThis as unknown as { React: typeof React }).React = React;

/**
 * Render-level checks for the storefront-visibility affordances in the Product Studio.
 *
 * Reported bug: "নতুন এড করা প্রোডাক্ট দেখা যাচ্ছে না". A product only reaches
 * `/api/storefront` when `status === 'active'` and every new product starts as
 * `draft`, so the studio must (a) name the reason on the row and (b) offer a
 * one-click publish. These assertions pin that markup.
 */

const variant = {
  variantId: 'var1',
  productId: 'p1',
  internalVendorSku: 'VND-1',
  publicSku: 'BG-T-1',
  titleBn: 'ফ্রি',
  titleEn: 'Free',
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
};

const baseProduct = {
  productId: 'p1',
  vendorId: 'v1',
  vendorCode: 'VND-001',
  vendorBusinessName: 'ভেন্ডর',
  categoryId: 'c1',
  slug: 's',
  nameBn: 'ড্রাফট পণ্য',
  nameEn: 'Draft product',
  descriptionBn: 'বর্ণনা',
  descriptionEn: 'desc',
  specs: [],
  variantAxes: [],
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
  status: 'draft' as const,
  createdAt: '2026-11-19T00:00:00.000Z',
  updatedAt: '2026-11-19T00:00:00.000Z',
  variants: [variant],
};

async function renderStudio(locale: 'bn' | 'en', initialTab: 'products' | 'overview' = 'products') {
  const { ProductManagementStudioPanel } = await import('@/components/admin/product-studio-panel');
  return renderToStaticMarkup(
    React.createElement(ProductManagementStudioPanel as never, {
      products: [baseProduct, { ...baseProduct, productId: 'p2', status: 'active' }],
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

test('the catalog tab names the draft reason and offers one-click publish', async () => {
  const html = await renderStudio('bn');
  assert.match(html, /ড্রাফট — ওয়েবসাইটে দেখা যাচ্ছে না/);
  assert.match(html, /লাইভ করুন/);
  assert.doesNotMatch(html, /stock-health-available/);
});

test('the visibility summary counts live vs draft products', async () => {
  const html = await renderStudio('bn', 'overview');
  assert.match(html, /১ টি পণ্য ওয়েবসাইটে দৃশ্যমান/);
  assert.match(html, /১ টি ড্রাফট — ওয়েবসাইটে দেখা যাচ্ছে না/);
  assert.match(html, /ড্রাফট পণ্য দেখুন/);
});

test('English locale gets the same affordances', async () => {
  const html = await renderStudio('en');
  assert.match(html, /Draft — not on the website/);
  assert.match(html, /Publish/);
  assert.match(await renderStudio('en', 'overview'), /Show draft products/);
});
