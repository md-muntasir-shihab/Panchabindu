import assert from 'node:assert/strict';
import test from 'node:test';
import { adminRequest, createStaffSession, loginAdmin, readWorkspace, startDisposableServer } from './admin-test-helpers.mjs';

let server;
let session;
test.before(async () => {
  server = await startDisposableServer({ label: 'studio-commerce' });
  session = await loginAdmin(server.baseUrl);
});
test.after(async () => server?.stop());

const workspace = () => readWorkspace(server.baseUrl, session);
const post = (body) => adminRequest(server.baseUrl, session, 'POST', '/api/admin/workspace', body);
async function detail(slug) {
  const response = await fetch(`${server.baseUrl}/api/storefront?slug=${encodeURIComponent(slug)}`);
  assert.equal(response.status, 200);
  return (await response.json()).data;
}

test('sales units, labels, retail prices, attributes and stock persist without changing shipping math', async () => {
  const setup = await workspace();
  const vendor = setup.vendors.find((entry) => entry.status === 'active');
  const category = setup.categories.find((entry) => entry.isActive);
  assert.ok(vendor && category);
  const variant = {
    publicSku: 'AUDIT-SHIRT-S', titleBn: 'এস', titleEn: 'S', attributes: { size: 'S' },
    supplierCostPoisha: 40000, supplierProfitPoisha: 5000, platformMarginPoisha: 10000,
    salePricePoisha: 55000, mrpPricePoisha: 65000, stockOnHand: 12, weightGrams: 325,
  };
  const product = {
    nameBn: 'পরীক্ষার শার্ট', nameEn: 'Studio audit shirt', descriptionBn: 'ফিক্সচার পণ্য।',
    vendorId: vendor.vendorId, categoryId: category.id, status: 'active', salesUnit: 'pcs',
    salesUnitLabel: 'shirt', lowStockThreshold: 0,
    variants: [variant, { ...variant, publicSku: 'AUDIT-SHIRT-M', titleBn: 'এম', titleEn: 'M', attributes: { size: 'M', finish: 'matte' } }],
  };
  const save = (overrides) => post({ operation: 'upsert_product', product: { ...product, ...overrides } });
  assert.equal((await save({ salesUnit: 'invalid' })).status, 400);
  assert.equal((await save({ salesUnitLabel: 'bad\nlabel' })).status, 400);
  assert.equal((await save({ variants: [{ ...variant, salePricePoisha: 44000 }] })).status, 400);
  const created = await save();
  assert.equal(created.status, 200, created.text);
  const saved = (await workspace()).products.find((entry) => entry.productId === created.json.product.productId);
  assert.equal(saved.salesUnitLabel, 'shirt');
  assert.equal(saved.lowStockThreshold, 0);
  assert.equal(saved.variants[0].supplierPayablePoisha, 45000);
  const first = await detail(saved.slug);
  assert.equal(first.product.salesUnit, 'pcs');
  assert.equal(first.product.salesUnitLabel, 'shirt');
  assert.equal(first.product.variants[0].salePricePoisha, 55000);
  assert.equal(first.product.variants[0].compareAtPricePoisha, 65000);
  assert.equal(first.product.variants[1].attributes.finish, 'matte');
  assert.equal('supplierPayablePoisha' in first.product.variants[0], false);
  const checkout = new URLSearchParams({ pagePath: '/checkout', q: JSON.stringify({
    districtId: 1, items: [{ productId: saved.productId, variantId: saved.variants[0].variantId, quantity: 2 }],
  }) });
  const quoteResponse = await fetch(`${server.baseUrl}/api/page-data?${checkout}`);
  assert.equal(quoteResponse.status, 200);
  const quote = (await quoteResponse.json()).data.props.checkout.quote;
  assert.equal(quote.subtotalPoisha, 110000);
  assert.equal(quote.totalWeightGrams, 650);
  const variants = product.variants.map((entry, index) => ({ ...entry, variantId: saved.variants[index].variantId, weightGrams: undefined }));
  const legacy = await save({ productId: saved.productId, salesUnit: undefined, salesUnitLabel: undefined, variants });
  assert.equal(legacy.status, 200, legacy.text);
  assert.equal(legacy.json.product.salesUnit, 'pcs');
  assert.equal(legacy.json.product.salesUnitLabel, 'shirt');
  assert.equal(legacy.json.product.variants[0].weightGrams, 325);
  for (const unit of ['set', 'kg', 'ml', 'm', 'sq ft']) {
    const updated = await save({ productId: saved.productId, salesUnit: unit, salesUnitLabel: '', variants });
    assert.equal(updated.status, 200, updated.text);
    assert.equal((await detail(saved.slug)).product.salesUnit, unit);
  }
});

test('product-linked moderation controls public comments and rating aggregates', async () => {
  const setup = await workspace();
  const review = setup.phase6Overview?.moderatedReviews.find((entry) => entry.moderationStatus === 'pending' && setup.products.some((p) => p.productId === entry.productId && p.status === 'active'));
  assert.ok(review);
  const product = setup.products.find((entry) => entry.productId === review.productId);
  const moderate = (decision) => post({ operation: 'moderate_product_review', reviewId: review.reviewId, decision });
  const before = await detail(product.slug);
  assert.equal(before.reviews.some((entry) => entry.id === review.reviewId), false);
  const approved = await moderate('approved');
  assert.equal(approved.status, 200, approved.text);
  assert.ok(approved.json.reviews.find((entry) => entry.reviewId === review.reviewId)?.moderatedAt);
  const after = await detail(product.slug);
  assert.ok(after.reviews.some((entry) => entry.id === review.reviewId));
  assert.equal(after.product.reviewCount, before.product.reviewCount + 1);
  assert.equal(after.product.ratingAvgBp, Math.round(after.reviews.reduce((sum, entry) => sum + entry.rating, 0) * 100 / after.reviews.length));
  const rejected = await moderate('rejected');
  assert.equal(rejected.status, 200, rejected.text);
  const final = await detail(product.slug);
  assert.deepEqual(final.reviews, before.reviews);
  assert.equal(final.product.ratingAvgBp, before.product.ratingAvgBp);
});

test('existing staff moderation permission exposes only the necessary review workspace', async () => {
  const marketing = await createStaffSession(server.baseUrl, session, { roleSlug: 'marketing_manager' });
  const marketingWorkspace = await readWorkspace(server.baseUrl, marketing);
  assert.equal(marketingWorkspace.canModerateProductReviews, true);
  assert.ok(marketingWorkspace.moderatedReviews.length > 0);
  assert.equal(marketingWorkspace.phase6Overview, null);
  assert.equal('supplierCostPoisha' in marketingWorkspace.products[0].variants[0], false);
  const reviewed = marketingWorkspace.moderatedReviews[0];
  const write = { operation: 'moderate_product_review', reviewId: reviewed.reviewId, decision: 'approved' };
  assert.equal((await adminRequest(server.baseUrl, marketing, 'POST', '/api/admin/workspace', write)).status, 200);
  const packaging = await createStaffSession(server.baseUrl, session, { roleSlug: 'packaging_manager' });
  const packagingWorkspace = await readWorkspace(server.baseUrl, packaging);
  assert.equal(packagingWorkspace.canModerateProductReviews, false);
  assert.equal('moderatedReviews' in packagingWorkspace, false);
  assert.equal((await adminRequest(server.baseUrl, packaging, 'POST', '/api/admin/workspace', write)).status, 403);
});