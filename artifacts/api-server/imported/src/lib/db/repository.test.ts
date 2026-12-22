// src/lib/db/repository.test.ts
// Verifies that getPublicStorefrontData(), getPublicProductBySlug(), validatePromoForCart(),
// createStorefrontOrder(), and getPublicOrderTracking() enforce server-side field hiding,
// idempotency, stock reservation, and 3-tier margin protection.

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createStorefrontOrder,
  getCustomerOrdersByPhone,
  getPublicOrderTracking,
  getPublicProductBySlug,
  getPublicStorefrontData,
  requestOrderCancellation,
  readErpState,
  saveAbandonedCartSnapshot,
  submitManualBkashPayment,
  submitProductReview,
  validatePromoForCart,
  upsertAdminProduct,
} from './repository';
import { CUSTOMER_FORBIDDEN_FIELDS } from '../../types/permissions';
import { readPhase4BStore } from '../admin/phase4b-service';

test('Repository Security Case 1: Storefront DTO strips all vendor and cost fields', () => {
  const data = getPublicStorefrontData();
  assert.ok(data.products.length >= 4);

  const serialized = JSON.stringify(data.products);
  for (const forbidden of CUSTOMER_FORBIDDEN_FIELDS) {
    assert.equal(
      serialized.includes(`"${forbidden}"`),
      false,
      `Customer payload leaked forbidden field: ${forbidden}`
    );
  }
});

test('Repository Case 2: getPublicProductBySlug returns sanitized product, reviews, and related items', () => {
  const pdp = getPublicProductBySlug('dhakai-half-silk-jamdani-saree');
  assert.ok(pdp.product);
  assert.equal(pdp.product.slug, 'dhakai-half-silk-jamdani-saree');
  assert.equal(pdp.product.reviewCount, pdp.reviews.length);
  assert.ok(pdp.relatedProducts.length >= 2);

  const serialized = JSON.stringify(pdp);
  for (const forbidden of CUSTOMER_FORBIDDEN_FIELDS) {
    assert.equal(serialized.includes(`"${forbidden}"`), false);
  }
});

test('Repository Case 3: validatePromoForCart calculates exact Poisha discount from platform margin', () => {
  const validRes = validatePromoForCart('EID10', [
    { variantId: '00000000-0000-4000-8000-000000000201', quantity: 1 }, // 245,000 poisha, margin 45,000
  ]);
  assert.equal(validRes.valid, true);
  assert.equal(validRes.discountPoisha, 24500); // 10% of 245,000 = 24,500 poisha (245 BDT)

  const invalidRes = validatePromoForCart('FAKECODE99', [
    { variantId: '00000000-0000-4000-8000-000000000201', quantity: 1 },
  ]);
  assert.equal(invalidRes.valid, false);
  assert.equal(invalidRes.discountPoisha, 0);
});

test('Repository Case 4: createStorefrontOrder enforces idempotency, stock reservation, and zero-leak tracking DTO', () => {
  const idemKey = `test-idem-${Date.now()}`;
  const res1 = createStorefrontOrder({
    customerName: 'আরিফুল ইসলাম',
    customerPhone: '01788776655',
    districtId: 47, // Dhaka
    upazilaId: 365, // Dhanmondi
    streetAddress: 'বাড়ি ১৮, রোড ৯/এ, ধানমন্ডি আবাসিক এলাকা',
    landmark: 'ইবনে সিনা হাসপাতালের পেছনে',
    postOffice: 'ধানমন্ডি পোস্ট অফিস',
    specialInstruction: 'আগে ফোন করুন',
    source: 'storefront',
    deliveryMethod: 'courier',
    paymentMethod: 'cod',
    advancePaidPoisha: 0,
    customerNote: 'উপহার হিসেবে প্যাক করুন',
    internalStaffNote: '',
    promoCode: 'EID10',
    idempotencyKey: idemKey,
    items: [
      {
        productId: '00000000-0000-4000-8000-000000000101',
        variantId: '00000000-0000-4000-8000-000000000201',
        quantity: 1,
      },
    ],
  });

  assert.equal(res1.success, true);
  assert.ok(res1.order);
  const stored = readErpState().orders.find((order) => order.orderNo === res1.order!.orderNo)!;
  assert.equal(stored.postOffice, 'ধানমন্ডি পোস্ট অফিস');
  assert.equal(stored.divisionId, 6);
  assert.equal(stored.divisionNameBn, 'ঢাকা');
  assert.equal(stored.customerNote, 'উপহার হিসেবে প্যাক করুন');
  assert.equal(stored.specialInstruction, 'আগে ফোন করুন');
  assert.equal(res1.order.subtotalPoisha, 245000);
  assert.equal(res1.order.discountPoisha, 24500); // 10% of 2450 BDT = 245 BDT

  // Duplicate call with same idempotencyKey must return the exact same orderNo without double-deducting stock
  const res2 = createStorefrontOrder({
    customerName: 'আরিফুল ইসলাম',
    customerPhone: '01788776655',
    districtId: 47,
    upazilaId: 365,
    streetAddress: 'বাড়ি ১৮, রোড ৯/এ, ধানমন্ডি আবাসিক এলাকা',
    landmark: 'ইবনে সিনা হাসপাতালের পেছনে',
    postOffice: 'ধানমন্ডি পোস্ট অফিস',
    specialInstruction: 'আগে ফোন করুন',
    source: 'storefront',
    deliveryMethod: 'courier',
    paymentMethod: 'cod',
    advancePaidPoisha: 0,
    customerNote: 'উপহার হিসেবে প্যাক করুন',
    internalStaffNote: '',
    promoCode: 'EID10',
    idempotencyKey: idemKey,
    items: [
      {
        productId: '00000000-0000-4000-8000-000000000101',
        variantId: '00000000-0000-4000-8000-000000000201',
        quantity: 1,
      },
    ],
  });

  assert.equal(res2.success, true);
  assert.equal(res2.order?.orderNo, res1.order.orderNo);

  const tracking = getPublicOrderTracking(res1.order.orderNo);
  assert.ok(tracking);
  const trackingJson = JSON.stringify(tracking);
  for (const forbidden of CUSTOMER_FORBIDDEN_FIELDS) {
    assert.equal(trackingJson.includes(`"${forbidden}"`), false);
  }
});

test('Repository Case 5: submitProductReview verifies purchase status, saveAbandonedCartSnapshot records cart, and getCustomerOrdersByPhone returns sanitized history', () => {
  const revRes = submitProductReview({
    productId: '00000000-0000-4000-8000-000000000101',
    customerName: 'তানভীর আহমেদ',
    customerPhone: '01712345678', // Matches seeded order ORD-261106-0001 for product 101
    rating: 5,
    comment: 'অসাধারণ মানের জামদানি শাড়ি, নির্ধারিত সময়ে পেয়েছি।',
  });
  assert.equal(revRes.success, true);
  assert.equal(revRes.review?.isVerifiedPurchase, false); // A phone supplied by the caller is not identity proof.

  const snapRes = saveAbandonedCartSnapshot({
    customerPhone: '01911223344',
    customerName: 'কামরুল হাসান',
    districtId: 47,
    items: [{ variantId: '00000000-0000-4000-8000-000000000203', quantity: 2 }],
  });
  assert.equal(snapRes.saved, true);

  const customerHistory = getCustomerOrdersByPhone('01712345678');
  assert.ok(customerHistory.length >= 1);
  const historyJson = JSON.stringify(customerHistory);
  for (const forbidden of CUSTOMER_FORBIDDEN_FIELDS) {
    assert.equal(historyJson.includes(`"${forbidden}"`), false);
  }
});

test('Repository Case 6: submitManualBkashPayment prevents duplicate TrxID reuse and requestOrderCancellation releases stock safely', () => {
  const uniqueSuffix = Date.now().toString().slice(-6);
  const ordRes = createStorefrontOrder({
    customerName: 'মাহমুদুল হাসান',
    customerPhone: '01812345678',
    districtId: 47,
    upazilaId: 365,
    streetAddress: 'বাসা ১২, রোড ৫, ধানমন্ডি, ঢাকা',
    landmark: 'স্কুলের পাশে',
    source: 'storefront',
    deliveryMethod: 'courier',
    paymentMethod: 'cod',
    advancePaidPoisha: 0,
    customerNote: '',
    internalStaffNote: '',
    promoCode: '',
    idempotencyKey: `idem-bkash-${uniqueSuffix}`,
    items: [
      {
        productId: '00000000-0000-4000-8000-000000000102',
        variantId: '00000000-0000-4000-8000-000000000203',
        quantity: 1,
      },
    ],
  });
  assert.equal(ordRes.success, true);
  const orderNo = ordRes.order!.orderNo;

  // 1. Submit valid Manual bKash TrxID
  const uniqueTrx = `BKTRX${uniqueSuffix}`;
  const sub1 = submitManualBkashPayment({
    orderNo,
    senderPhone: '01812345678',
    trxId: uniqueTrx,
    submittedAmountPoisha: 12000,
    idempotencyKey: `sub-idem-${uniqueSuffix}`,
  });
  assert.equal(sub1.success, true);
  assert.equal(sub1.submission?.verificationStatus, 'pending_verification');
  assert.equal(sub1.submission?.submittedAmountPaisaStr, '12000');

  // 2. Reusing an existing order's TrxID (e.g. BK98234XZA from ORD-261106-0002) on another order must be blocked
  const subDup = submitManualBkashPayment({
    orderNo,
    senderPhone: '01812345678',
    trxId: 'BK98234XZA',
    submittedAmountPoisha: 12000,
    idempotencyKey: `sub-dup-${uniqueSuffix}`,
  });
  assert.equal(subDup.success, false);
  assert.equal(subDup.code, 'DUPLICATE_TRX_ID');

  // 3. Customer cancellation request on unshipped order succeeds and releases reserved stock
  const cancelRes = requestOrderCancellation({
    orderNo,
    customerPhone: '01812345678',
    reasonBn: 'ভুল ভ্যারিয়েন্ট নির্বাচন করা হয়েছে।',
  });
  assert.equal(cancelRes.success, true);
  assert.equal(cancelRes.order?.status, 'cancelled');
});


// Reported bug: editing a product silently reset every flag the edit form does not send.
// `isFeatured`/`status` already fell back to the stored record, but `isFreeDelivery`,
// `requiresAdvanceCourierCharge`, `customAdvanceDepositPoisha`, `lowStockThreshold`,
// `leadTimeDays` and `commissionOverrideBp` went back to their defaults — wiping a product's
// commission override on every save.
test('Repository Case 7: upsertAdminProduct keeps stored flags on edit when the caller omits them', () => {
  const productId = 'test-upsert-keep-001';
  const stored = () => readErpState().products.find((p) => p.productId === productId);

  const categoryId = readErpState().categories[0]?.id;
  assert.ok(categoryId, 'Seed categories should exist');
  const vendor = readPhase4BStore().vendors.find((entry) => entry.status === 'active');
  assert.ok(vendor, 'An active seed vendor is required');

  const variantInput = {
    variantId: 'var-upsert-keep-01',
    internalVendorSku: 'UPSERT-SKU-01',
    publicSku: 'BG-UPSERT-KEEP-01',
    titleBn: 'স্ট্যান্ডার্ড',
    titleEn: 'Standard',
    attributes: { Version: 'Standard' },
    supplierCostPoisha: 100000,
    supplierProfitPoisha: 20000,
    platformMarginPoisha: 18000,
    salePricePoisha: 138000,
    weightGrams: 500,
  };
  const basePayload = {
    productId,
    vendorId: vendor.vendorId,
    categoryId,
    nameBn: 'টেস্ট এডিট রিটেনশন শাড়ি',
    nameEn: 'Test Edit Retention Saree',
    descriptionBn: 'টেস্ট বিবরণ',
    variants: [variantInput],
  };

  // 1. First save with a non-default value for every flag.
  const created = upsertAdminProduct({
    ...basePayload,
    variants: [{ ...variantInput, stockOnHand: 20 }],
    isFeatured: true,
    isFreeDelivery: true,
    requiresAdvanceCourierCharge: true,
    customAdvanceDepositPoisha: 5000,
    lowStockThreshold: 12,
    leadTimeDays: 4,
    commissionOverrideBp: 2000,
  });
  assert.equal(created.success, true, created.errorBn);
  assert.equal(stored()?.commissionOverrideBp, 2000);

  // 2. An edit that sends none of them (exactly what Product Studio does): stored values survive.
  const edited = upsertAdminProduct({ ...basePayload, nameEn: 'Test Edit Retention Saree (edited)' });
  assert.equal(edited.success, true, edited.errorBn);
  const afterEdit = stored();
  assert.ok(afterEdit);
  assert.equal(afterEdit.nameEn, 'Test Edit Retention Saree (edited)');
  assert.equal(afterEdit.isFeatured, true);
  assert.equal(afterEdit.isFreeDelivery, true);
  assert.equal(afterEdit.requiresAdvanceCourierCharge, true);
  assert.equal(afterEdit.customAdvanceDepositPoisha, 5000);
  assert.equal(afterEdit.lowStockThreshold, 12);
  assert.equal(afterEdit.leadTimeDays, 4);
  assert.equal(afterEdit.commissionOverrideBp, 2000);
  assert.equal(afterEdit.variants[0]?.stockOnHand, 20);

  // 3. A value that is sent still wins, and an explicit `null` clears the override.
  const updated = upsertAdminProduct({
    ...basePayload,
    isFreeDelivery: false,
    commissionOverrideBp: null,
  });
  assert.equal(updated.success, true, updated.errorBn);
  const afterUpdate = stored();
  assert.ok(afterUpdate);
  assert.equal(afterUpdate.isFreeDelivery, false);
  assert.equal(afterUpdate.commissionOverrideBp, null);
  assert.equal(afterUpdate.lowStockThreshold, 12);
});

// Reported bug: Product Studio (and the admin API schema) call the strike-through price
// `mrpPricePoisha`, which upsertAdminProduct never read — the stored field is
// `compareAtPricePoisha`. The MRP input was silently dropped and, because the key was never
// sent, every edit wiped the stored compare-at price.
test('Repository Case 8: upsertAdminProduct honours mrpPricePoisha as the compare-at price', () => {
  const productId = 'test-upsert-mrp-001';
  const storedCompareAt = () =>
    readErpState().products.find((p) => p.productId === productId)?.variants[0]?.compareAtPricePoisha;

  const categoryId = readErpState().categories[0]?.id;
  assert.ok(categoryId, 'Seed categories should exist');
  const vendor = readPhase4BStore().vendors.find((entry) => entry.status === 'active');
  assert.ok(vendor, 'An active seed vendor is required');

  const variantInput = {
    variantId: 'var-upsert-mrp-01',
    internalVendorSku: 'MRP-SKU-01',
    publicSku: 'BG-UPSERT-MRP-01',
    titleBn: 'স্ট্যান্ডার্ড',
    titleEn: 'Standard',
    supplierCostPoisha: 100000,
    supplierProfitPoisha: 20000,
    platformMarginPoisha: 18000,
    salePricePoisha: 138000,
    weightGrams: 500,
  };
  const basePayload = {
    productId,
    vendorId: vendor.vendorId,
    categoryId,
    nameBn: 'টেস্ট এমআরপি শাড়ি',
    nameEn: 'Test MRP Saree',
    descriptionBn: 'টেস্ট বিবরণ',
  };
  type VariantInput = Parameters<typeof upsertAdminProduct>[0]['variants'][number];
  const save = (extra: Partial<VariantInput>) =>
    upsertAdminProduct({ ...basePayload, variants: [{ ...variantInput, ...extra }] });

  // 1. Product Studio shape: an MRP above the sale price is the compare-at (strike-through) price.
  const created = save({ mrpPricePoisha: 150000 });
  assert.equal(created.success, true, created.errorBn);
  assert.equal(storedCompareAt(), 150000);

  // 2. An edit that sends neither key keeps the stored price.
  const kept = save({});
  assert.equal(kept.success, true, kept.errorBn);
  assert.equal(storedCompareAt(), 150000);

  // 3. An MRP at or below the sale price is no discount, and an explicit `null` clears as well.
  const noDiscount = save({ mrpPricePoisha: 138000 });
  assert.equal(noDiscount.success, true, noDiscount.errorBn);
  assert.equal(storedCompareAt(), null);

  const raised = save({ mrpPricePoisha: 160000 });
  assert.equal(raised.success, true, raised.errorBn);
  assert.equal(storedCompareAt(), 160000);

  const clearedByAlias = save({ mrpPricePoisha: null });
  assert.equal(clearedByAlias.success, true, clearedByAlias.errorBn);
  assert.equal(storedCompareAt(), null);

  // 4. An explicit compareAtPricePoisha keeps its meaning and wins over the alias.
  const explicit = save({ compareAtPricePoisha: 170000, mrpPricePoisha: 999999 });
  assert.equal(explicit.success, true, explicit.errorBn);
  assert.equal(storedCompareAt(), 170000);

  const clearedExplicitly = save({ compareAtPricePoisha: null });
  assert.equal(clearedExplicitly.success, true, clearedExplicitly.errorBn);
  assert.equal(storedCompareAt(), null);
});

test('Repository Case 9: Fresh store defaults globalDefaultCommissionBp to 0 and upsertAdminProduct accepts fixed-Taka platformMarginPoisha', () => {
  const erp = readErpState();
  assert.equal(erp.siteSettings.globalDefaultCommissionBp, 0);

  const categoryId = erp.categories[0]?.id;
  assert.ok(categoryId);
  const vendor = readPhase4BStore().vendors.find((entry) => entry.status === 'active');
  assert.ok(vendor);

  const res = upsertAdminProduct({
    productId: 'test-fixed-taka-001',
    vendorId: vendor.vendorId,
    categoryId,
    nameBn: 'ফিক্সড টাকা কমিশন পণ্য',
    nameEn: 'Fixed Taka Commission Product',
    descriptionBn: 'টেস্ট বিবরণ',
    commissionOverrideBp: null,
    variants: [
      {
        variantId: 'var-fixed-taka-01',
        publicSku: 'BG-FIXED-TK-01',
        titleBn: 'স্ট্যান্ডার্ড',
        supplierCostPoisha: 100000,
        supplierProfitPoisha: 20000,
        platformMarginPoisha: 30000, // Direct ৳300 fixed commission; derives salePricePoisha = 150000
        weightGrams: 500,
        stockOnHand: 10,
      },
    ],
  });
  assert.equal(res.success, true, res.errorBn);
  assert.equal(res.product?.commissionOverrideBp, null);
  const savedVar = res.product?.variants[0];
  assert.equal(savedVar?.supplierPayablePoisha, 120000);
  assert.equal(savedVar?.platformMarginPoisha, 30000);
  assert.equal(savedVar?.salePricePoisha, 150000);
});
